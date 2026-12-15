import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { executeGraphQL } from '@shared/data/graphqlClient';
import { queryDataCloud } from '@shared/data/dataCloudClient';
import { accounts, drift, positions, insights, balances, type Position } from './practiceData';
import AdvisorDesk from './AdvisorDesk';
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
    rowCount: 1, columns: [], warning: null,
  });
  mount('Advisor insights');
  fireEvent.click(await screen.findByText('Next 100'));
  await screen.findByText(/101–117 of 117/);
  expect(dc.mock.calls[1][0]).toContain('LIMIT 100 OFFSET 100');
  expect(dc.mock.calls[1][0]).toContain(id);
});
