import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { executeGraphQL } from '@shared/data/graphqlClient';
import { queryDataCloud } from '@shared/data/dataCloudClient';
import { accounts, drift, positions, insights, balances, type Position } from './practiceData';
import AdvisorDesk from './AdvisorDesk';
import { loadBook } from '@shared/components/atlas/network/wealthBook';
vi.mock('@shared/data/graphqlClient', () => ({ executeGraphQL: vi.fn() }));
vi.mock('@shared/data/dataCloudClient', async orig => ({
  ...(await orig<typeof import('@shared/data/dataCloudClient')>()),
  queryDataCloud: vi.fn(),
}));
const owner = '005000000000001AAA',
  id = '001000000000001AAA',
  scope = { owner, ids: [id] };
const crm = vi.mocked(executeGraphQL),
  dc = vi.mocked(queryDataCloud);
const page = (nodes: unknown[], hasNextPage = false, totalCount = nodes.length) => ({
  uiapi: {
    query: {
      items: {
        totalCount,
        pageInfo: { hasNextPage, endCursor: 'cursor' },
        edges: nodes.map(node => ({ node })),
      },
    },
  },
});
const val = (value: unknown) => ({ value });
const account = { Id: id, Name: val('Household') };
const prepare = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  vi.resetAllMocks();
  crm.mockResolvedValue(page([account]));
  dc.mockResolvedValue({ rows: [], rowCount: 0, columns: [], warning: null });
});
afterEach(cleanup);
function mount(desk: string, ids: string[] = [id]) {
  sessionStorage.setItem('atlas.practice.actor.' + owner, JSON.stringify(ids));
  render(
    <MemoryRouter initialEntries={['/practice?desk=' + encodeURIComponent(desk)]}>
      <AdvisorDesk owner={owner} actor="actor" prepare={prepare} />
    </MemoryRouter>
  );
}
it('rejects invalid ids and never widens the book', async () => {
  await expect(accounts({ owner, ids: ["' OR 1=1"] })).rejects.toThrow();
  expect(crm).not.toHaveBeenCalled();
  await insights(scope, 'Review due');
  expect(dc.mock.calls[0][0]).toContain(owner);
  expect(dc.mock.calls[0][0]).toContain(id);
});
it('does not treat partial data as complete', async () => {
  crm.mockResolvedValue(page([account], false, 2));
  await expect(accounts(scope)).rejects.toThrow('Incomplete');
  dc.mockResolvedValue({ rows: [], rowCount: 0, columns: [], warning: 'capped' });
  await expect(insights(scope, 'Review due')).rejects.toThrow();
});
it('paginates and discloses missing balances', async () => {
  crm
    .mockResolvedValueOnce(
      page([{ Id: 'a', CurrencyIsoCode: val('USD'), FinServ__Balance__c: val(10) }], true, 2)
    )
    .mockResolvedValueOnce(page([{ Id: 'b' }], false, 2));
  expect(await balances(scope)).toEqual({ count: 2, missing: 1, sums: [['Other', 10]] });
  expect(crm.mock.calls[1][0]).toContain('after:"cursor"');
});
it('rejects missing valuations', async () => {
  await expect(positions(scope)).rejects.toThrow('valuation');
});
it('calculates dollar-weighted adjustments and rejects missing or invalid model weights', () => {
  const position: Position = {
    id,
    name: '',
    asset: 'Equities',
    symbol: 'MSFT',
    date: '2026-03-30',
    price: 420.25,
    change: 0.64,
    value: 80,
  };
  const rows = [position, { ...position, asset: 'Fixed Income', value: 20 }];
  const model = {
    Equities: '60',
    'Fixed Income': '40',
    'Cash Equivalents': '0',
    'Alternative Investments': '0',
  };
  expect(drift(rows, model)?.map(r => r.adjustment)).toEqual([-20, 20, 0, 0]);
  for (const v of ['', '59', '-10', 'NaN']) expect(drift(rows, { ...model, Equities: v })).toBeNull();
  expect(drift([], model)).toBeNull();
});
it('blocks stale selection before loading insights', async () => {
  crm.mockResolvedValue(page([]));
  mount('Advisor insights');
  await screen.findByText('Remove unavailable records');
  expect(dc).not.toHaveBeenCalled();
});
it('removes household context on scope change', async () => {
  mount('Onboarding');
  fireEvent.click(await screen.findByText('Household ×'));
  await screen.findByText(/Select one household/);
  expect(screen.queryByText('Account model')).toBeNull();
});
it('keeps checklist edits across tabs and prepares a review draft only on demand', async () => {
  mount('Onboarding');
  fireEvent.change(await screen.findByLabelText('Account type'), { target: { value: 'Individual' } });
  fireEvent.click(screen.getByText('Practice management'));
  await screen.findByText('Practice economics');
  fireEvent.click(screen.getByText('Onboarding'));
  await screen.findByDisplayValue('Individual');
  expect(prepare).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Prepare Salesforce review task'));
  expect(prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'Task',
      accountId: id,
      description: expect.stringContaining('Investment model'),
    })
  );
});
it('opens the correct task draft from a selected finding', async () => {
  dc.mockResolvedValue({
    rows: [{ acct: id, period: '2026-03-30', matches: 1, amount: 55 }],
    rowCount: 1,
    columns: [],
    warning: null,
  });
  mount('Advisor insights');
  fireEvent.click(await screen.findByText('Task'));
  expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ accountId: id, kind: 'Task' }));
});
it('requests the remaining findings and preserves the household filter', async () => {
  dc.mockResolvedValue({
    rows: [{ acct: id, period: '2026-03-30', matches: 117, amount: 55 }],
    rowCount: 1,
    columns: [],
    warning: null,
  });
  mount('Advisor insights');
  fireEvent.click(await screen.findByText('Next 100'));
  await screen.findByText(/101–117 of 117/);
  expect(dc.mock.calls[1][0]).toContain('LIMIT 100 OFFSET 100');
  expect(dc.mock.calls[1][0]).toContain(id);
});

