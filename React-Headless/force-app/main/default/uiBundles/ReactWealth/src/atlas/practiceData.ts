import { executeGraphQL } from '@shared/data/graphqlClient';
import { bookAccountFilter, queryDataCloud } from '@shared/data/dataCloudClient';
import { field, stringField as str, relation, type RecordNode } from './wealthAtlasData';

export const isAccount = (id: string) => /^001[a-z0-9]{12}([a-z0-9]{3})?$/i.test(id);
export type Scope = { owner: string; ids: string[] };
function validate({ owner, ids }: Scope) {
  if (!/^005[a-z0-9]{12}([a-z0-9]{3})?$/i.test(owner) || ids.length > 50 || !ids.every(isAccount))
    throw Error('Invalid practice selection');
}
type Connection = {
  edges: { node: RecordNode }[];
  pageInfo: { hasNextPage: boolean; endCursor: string };
  totalCount: number;
};
async function records(object: string, where: string, fields: string) {
  const rows = new Map<string, RecordNode>();
  let after = '';
  for (;;) {
    const result = await executeGraphQL<{
      uiapi: { query: { items: Connection } };
    }>(`query Practice { uiapi { query { items: ${object}(first:200, where:{${where}} ${after}) {
 totalCount pageInfo{ hasNextPage endCursor } edges {node{ Id ${fields
   .split(' ')
   .map(f =>
     f.endsWith('!')
       ? f.slice(0, -1) + ' @optional { Id Name @optional { value } }'
       : f + ' @optional { value }'
   )
   .join(' ')} }}
 } } } }`);
    const page = result.uiapi.query.items;
    const before = rows.size;
    page.edges.forEach(({ node }) => rows.set(node.Id, node));
    if (!page.pageInfo.hasNextPage) {
      if (rows.size !== page.totalCount) throw Error('Incomplete source');
      return [...rows.values()];
    }
    if (before === rows.size || !page.pageInfo.endCursor) throw Error('Pagination stalled');
    after = 'after:' + JSON.stringify(page.pageInfo.endCursor);
  }
}
function filter(s: Scope) {
  validate(s);
  return `OwnerId:{eq:"${s.owner}"}` + (s.ids.length ? ',Id:{in:' + JSON.stringify(s.ids) + '}' : '');
}
export async function accounts(s: Scope) {
  if (!s.ids.length) return [];
  return records('Account', filter(s), 'Name PersonEmail Phone');
}
export async function positions(s: Scope) {
  const rows = await records(
    'FinServ__FinancialHolding__c',
    'FinServ__PrimaryOwner__r:{' + filter(s) + '}',
    'FinServ__PrimaryOwner__r! FinServ__Symbol__c FinServ__MarketValue__c FinServ__AssetClass__c FinServ__LastUpdated__c FinServ__Price__c FinServ__PercentChange__c CurrencyIsoCode'
  );
  return rows.map(row => {
    const account = relation(row, 'FinServ__PrimaryOwner__r');
    const mv = field(row, 'FinServ__MarketValue__c');
    if (
      !account ||
      mv == null ||
      !Number.isFinite(Number(mv)) ||
      Number(mv) < 0 ||
      str(row, 'CurrencyIsoCode') !== 'USD'
    )
      throw Error('Incomplete USD valuation');
    return {
      id: account.Id,
      name: str(account, 'Name'),
      symbol: str(row, 'FinServ__Symbol__c') || 'Unknown',
      asset: str(row, 'FinServ__AssetClass__c') || 'Unclassified',
      value: Number(mv),
      date: str(row, 'FinServ__LastUpdated__c'),
      price: field(row, 'FinServ__Price__c'),
      change: field(row, 'FinServ__PercentChange__c'),
    };
  });
}
export type Position = Awaited<ReturnType<typeof positions>>[number];
export function exposure(rows: Position[]) {
  const values = new Map<string, number>();
  for (const p of rows) values.set(p.asset, (values.get(p.asset) ?? 0) + p.value);
  const total = rows.reduce((sum, p) => sum + p.value, 0);
  return {
    total,
    classes: [
      ...new Set([
        'Equities',
        'Fixed Income',
        'Alternative Investments',
        'Cash Equivalents',
        ...values.keys(),
      ]),
    ].map(asset => ({
      asset,
      value: values.get(asset) ?? 0,
      weight: total ? ((values.get(asset) ?? 0) * 100) / total : 0,
    })),
  };
}
export function drift(rows: Position[], targets: Record<string, string>) {
  const { classes, total } = exposure(rows);
  const weights = classes.map(c => (targets[c.asset]?.trim() ? Number(targets[c.asset]) : NaN));
  if (
    !total ||
    weights.some(v => !Number.isFinite(v) || v < 0 || v > 100) ||
    Math.abs(weights.reduce((a, b) => a + b, 0) - 100) > 0.00001
  )
    return null;
  return classes.map((c, i) => ({
    ...c,
    target: weights[i],
    delta: c.weight - weights[i],
    adjustment: (total * weights[i]) / 100 - c.value,
  }));
}
export async function activities(s: Scope, kind: 'Task' | 'Event' | 'Opportunity' | 'PersonLifeEvent') {
  validate(s);
  if (kind === 'PersonLifeEvent')
    return records(kind, 'PrimaryPerson:{Account:{' + filter(s) + '}}', 'Name EventDate PrimaryPerson!');
  if (kind === 'Opportunity')
    return records(
      kind,
      'Account:{' + filter(s) + '},IsClosed:{eq:false}',
      'Name StageName CloseDate Account!'
    );
  const what = s.ids.length ? ',WhatId:{in:' + JSON.stringify(s.ids) + '}' : ',WhatId:{ne:null}';
  return records(
    kind,
    'OwnerId:{eq:"' + s.owner + '"}' + what + (kind === 'Task' ? ',IsClosed:{eq:false}' : ''),
    'Subject WhatId ' + (kind === 'Task' ? 'ActivityDate' : 'ActivityDateTime')
  );
}
export async function balances(s: Scope) {
  const rows = await records(
    'FinServ__FinancialAccount__c',
    'FinServ__PrimaryOwner__r:{' + filter(s) + '},FinServ__Status__c:{eq:"Open"}',
    'FinServ__FinancialAccountType__c FinServ__Balance__c CurrencyIsoCode'
  );
  const sums = new Map<string, number>();
  let missing = 0;
  for (const row of rows) {
    const v = field(row, 'FinServ__Balance__c');
    if (v === null || str(row, 'CurrencyIsoCode') !== 'USD' || !Number.isFinite(Number(v))) {
      missing++;
      continue;
    }
    const type = str(row, 'FinServ__FinancialAccountType__c') || 'Other';
    sums.set(type, (sums.get(type) ?? 0) + Number(v));
  }
  return { sums: [...sums], missing, count: rows.length };
}
export type Signal = { acct: string; reason: string; amount: number | null; period: string };
function predicate(s: Scope, col: string) {
  validate(s);
  return (
    col +
    ' ' +
    bookAccountFilter(s.owner).accountFilter +
    (s.ids.length ? ' AND ' + col + " IN ('" + s.ids.join("','") + "')" : '')
  );
}
async function read<T>(sql: string) {
  const result = await queryDataCloud<T>(sql, 2000);
  if (result.warning || result.rows.length >= 2000 || result.rowCount !== result.rows.length)
    throw Error('Incomplete data');
  return result.rows;
}
export function outside(s: Scope) {
  return read<{ balance: number; flow: number; clients: number; period: string }>(
    `SELECT SUM(balance_usd__c) balance,SUM(monthly_net_flow_usd__c) flow,COUNT(DISTINCT account_id__c) clients,CAST(MAX(profile_month__c) AS VARCHAR) period FROM BT_Plaid_Held_Away__dlm WHERE ${predicate(s, 'account_id__c')} AND profile_month__c=(SELECT MAX(profile_month__c) FROM BT_Plaid_Held_Away__dlm) AND is_active__c=true AND institution_type__c IN ('Brokerage','Robo-Advisor')`
  );
}
export const feeds = ['Review due', 'Plan below 70%', 'Outside investments', 'Declining sentiment'] as const;
function pageLimit(offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Invalid page');
  return ' LIMIT 100' + (offset ? ' OFFSET ' + offset : '');
}
export function insights(s: Scope, feed: (typeof feeds)[number], offset = 0) {
  const where = predicate(s, 'account_id__c');
  const sql =
    feed === feeds[2]
      ? `SUM(balance_usd__c) amount,CAST(profile_month__c AS VARCHAR) period FROM BT_Plaid_Held_Away__dlm WHERE ${where} AND is_active__c=true AND institution_type__c IN ('Brokerage','Robo-Advisor') AND profile_month__c=(SELECT MAX(profile_month__c) FROM BT_Plaid_Held_Away__dlm) GROUP BY account_id__c,profile_month__c HAVING SUM(balance_usd__c)>0 ORDER BY amount DESC,account_id__c`
      : feed === feeds[3]
        ? `deal_risk_score__c amount, CAST(last_call_date__c AS VARCHAR) period FROM BT_Gong_Call_Sentiment__dlm WHERE ${where} AND profile_week__c=(SELECT MAX(profile_week__c) FROM BT_Gong_Call_Sentiment__dlm) AND overall_sentiment__c IN ('Negative','Very Negative') AND sentiment_trend__c='Declining' ORDER BY amount DESC,account_id__c`
        : `monte_carlo_success_pct__c amount, CAST(next_review_date__c AS VARCHAR) period FROM BT_MoneyGuidePro_Financial_Plans__dlm WHERE ${where} AND profile_month__c=(SELECT MAX(profile_month__c) FROM BT_MoneyGuidePro_Financial_Plans__dlm) AND plan_status__c IN ('Active','Stale') AND ${feed === feeds[0] ? "next_review_date__c <= CURRENT_DATE + INTERVAL '30' DAY ORDER BY next_review_date__c,account_id__c" : 'monte_carlo_success_pct__c < 70 ORDER BY amount,account_id__c'}`;
  return read<Signal & { matches: number }>(
    `SELECT account_id__c acct, COUNT(*) OVER() matches, ${sql}${pageLimit(offset)}`
  );
}
export function edges(s: Scope) {
  return read<{
    src: string;
    dst: string;
    kind: string;
    confidence: number;
    period: string;
    matches: number;
  }>(
    `SELECT src_account_id__c src,dst_account_id__c dst,edge_type__c kind, confidence_pct__c confidence,CAST(edge_discovered_date__c AS VARCHAR) period,COUNT(*) OVER() matches FROM BT_Synth_Relationship_Graph__dlm WHERE ${predicate(s, 'src_account_id__c')} AND edge_type__c IN ('REFERRAL','BUSINESS_OWNER') AND dst_account_id__c LIKE '001%' ORDER BY confidence_pct__c DESC LIMIT 100`
  );
}
export function screening(s: Scope) {
  if (s.ids.length !== 1) throw Error('Choose one account');
  return read<{ rating: string; dt: string }>(
    `SELECT overall_risk_rating__c rating,CAST(last_screened_at__c AS VARCHAR) dt FROM BT_WorldCheck_AML__dlm WHERE ${predicate(s, 'account_id__c')} ORDER BY profile_date__c DESC LIMIT 1`
  );
}

