import { it, expect, vi, beforeEach } from 'vitest';
import { executeGraphQL } from '@shared/data/graphqlClient';
import { queryDataCloud } from '@shared/data/dataCloudClient';
import { edgeLabel } from '@shared/data/networkModel';
import { loadNetwork } from '@shared/data/accountNetwork';
vi.mock('@shared/data/graphqlClient', () => ({ executeGraphQL: vi.fn() }));
vi.mock('@shared/data/dataCloudClient', async orig => ({
  ...(await orig<typeof import('@shared/data/dataCloudClient')>()),
  queryDataCloud: vi.fn(),
}));
const root = '001000000000001AAA',
  other = '001000000000002AAA',
  hidden = '001000000000003AAA';
const dc = vi.mocked(queryDataCloud),
  crm = vi.mocked(executeGraphQL);
beforeEach(() => vi.resetAllMocks());
it('only names visible peers of the focal profile and labels inbound and outbound roles', async () => {
  const input = [
    { src: root, dst: other, kind: 'EMPLOYED_BY' },
    { src: other, dst: root, kind: 'SUPPLIES' },
    { src: root, dst: hidden, kind: 'CPA_FOR' },
    { src: hidden, dst: other, kind: 'TRUSTEE_OF' },
    { src: root, dst: other, kind: 'UNKNOWN' },
    { src: root, dst: root, kind: 'PARENT_OF' },
  ];
  const rows = input.map(row => ({ ...row, root_id: root }));
  dc.mockResolvedValue({ rows, rowCount: rows.length, columns: [], warning: null });
  crm.mockResolvedValue({
    uiapi: {
      query: {
        items: {
          totalCount: 2,
          pageInfo: { hasNextPage: false },
          edges: [
            { node: { Id: root, Name: { value: 'Profile' } } },
            { node: { Id: other, Name: { value: 'Company' } } },
          ],
        },
      },
    },
  });
  const data = await loadNetwork({ ids: [root] });
  const links = data.forFilter('All paths').branches;
  expect(links.map(edgeLabel)).toEqual(['Employer', 'Supplier']);
  expect(links.every(l => data.names.get(l.id) === 'Company')).toBe(true);
  expect(crm.mock.calls[0][0]).not.toContain('OwnerId');
});
it('rejects invalid input and partial results', async () => {
  await expect(loadNetwork({ ids: ["x'"] })).rejects.toThrow();
  expect(dc).not.toHaveBeenCalled();
  dc.mockResolvedValue({ rows: [], rowCount: 0, columns: [], warning: 'capped' });
  await expect(loadNetwork({ ids: [root] })).rejects.toThrow('Incomplete');
  expect(crm).not.toHaveBeenCalled();
});

const named = (Id: string, value: string) => ({ Id, Name: { value } });
const focus = { ...named(root, 'Example Manufacturing'), IsPersonAccount: { value: false } };
const subsidiary = named(other, 'Example Supply');
const person = {
  ...named('001000000000004AAA', 'Jordan M Example'),
  PersonContactId: { value: '003000000000004AAA' },
};
const employee = {
  ...named('003000000000005AAA', 'Taylor Example'),
  Title: { value: 'President and CEO' },
  Account: focus,
};
const page = (...rows: unknown[]) => ({
  edges: rows.map(node => ({ node })),
  totalCount: rows.length,
  pageInfo: { hasNextPage: false },
});
const crmResult = (query: unknown) => ({ uiapi: { query } });
function structure(overrides: Record<string, unknown> = {}) {
  return crmResult({
    focus: page(focus),
    children: page(),
    standard: page(),
    standardReverse: page(),
    fscReverse: page(),
    fsc: page(),
    relations: page(),
    contacts: page(),
    ...overrides,
  });
}

it('keeps regular Contacts distinct, matches Person Contacts, and normalizes reciprocal companies', async () => {
  const relation_id = '07k000000000004AAA';
  const rows = [{ root_id: root, src: root, dst: person.Id, kind: 'CONTACT', relation_id }];
  dc.mockResolvedValue({ rows, rowCount: 1, columns: [], warning: null });
  const outgoing = {
    FinServ__Account__r: focus,
    FinServ__RelatedAccount__r: subsidiary,
    FinServ__Role__r: named('role', 'Subsidiary'),
  };
  const incoming = {
    FinServ__Account__r: subsidiary,
    FinServ__RelatedAccount__r: focus,
    FinServ__Role__r: named('role', 'Holding Company'),
  };
  const active = { IsActive: { value: true } };
  crm.mockImplementation(async q => {
    if (q.includes('NetworkStructure'))
      return structure({
        fsc: page(outgoing, outgoing),
        fscReverse: page(incoming),
        children: page(subsidiary),
        standard: page({
          Account: focus,
          RelatedAccount: subsidiary,
          PartyRoleRelation: named('r', 'Subsidiary'),
        }),
        relations: page(
          { ...active, Contact: employee, Roles: { value: 'Employee' } },
          {
            ...active,
            Contact: { ...named(person.PersonContactId.value, 'Jordan Example'), Account: person },
            Roles: { value: 'Client' },
          },
          { IsActive: { value: false }, Contact: named('003000000000007AAA', 'Inactive') }
        ),
      });
    if (q.includes('items: AccountContactRelation'))
      return crmResult({
        items: page({
          ...active,
          Id: relation_id,
          AccountId: { value: root },
          ContactId: person.PersonContactId,
          Roles: { value: 'Client' },
        }),
      });
    if (q.includes('items: FinServ__FinancialAccount__c')) return crmResult({ items: page() });
    return crmResult({ items: page(focus, subsidiary, person) });
  });
  const graph = await loadNetwork({ ids: [root] });
  expect(graph.forFilter('All paths').branches.map(edgeLabel).sort()).toEqual([
    'Client',
    'President and CEO',
    'Subsidiary',
  ]);
  expect(graph.forFilter('Company structure').branches[0]).toMatchObject({
    id: other,
    edge: { discover: true },
  });
  expect(
    graph
      .forFilter('CRM contacts')
      .branches.map(b => b.id)
      .sort()
  ).toEqual([person.Id, employee.Id]);
  expect(graph.names.get(employee.Id)).toBe('Taylor Example');
  expect(graph.customers.size).toBe(0);
  expect(graph.partial).toBe(false);
  expect(crm.mock.calls.some(([q]) => q.includes(employee.Id))).toBe(false);
});

it('uses direct Contacts only without junctions, suppresses self links and enforces the selected book', async () => {
  dc.mockResolvedValue({ rows: [], rowCount: 0, columns: [], warning: null });
  const read = async (overrides: Record<string, unknown>, owner?: string) => {
    crm.mockImplementation(async q =>
      q.includes('NetworkStructure')
        ? structure({ contacts: page(employee), ...overrides })
        : crmResult({ items: page(focus) })
    );
    return (await loadNetwork({ ids: [root], owner })).forFilter('All paths').branches;
  };
  expect(await read({})).toHaveLength(1);
  expect(await read({ relations: page({ Contact: employee, IsActive: { value: false } }) })).toHaveLength(0);
  expect(await read({ focus: page({ ...focus, IsPersonAccount: { value: true } }) })).toHaveLength(0);
  expect(
    await read({
      relations: page({
        Contact: { ...employee, Account: { ...focus, PersonContactId: { value: employee.Id } } },
        IsActive: { value: true },
      }),
    })
  ).toHaveLength(0);
  expect(await read({}, '005000000000001AAA')).toHaveLength(0);
});