it('keeps one set of actions in sync with the focused household', async () => {
  const other = '001000000000002AAA';
  crm.mockResolvedValue(page([account, { Id: other, Name: val('Second household') }]));
  dc.mockResolvedValue({
    rows: [id, other].map((acct, index) => ({ acct, period: '2026-03-30', matches: 2, amount: 55 + index })),
    rowCount: 2,
    columns: [],
    warning: null,
  });
  mount('Advisor insights', []);
  const second = await screen.findByRole('button', { name: /Second household/ });
  expect(screen.getAllByRole('button', { name: 'Task' })).toHaveLength(1);
  expect(screen.getByRole('combobox', { name: 'Review stage' })).toBeTruthy();
  fireEvent.click(second);
  expect(second.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('link', { name: 'Second household' }).getAttribute('href')).toBe(
    '/relationships?client=' + other
  );
  fireEvent.click(screen.getByRole('button', { name: 'Meeting' }));
  expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ accountId: other, kind: 'Meeting' }));
});
it('uses the configured view when navigating between desk tabs', async () => {
  mount('Advisor insights', []);
  await screen.findByText('No households match this view.');
  const tab = screen.getByRole('button', { name: 'Onboarding' });
  fireEvent.click(tab);
  await screen.findByText(/Select one household above/);
  expect(tab.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Advisor insights' }).getAttribute('aria-pressed')).toBe('false');
});

const person = '001000000000002AAA';
const business = '001000000000003AAA';
const unrelated = '001000000000005AAA';
const hidden = '001000000000004AAA';
const contact = '003000000000002AAA';
const relationId = '07k000000000001AAA';
const member = { root_id: id, src: id, dst: person, kind: 'CONTACT', relation_id: relationId, matches: 1 };
const firm = {
  root_id: id,
  src: person,
  dst: business,
  kind: 'BUSINESS_OWNER',
  confidence: '88.5',
  period: '2026-04-20',
  matches: 1,
};
async function openHousehold() {
  mount('WealthGraph', []);
  fireEvent.click(await screen.findByRole('button', { name: /Explore Household ·/ }));
}

it('loads the complete book past the cursor window and rejects a short result', async () => {
  crm
    .mockResolvedValueOnce(page([account], true, 2))
    .mockResolvedValueOnce(page([{ Id: person, Name: val('Morgan') }]));
  const book = await loadBook({ owner, ids: [] });
  expect(book.map(a => a.id)).toEqual([id, person]);
  expect(crm.mock.calls[1][0]).toContain('OwnerId:{eq:"' + owner + '"}');
  expect(crm.mock.calls[1][0]).toContain('Id:{gt:"' + id + '"}');
  crm.mockResolvedValueOnce(page([account], false, 2));
  await expect(loadBook({ owner, ids: [] })).rejects.toThrow('Incomplete book');
});

it('starts with independent accounts, loads only a chosen network and returns to the search', async () => {
  mockNetwork([member, firm]);
  mount('WealthGraph', []);
  await screen.findByText('Book · 4 accounts');
  expect(dc).not.toHaveBeenCalled();
  expect(screen.queryByText('Two-step path')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Find a network account' }), {
    target: { value: 'Household' },
  });
  fireEvent.click(screen.getByRole('button', { name: /Explore Household/ }));
  await screen.findByText('1 direct · 1 more through them');
  expect(dc.mock.calls[0][0]).toContain("IN ('" + id + "')");
  expect(dc.mock.calls[0][0]).not.toContain('ranked');
  fireEvent.click(screen.getByRole('button', { name: 'Back to book' }));
  expect(screen.getByText('Book · 1 account')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Explore Household/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Explore Member/ })).toBeNull();
});