export async function names(ids: string[]) {
  const unique = [...new Set(ids.filter(isAccount))];
  const map = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 50) {
    const rows = await records('Account', 'Id:{in:' + JSON.stringify(unique.slice(i, i + 50)) + '}', 'Name');
    rows.forEach(r => map.set(r.Id, str(r, 'Name') || r.Id));
  }
  return map;
}
export async function milestones(s: Scope) {
  const rows = await activities(s, 'PersonLifeEvent');
  const contacts = [
    ...new Set(rows.map(r => relation(r, 'PrimaryPerson')?.Id).filter((id): id is string => !!id)),
  ];
  const ids = new Map<string, string>();
  for (let i = 0; i < contacts.length; i += 50) {
    const people = await records(
      'Contact',
      'Id:{in:' + JSON.stringify(contacts.slice(i, i + 50)) + '}',
      'AccountId'
    );
    people.forEach(r => ids.set(r.Id, str(r, 'AccountId')));
  }
  return rows
    .map(r => ({
      acct: ids.get(relation(r, 'PrimaryPerson')?.Id || '') || '',
      period: str(r, 'EventDate'),
      reason: str(r, 'Name'),
    }))
    .filter(r => isAccount(r.acct));
}
export async function movement(s: Scope, liquidity: boolean, offset = 0) {
  const query = liquidity
    ? `SELECT person_account_id__c acct, CAST(detected_date__c AS VARCHAR) period, opportunity_score__c amount, COUNT(*) OVER() matches FROM BT_UserGems_Job_Changes__dlm WHERE ${predicate(s, 'person_account_id__c')} AND event_type__c='Departed' AND liquidity_event_flag__c=true AND detected_date__c >= CURRENT_DATE - INTERVAL '180' DAY ORDER BY opportunity_score__c DESC NULLS LAST,person_account_id__c`
    : `SELECT account_id__c acct,CAST(profile_month__c AS VARCHAR) period, SUM(monthly_net_flow_usd__c) amount,COUNT(*) OVER() matches FROM BT_Plaid_Held_Away__dlm WHERE ${predicate(s, 'account_id__c')} AND profile_month__c=(SELECT MAX(profile_month__c) FROM BT_Plaid_Held_Away__dlm) AND is_active__c=true AND institution_type__c IN ('Brokerage','Robo-Advisor') GROUP BY account_id__c,profile_month__c HAVING SUM(monthly_net_flow_usd__c)>0 ORDER BY amount DESC,account_id__c`;
  return read<Signal & { matches: number }>(query + pageLimit(offset));
}
