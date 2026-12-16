import { expect, it } from 'vitest';
import { balanceBand, networkProfiles, networkMetrics } from '@shared/data/networkMetrics';
import { diagram } from '@shared/components/atlas/network/networkLayout';
import type { Step } from '@shared/data/networkModel';

const account = (Id: string) => ({ Id, FinServ__ClientCategory__c: { value: 'Retail' } });
const household = (Id: string) => ({
  Id,
  RecordType: { DeveloperName: { value: 'IndustriesHousehold' } },
});
function product(Id: string, owner: string, balance: unknown, currency = 'USD', status = 'Active') {
  return {
    Id,
    FinServ__PrimaryOwner__c: { value: owner },
    FinServ__Status__c: { value: status },
    FinServ__Balance__c: { value: balance },
    CurrencyIsoCode: { value: currency },
  };
}
const link = (src: string, dst: string, role?: string): Step => ({
  id: dst,
  edge: { src, dst, role, kind: role ? 'CONTACT' : 'REFERRAL', period: null, confidence: null },
});

it('bands the combined balance of distinct visible owners, excluding incomplete amounts', () => {
  const ids = ['root', 'zero', 'multi', 'missing', 'fx', 'closed', 'negative', 'offscreen'];
  const first = product('a', 'multi', '1300');
  const profiles = networkProfiles(ids.map(account), [
    product('r', 'root', 92000),
    first,
    first,
    product('b', 'multi', 700, 'USD', 'Open'),
    product('z', 'zero', 0),
    product('m', 'missing', null),
    product('m2', 'missing', 9999),
    product('f', 'fx', 9999, 'CAD'),
    product('c', 'closed', 8000, 'USD', 'Closed'),
    product('n', 'negative', -120),
    product('o', 'offscreen', 99900),
  ]);
  expect(profiles.get('multi')).toEqual({ type: 'Retail', count: 2, balance: 2000 });
  const graph = diagram('root', new Map([['root', ids.slice(1, -1).map(id => link('root', id))]]), new Map());
  const { buckets, bands, influence } = networkMetrics('root', graph, profiles);
  expect(influence).toEqual({ range: '$1K–$2K', coverage: 'Balances from 3 of 6 visible connections' });
  expect(bands).toEqual(
    new Map([
      ['zero', '$0'],
      ['multi', '$2K–$3K'],
      ['negative', '-$200 to -$100'],
    ])
  );
  expect(buckets).toMatchObject([
    { type: 'Retail', count: 5, coverage: '3 of 5 valued', range: '$1K–$2K', note: 'Subtotal' },
    { type: 'Related', count: 1, range: '—' },
  ]);
});

it('counts a shared person once, excludes advisors and uses only visible membership paths', () => {
  const profiles = networkProfiles(
    [household('h'), household('h2'), account('p'), account('advisor')],
    [product('a', 'p', 2400), product('b', 'advisor', 72000)]
  );
  const open = new Map([
    ['root', [link('root', 'h'), link('root', 'h2'), link('root', 'p'), link('root', '003abc')]],
  ]);
  const metrics = () => networkMetrics('root', diagram('root', open, new Map()), profiles);
  expect(metrics().buckets[0]).toMatchObject({ type: 'Household', count: 2, range: '—' });
  open.set('h', [link('h', 'p', 'Dependent'), link('h', 'advisor', 'Advisor')]);
  expect(metrics().buckets).toMatchObject([
    { type: 'Household', count: 2, range: '$2K–$3K', coverage: '1 of 2 valued' },
    { type: 'Retail', count: 2 },
    { type: 'Contact', count: 1 },
  ]);
  open.set('h2', [link('h2', 'p', 'Member')]);
  const { buckets, bands } = metrics();
  expect(buckets[0]).toMatchObject({ count: 2, range: '$2K–$3K', coverage: '' });
  expect(bands.get('h')).toBe('$2K–$3K');
  expect(bands.get('h2')).toBe('$2K–$3K');
  open.delete('h');
  expect(metrics().bands.has('h')).toBe(false);
});

it('sums unrounded values before bucketing the total', () => {
  const profiles = networkProfiles(
    [account('a'), account('b')],
    [product('one', 'a', 1140000), product('two', 'b', 1280000)]
  );
  const open = new Map([['root', [link('root', 'a'), link('root', 'b')]]]);
  const { buckets, bands } = networkMetrics('root', diagram('root', open, new Map()), profiles);
  expect(buckets[0]).toMatchObject({ range: '$2M–$3M', note: 'Group total', count: 2 });
  expect([...bands.values()]).toEqual(['$1M–$2M', '$1M–$2M']);
});

it.each([
  [0, '$0'],
  [1.23, 'Under $100'],
  [100, '$100–$200'],
  [999.99, '$900–$1K'],
  [999999.99, '$900K–$1M'],
  [1000000, '$1M–$2M'],
  [975000000, '$900M–$1B'],
  [-0.01, '-$100 to $0'],
] as const)('uses whole endpoints for %s', (value, expected) => {
  expect(balanceBand(value)).toBe(expected);
});

it('sums distinct owners across groups and ignores both household rollups and duplicate paths', () => {
  const profiles = networkProfiles(
    [
      account('root'),
      household('h'),
      household('h2'),
      account('person'),
      { Id: 'company', FinServ__ClientCategory__c: { value: 'Commercial Banking' } },
    ],
    [product('root', 'root', 500000), product('a', 'person', 1250), product('b', 'company', 8500)]
  );
  const open = new Map([['root', [link('root', 'h'), link('root', 'h2'), link('root', 'person')]]]);
  const influence = () => networkMetrics('root', diagram('root', open, new Map()), profiles).influence;
  expect(influence().range).toBe('$1K–$2K');
  open.set('h', [link('h', 'person', 'Member'), link('h', 'company')]);
  open.set('h2', [link('h2', 'person', 'Member'), link('h2', 'company')]);
  expect(influence()).toEqual({ range: '$9K–$10K', coverage: 'Balances from 2 of 4 visible connections' });
  open.delete('h');
  expect(influence().range).toBe('$9K–$10K');
  open.delete('h2');
  expect(influence().range).toBe('$1K–$2K');
});

it('distinguishes missing influence from zero balances', () => {
  const graph = diagram('root', new Map([['root', [link('root', 'a')]]]), new Map());
  expect(networkMetrics('root', graph, new Map()).influence.range).toBe('—');
  const data = networkProfiles([account('a')], [product('one', 'a', 0)]);
  expect(networkMetrics('root', graph, data).influence).toEqual({
    range: '$0',
    coverage: 'Balances from 1 of 1 visible connection',
  });
});