it('represents every account as a dot and expands initials into identifiable names', async () => {
  const rows = Array.from({ length: 65 }, (_, i) => ({
    ...account,
    Id: '001' + String(i + 10).padStart(12, '0') + 'AAA',
  }));
  crm.mockResolvedValue(page(rows));
  mount('WealthGraph', []);
  const cluster = await screen.findByRole('button', { name: 'Show 65 accounts beginning with H' });
  expect(document.querySelectorAll('.wg-cluster circle')).toHaveLength(65);
  fireEvent.click(cluster);
  expect(screen.getAllByRole('button', { name: /Explore Household/ })).toHaveLength(65);
  fireEvent.click(screen.getByRole('button', { name: 'All initials' }));
  expect(screen.getByRole('button', { name: /65 accounts beginning/ })).toBeTruthy();
  expect(dc).not.toHaveBeenCalled();
});

it('respects the explicit desk selection without picking an account for the advisor', async () => {
  mount('WealthGraph');
  await screen.findByText('Selection · 1 account');
  expect(crm.mock.calls[1][0]).toContain(id);
  expect(dc).not.toHaveBeenCalled();
});

function mockNetwork(rows: unknown[], active = true) {
  dc.mockResolvedValue({ rows, rowCount: rows.length, columns: [], warning: null });
  crm.mockImplementation(async query =>
    query.includes('items: AccountContactRelation')
      ? page([
          {
            Id: relationId,
            AccountId: val(id),
            ContactId: val(contact),
            IsActive: val(active),
            Roles: val('Spouse'),
          },
        ])
      : page([
          {
            ...account,
            OwnerId: val(owner),
            RecordType: { Id: 'household', DeveloperName: val('IndustriesHousehold') },
          },
          { Id: person, Name: val('Member'), PersonContactId: val(contact), IsPersonAccount: val(true) },
          {
            Id: business,
            Name: val('Company'),
            RecordType: { Id: 'type', DeveloperName: val('IndustriesBusiness') },
          },
          { Id: unrelated, Name: val('Other') },
        ])
  );
}

