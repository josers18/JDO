import { it, expect, vi, beforeEach } from 'vitest';
import { executeGraphQL } from '@shared/data/graphqlClient';
import { queryDataCloud } from '@shared/data/dataCloudClient';
import { edgeLabel } from '@shared/data/networkModel';
import { loadNetwork } from '@shared/data/accountNetwork';
vi.mock('@shared/data/graphqlClient', () => ({ executeGraphQL: vi.fn() }));
vi.mock('@shared/data/dataCloudClient', () => ({ queryDataCloud: vi.fn() }));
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