it('walks a CRM role to a business, collapses duplicates and preserves the focal account for follow-up', async () => {
  mockNetwork([member, firm, firm, { ...firm, src: id, dst: id }, { ...firm, dst: hidden }]);
  await openHousehold();
  await screen.findByText('1 direct · 1 more through them');
  expect(
    screen.getByRole('button', { name: 'Household · Salesforce household' }).getAttribute('data-client')
  ).toBe('Household');
  expect(screen.queryByText('Direct connection')).toBeNull();
  expect(screen.queryByRole('button', { name: /Owns Company/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Spouse Member/ }));
  expect(screen.getByText('Direct connection')).toBeTruthy();
  expect(screen.queryByText(/Synthetic signal/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Owns Company/ }));
  expect(screen.getByText('Two-step path')).toBeTruthy();
  expect(screen.getByText(/Synthetic signal · 88.5%/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Company' }).getAttribute('href')).toBe(
    '/relationships?client=' + business
  );
  fireEvent.click(screen.getByRole('button', { name: 'Task' }));
  expect(prepare).toHaveBeenCalledWith(
    expect.objectContaining({ accountId: id, description: expect.stringContaining('Company') })
  );
  fireEvent.click(screen.getByRole('button', { name: /Spouse Member/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Member' }));
  expect(screen.queryByRole('button', { name: /Owns Company/ })).toBeNull();
  expect(screen.queryByText('Two-step path')).toBeNull();
});

it('retains the first step of an ownership path when filtering and scopes only the root', async () => {
  mockNetwork([member, firm, { ...firm, src: id, dst: unrelated, kind: 'REFERRAL' }]);
  await openHousehold();
  fireEvent.click(await screen.findByRole('button', { name: 'Business owners' }));
  await screen.findByText('1 direct · 1 more through them');
  expect(screen.getByRole('button', { name: /Spouse Member/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Referred Other/ })).toBeNull();
  expect(dc).toHaveBeenCalledTimes(1);
  expect(dc.mock.calls[0][0]).toContain(owner);
});

it('drops disconnected paths when a CRM relation is inactive', async () => {
  mockNetwork([member, firm], false);
  await openHousehold();
  await screen.findByText(/No visible paths/);
  expect(within(screen.getByRole('region', { name: 'Household network' })).queryByText('Company')).toBeNull();
});

it('keeps the direction of inbound referrals and excludes unavailable endpoints', async () => {
  mockNetwork([
    { ...firm, kind: 'REFERRAL', dst: id },
    { ...firm, src: hidden, dst: id },
  ]);
  await openHousehold();
  fireEvent.click(await screen.findByRole('button', { name: /Referred by Member/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Meeting' }));
  expect(prepare).toHaveBeenCalledWith(
    expect.objectContaining({ accountId: id, description: expect.stringContaining('Member → Household') })
  );
});

it('rejects synthetic business ownership pointing at a household', async () => {
  mockNetwork([{ ...firm, dst: id }]);
  await openHousehold();
  await screen.findByText(/No visible paths/);
  expect(screen.queryByText('Owned by')).toBeNull();
});

it.each([
  ['EMPLOYED_BY', 'Employment', 'Employer', 'works at'],
  ['FORMER_EMPLOYEE', 'Employment', 'Former employer', 'previously worked at'],
  ['CUSTOMER_OF', 'Trade', 'Merchant', 'shops at'],
  ['SUPPLIES', 'Trade', 'Supplier', 'supplies goods to'],
  ['LOGISTICS_FOR', 'Trade', 'Logistics provider', 'handles logistics for'],
  ['SERVICE_FOR', 'Trade', 'Service provider', 'provides business services to'],
  ['PARENT_OF', 'Family', 'Child', 'is a parent of'],
  ['TRUSTEE_OF', 'Trusts', 'Trustee of', 'is a trustee of'],
  ['BENEFICIARY_OF', 'Trusts', 'Beneficiary of', 'is a beneficiary of'],
  ['CPA_FOR', 'Advisors', 'CPA firm', 'provides tax advice to'],
  ['ATTORNEY_FOR', 'Advisors', 'Legal counsel', 'provides legal advice to'],
  ['ESTATE_PLANNER_FOR', 'Advisors', 'Estate planner', 'provides estate planning for'],
  ['BUSINESS_PARTNER', 'Partners & executives', 'Business partner', 'is a business partner of'],
  ['EXECUTIVE_AT', 'Partners & executives', 'Executive at', 'is an executive at'],
])('displays simulated %s with direction and distinct CRM evidence', async (kind, filter, label, verb) => {
  const provider = filter === 'Advisors' || ['SUPPLIES', 'LOGISTICS_FOR', 'SERVICE_FOR'].includes(kind);
  mockNetwork([
    member,
    { ...firm, ...(provider ? { src: business, dst: person } : {}), kind, confidence: null },
  ]);
  await openHousehold();
  fireEvent.click(await screen.findByRole('button', { name: filter }));
  fireEvent.click(screen.getByRole('button', { name: /Spouse Member/ }));
  const node = screen.getByText(label).closest('button')!;
  fireEvent.click(node);
  const icon = node.querySelector('[data-relationship-icon="' + kind + '"]');
  expect(icon?.getAttribute('aria-hidden')).toBe('true');
  expect(screen.getByText(/Simulated role · Snowflake/)).toBeTruthy();
  expect(screen.getByText(/Salesforce contact/)).toBeTruthy();
  expect(dc).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Task' }));
  expect(prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: id,
      description: expect.stringContaining('simulated relationship · ' + verb),
    })
  );
});

it.each(['EMPLOYED_BY', 'CUSTOMER_OF', 'CPA_FOR'])(
  'does not infer personal connections through shared %s links',
  async kind => {
    const provider = kind === 'CPA_FOR';
    const shared = (client: string) => ({
      ...firm,
      kind,
      src: provider ? business : client,
      dst: provider ? client : business,
    });
    mockNetwork([shared(id), shared(person)]);
    await openHousehold();
    fireEvent.click(await screen.findByRole('button', { name: /Company$/ }));
    await screen.findByText('Direct connection');
    expect(
      within(screen.getByRole('region', { name: 'Household network' })).queryByText('Member')
    ).toBeNull();
  }
);

it('keeps the original graph and previous expansions, with independent collapse', async () => {
  const peers = Array.from({ length: 18 }, (_, i) => ({
    Id: '001' + String(i + 10).padStart(12, '0') + 'AAA',
    Name: val('Peer ' + i),
  }));
  const rows = peers.slice(0, 9).flatMap((p, i) => [
    { ...firm, src: id, dst: p.Id, kind: 'REFERRAL' },
    { ...firm, src: p.Id, dst: peers[i + 9].Id, kind: 'REFERRAL' },
  ]);
  dc.mockResolvedValue({ rows, rowCount: rows.length, columns: [], warning: null });
  crm.mockResolvedValue(page([{ ...account, OwnerId: val(owner) }, ...peers]));
  await openHousehold();
  await screen.findByText('9 direct · 9 more through them');
  expect(screen.queryByRole('button', { name: /Referred Peer 17/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Previous|Next/ })).toBeNull();
  expect(screen.getAllByRole('button', { name: /Referred Peer/ })).toHaveLength(9);
  fireEvent.click(screen.getByRole('button', { name: /Referred Peer 8/ }));
  expect(screen.getAllByRole('button', { name: /Referred Peer/ })).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: /Referred Peer 7/ }));
  expect(screen.getAllByRole('button', { name: /Referred Peer/ })).toHaveLength(11);
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Peer 7' }));
  expect(screen.queryByRole('button', { name: 'Referred Peer 16' })).toBeNull();
  expect(screen.getAllByRole('button', { name: /Referred Peer/ })).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: 'Referred Peer 17' }));
  expect(screen.getByRole('link', { name: 'Peer 17' })).toBeTruthy();
});

it('adds a third step without losing the household or following the same path back', async () => {
  mockNetwork([member, firm]);
  await openHousehold();
  fireEvent.click(await screen.findByRole('button', { name: /Spouse Member/ }));
  const more = { ...firm, src: business, dst: unrelated, kind: 'REFERRAL' };
  mockNetwork([more, firm, { ...more, dst: id }]);
  fireEvent.click(screen.getByRole('button', { name: 'Owns Company' }));
  const other = await screen.findByRole('button', { name: 'Referred Other' });
  expect(screen.getByRole('button', { name: /Spouse Member/ })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Owns Company' })).toHaveLength(1);
  expect(dc.mock.calls[1][0]).toContain(owner);
  expect(dc.mock.calls[1][0]).toContain(business);
  fireEvent.click(other);
  expect(screen.getByText('3-step path')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Task' }));
  expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ accountId: id }));
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
  expect(screen.queryByRole('button', { name: 'Referred Other' })).toBeNull();
  expect(screen.getByRole('button', { name: /Spouse Member/ })).toBeTruthy();
});

it('keeps moved positions after expansion and resets them without closing branches', async () => {
  mockNetwork([member, firm]);
  await openHousehold();
  const parent = await screen.findByRole('button', { name: /Spouse Member/ });
  const initial = parent.style.left;
  fireEvent.keyDown(parent, { key: 'ArrowRight' });
  expect(parent.style.left).not.toBe(initial);
  const moved = parent.style.left;
  fireEvent.click(parent);
  expect(parent.style.left).toBe(moved);
  fireEvent.click(screen.getByRole('button', { name: 'Auto arrange' }));
  expect(parent.style.left).not.toBe(moved);
  expect(screen.getByRole('button', { name: 'Owns Company' })).toBeTruthy();
});

it('marks only active product owners and keeps the relationship label distinct from customer status', async () => {
  const customers = [
    { ...account, OwnerId: val(owner) },
    { Id: person, Name: val('Wealth client'), FinServ__ClientCategory__c: val('Wealth Management') },
    { Id: business, Name: val('Commercial client'), FinServ__ClientCategory__c: val('Commercial Banking') },
    { Id: unrelated, Name: val('Former client'), FinServ__ClientCategory__c: val('Retail') },
    { Id: hidden, Name: val('Local firm'), FinServ__ClientCategory__c: val('Small Business') },
  ];
  const assets = customers.slice(1).map((c, i) => ({
    Id: 'product-' + i,
    FinServ__PrimaryOwner__c: val(c.Id),
    FinServ__Status__c: val(['Open', 'Active', 'Closed', 'Open'][i]),
    FinServ__Balance__c: val(1245000),
    CurrencyIsoCode: val('USD'),
  }));
  const rows = customers.slice(1).map(c => ({ ...member, kind: 'CUSTOMER_OF', dst: c.Id }));
  dc.mockResolvedValue({ rows, rowCount: rows.length, columns: [], warning: null });
  crm.mockImplementation(async q =>
    page(q.includes('items: FinServ__FinancialAccount__c') ? assets : customers)
  );
  await openHousehold();
  const graph = await screen.findByRole('group', { name: 'Connections of Household' });
  expect(
    within(graph)
      .getByRole('button', { name: /Merchant Wealth client/ })
      .getAttribute('data-client')
  ).toBe('Wealth');
  expect(
    within(graph)
      .getByRole('button', { name: /Merchant Commercial client/ })
      .getAttribute('data-client')
  ).toBe('Commercial');
  expect(
    within(graph)
      .getByRole('button', { name: /Merchant Former client/ })
      .hasAttribute('data-client')
  ).toBe(false);
  expect(graph.textContent).not.toContain('Demo');
  expect(within(graph).getByText('Small business customer')).toBeTruthy();
  expect(within(graph).getByText('Relationship influence')).toBeTruthy();
  expect(within(graph).getByText('$3M–$4M')).toBeTruthy();
  expect(within(graph).getByText('Balances from 3 of 4 visible connections')).toBeTruthy();
  const firm = within(graph).getByRole('button', { name: /Merchant Local firm/ });
  expect(firm.querySelector('.wg-band')?.textContent).toBe('$1M–$2M');
  expect(firm.getAttribute('aria-label')).toContain('$1M–$2M');
  fireEvent.click(firm);
  expect(screen.getByText('Primary owner of 1 open or active financial account.')).toBeTruthy();
  fireEvent.click(within(graph).getByRole('button', { name: /Merchant Former client/ }));
  expect(screen.getByText(/Customer status unconfirmed\. No visible open/)).toBeTruthy();
  expect(screen.queryByText(/Primary owner of 1/)).toBeNull();
});

it('expands every direct branch and retains both paths to a shared account', async () => {
  const link = (src: string, dst: string) => ({ ...firm, kind: 'REFERRAL', src, dst });
  mockNetwork([link(id, person), link(id, business), link(person, unrelated), link(business, unrelated)]);
  const visible = () => within(screen.getByLabelText('Visible connections by type'));
  await openHousehold();
  fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
  expect(visible().getByText('3')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Referred Other' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Referred Other' }));
  expect(screen.getByRole('button', { name: /Via Company/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Via Member/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
  expect(visible().getByText('2')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Referred Other' })).toBeNull();
  expect(screen.getAllByRole('button', { name: /Referred (Member|Company)/ })).toHaveLength(2);
});
