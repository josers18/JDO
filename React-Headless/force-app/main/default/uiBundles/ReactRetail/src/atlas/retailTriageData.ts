import { generateText } from '@shared/data/aiGenerateClient';
import { invalidateAtlasReads } from '@shared/data/atlasReadCache';
import { loadCenterConfig } from '@shared/data/configCache';
import { queryDataCloudForBook } from '@shared/data/dataCloudClient';
import { decodeEntities } from '@shared/data/decodeEntities';
import { executeGraphQL } from '@shared/data/graphqlClient';
import { createDataSDK } from '@salesforce/platform-sdk';
import { accountId, field, label, numeric, readBook, relation, type Row } from './retailData';
import { readCustomerCrm, readCustomerHoldings } from './retailCustomerData';
import {
  classifyIntent, parseTriageReply, type Card, type ContactInfo, type Evidence, type FinAccount, type HistoryCase, type HistoryTask,
  type InboxItem, type Intent, type RouteInput, type SourceName, type Txn,
} from './retailTriageLogic';

export const NOT_IN_BOOK = "This client isn't in the selected book.";
export const ROUTE_QUEUES = { backOffice: 'FINS_Back_Office', general: 'SDO_Service_General', billing: 'SDO_Service_Billing', tier1: 'FINS_Tier_1_Queue' } as const;

const ownerPattern = /^005\w{12}(\w{3})?$/;
const emailMessagePattern = /^02s\w{12}(\w{3})?$/;
const emailPattern = /^[^\s'"@]+@[^\s'"@]+\.[^\s'"@]+$/;

type Node = Row & { Id: string };
type Edges = { edges?: { node: Node }[] };
type Result = { uiapi?: { query?: Record<string, Edges | undefined> } };
const nodes = (data: Result, key: string) => data.uiapi?.query?.[key]?.edges?.map(({ node }) => node) ?? [];
const str = (value: unknown) => typeof value === 'string' ? value : '';
const ownerName = (row: Row) => label(relation(row, 'Owner'), 'Name', '');

export async function readInbox(ownerId: string): Promise<InboxItem[]> {
  if (!ownerPattern.test(ownerId)) throw new Error('The selected banker could not be verified.');
  const first = await executeGraphQL<Result>(`query RetailTriageInbox { uiapi { query {
    Emails: EmailMessage(first: 25, where: { and: [ { Incoming: { eq: true } }, { ParentId: { eq: null } },
        { MessageDate: { gte: { literal: TODAY } } } ] }, orderBy: { MessageDate: { order: DESC } }) {
      edges { node { Id Subject @optional { value } FromName @optional { value } FromAddress @optional { value }
        MessageDate @optional { value } TextBody @optional { value } RelatedToId @optional { value } } } }
  } } }`);
  const emails = nodes(first, 'Emails').filter(node => emailMessagePattern.test(node.Id));
  const relatedIds = [...new Set(emails.map(node => str(field(node, 'RelatedToId'))).filter(id => accountId.test(id)))];
  const emailIds = emails.map(node => node.Id);

  const [book, routedData, holdingData] = await Promise.all([
    readBook('Account', ownerId, { ids: relatedIds, count: 50 }),
    emailIds.length ? executeGraphQL<Result>(`query RetailTriageRouted { uiapi { query {
      Case(first: 25, where: { SourceId: { in: ${JSON.stringify(emailIds)} } }) { edges { node { Id CaseNumber @optional { value }
        Priority @optional { value } CreatedDate @optional { value } SourceId @optional { value }
        Owner @optional { ... on Group { Name @optional { value } } ... on User { Name @optional { value } } } } } }
    } } }`, undefined, { fresh: true }) : Promise.resolve<Result>({}),
    // The routed and holding reads skip the caches: a route changes them.
    // Today's text and chat requests in the book. New is waiting; any later status means it was routed
    // (Omni-Channel may then hand it from the queue to an agent, so the owner is not the filter).
    executeGraphQL<Result>(`query RetailTriageHolding { uiapi { query {
      Case(first: 25, where: { and: [ { Origin: { in: ["SMS","Chat"] } }, { IsClosed: { eq: false } },
        { CreatedDate: { gte: { literal: TODAY } } }, { Account: { OwnerId: { eq: "${ownerId}" } } } ] }, orderBy: { CreatedDate: { order: DESC } }) {
        edges { node { Id CaseNumber @optional { value } Subject @optional { value } Origin @optional { value } CreatedDate @optional { value }
          Description @optional { value } Status @optional { value } Priority @optional { value } LastModifiedDate @optional { value }
          Owner @optional { ... on Group { Name @optional { value } } ... on User { Name @optional { value } } }
          Account @optional { Id Name @optional { value } } } } }
    } } }`, undefined, { fresh: true }),
  ]);

  const names = new Map(book.rows.map(row => [row.Id, label(row, 'Name')]));
  const routed = new Map(nodes(routedData, 'Case').map(node => [str(field(node, 'SourceId')), {
    caseId: node.Id, caseNumber: label(node, 'CaseNumber'), queue: ownerName(node) || 'Queue',
    priority: label(node, 'Priority', ''), createdAt: str(field(node, 'CreatedDate')),
  }]));
  const emailItems = emails.flatMap((node): InboxItem[] => {
    const clientId = str(field(node, 'RelatedToId'));
    const clientName = names.get(clientId);
    if (!clientName) return [];
    return [{ id: node.Id, kind: 'email', channel: 'email', clientId, clientName, subject: label(node, 'Subject', '(no subject)'),
      body: str(field(node, 'TextBody')), fromName: label(node, 'FromName', ''), fromAddress: str(field(node, 'FromAddress')),
      arrivedAt: str(field(node, 'MessageDate')), routed: routed.get(node.Id) ?? null }];
  });
  const caseItems = nodes(holdingData, 'Case').flatMap((node): InboxItem[] => {
    const account = relation(node, 'Account');
    const clientId = str(account?.Id);
    if (!accountId.test(clientId)) return [];
    return [{ id: node.Id, kind: 'case', channel: field(node, 'Origin') === 'Chat' ? 'chat' : 'sms', clientId, clientName: label(account, 'Name'),
      subject: label(node, 'Subject', '(no subject)'), body: str(field(node, 'Description')), fromName: '', fromAddress: '',
      arrivedAt: str(field(node, 'CreatedDate')), caseNumber: label(node, 'CaseNumber', ''),
      routed: field(node, 'Status') === 'New' ? null : { caseId: node.Id, caseNumber: label(node, 'CaseNumber'), queue: ownerName(node) || 'Queue',
        priority: label(node, 'Priority', ''), createdAt: str(field(node, 'LastModifiedDate')) } }];
  });
  return [...emailItems, ...caseItems].sort((a, b) => Date.parse(b.arrivedAt) - Date.parse(a.arrivedAt));
}

export type QueueStat = { open: number; oldest: string };
export type QueueKey = keyof typeof ROUTE_QUEUES;
export type QueueStats = Partial<Record<QueueKey, QueueStat | null>>;

/** Open cases per routing queue for the banker's book, with the oldest one's created date. */
export async function readQueueStats(ownerId: string): Promise<QueueStats> {
  if (!ownerPattern.test(ownerId)) throw new Error('The selected banker could not be verified.');
  const keys = Object.keys(ROUTE_QUEUES) as QueueKey[];
  const groups = await executeGraphQL<Result>(`query RetailTriageQueues { uiapi { query {
    Group(where: { and: [ { Type: { eq: "Queue" } }, { DeveloperName: { in: ${JSON.stringify(Object.values(ROUTE_QUEUES))} } } ] }) {
      edges { node { Id DeveloperName @optional { value } } } }
  } } }`);
  const idFor = (name: string) => nodes(groups, 'Group').find(node => field(node, 'DeveloperName') === name)?.Id;
  const valid = (id?: string): id is string => !!id && /^00G\w{12}(\w{3})?$/.test(id);
  const block = (alias: string, id: string) => `${alias}: Case(first: 1, where: { and: [ { OwnerId: { eq: "${id}" } }, { IsClosed: { eq: false } },
      { Account: { OwnerId: { eq: "${ownerId}" } } } ] }, orderBy: { CreatedDate: { order: ASC } }) {
      totalCount edges { node { Id CreatedDate @optional { value } } } }`;
  const parts = keys.flatMap(key => { const id = idFor(ROUTE_QUEUES[key]); return valid(id) ? [block(key, id)] : []; });
  if (!parts.length) return {};
  type Counted = { uiapi?: { query?: Record<string, (Edges & { totalCount?: number }) | undefined> } };
  const data = await executeGraphQL<Counted>(`query RetailTriageQueueStats { uiapi { query { ${parts.join('\n')} } } }`);
  return Object.fromEntries(keys.map(key => {
    const conn = data.uiapi?.query?.[key];
    if (!conn) return [key, null];
    const first = conn.edges?.[0]?.node;
    return [key, { open: conn.totalCount ?? 0, oldest: first ? str(field(first, 'CreatedDate')) : '' }];
  }));
}

export type TriageClient ={ name: string; segment: string; category: string; owner: string; holdings: { id: string; name: string }[] };

export async function readTriageClient(ownerId: string, clientId: string): Promise<TriageClient> {
  if (!accountId.test(clientId)) throw new Error(NOT_IN_BOOK);
  const book = await readBook('Account', ownerId, { record: clientId, count: 1 });
  const customer = book.rows[0];
  if (!customer) throw new Error(NOT_IN_BOOK);
  const [profile, holdings] = await Promise.all([
    executeGraphQL<Result>(`query RetailTriageProfile { uiapi { query {
      Account(where: { Id: { eq: "${clientId}" } }) { edges { node { Id Name @optional { value } FinServ__CustomerSegment__c @optional { value }
        FinServ__ClientCategory__c @optional { value } Owner @optional { Name @optional { value } } } } }
    } } }`),
    readCustomerHoldings(customer),
  ]);
  const node = nodes(profile, 'Account')[0];
  return { name: label(node ?? customer, 'Name'), segment: label(node, 'FinServ__CustomerSegment__c'), category: label(node, 'FinServ__ClientCategory__c'),
    owner: label(relation(node, 'Owner'), 'Name', ''), holdings: holdings.rows.map(row => ({ id: row.Id, name: label(row, 'Name') })) };
}

export async function readEmailOnFile(ownerId: string, clientId: string, fromAddress: string): Promise<boolean> {
  if (!accountId.test(clientId) || !emailPattern.test(fromAddress)) return false;
  const email = fromAddress.toLowerCase();
  const result = await queryDataCloudForBook<Row>(filter => `SELECT COUNT(*) AS n FROM ssot__ContactPointEmail__dlm WHERE ssot__PartyId__c = '${clientId}' AND ssot__PartyId__c ${filter} AND LOWER(ssot__EmailAddress__c) = '${email}'`, ownerId, 1, true);
  return (numeric(result.rows[0]?.n) ?? 0) > 0;
}

// Wires, payroll, bills, fees and loan draws are debits on the account but not card purchases.
const NON_CARD_CATEGORIES = "'Transfer','Financial','Business Services','Bills & Utilities','Fees & Charges'";
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

export async function readCardTransactions(ownerId: string, clientId: string, arrivedAt: string): Promise<Txn[]> {
  const arrived = Date.parse(arrivedAt);
  if (!accountId.test(clientId) || Number.isNaN(arrived)) return [];
  const from = stamp(Math.floor(arrived / 86400000) * 86400000 - 30 * 86400000);
  const to = stamp(arrived);
  // The Snowflake stream only: the transactions DMO also unions a Databricks stream that can hang every query on it.
  const result = await queryDataCloudForBook<Row>(filter => `
    SELECT transactiondate__c dt, CAST(amount__c AS DECIMAL(18,2)) amt, description__c merchant,
           transaction_category__c cat, accountid__c fa
    FROM Financial_Transactions_BT_Snow__dll
    WHERE sfaccountid__c = '${clientId}' AND sfaccountid__c ${filter}
      AND transaction_type__c = 'Debit' AND transaction_category__c NOT IN (${NON_CARD_CATEGORIES})
      AND transactiondate__c >= TIMESTAMP '${from}' AND transactiondate__c <= TIMESTAMP '${to}'
    ORDER BY transactiondate__c DESC LIMIT 120`, ownerId, 120, true);
  return result.rows.flatMap((row): Txn[] => {
    const amount = numeric(row.amt);
    return amount == null ? [] : [{ date: str(row.dt), amount, merchant: decodeEntities(str(row.merchant)),
      category: decodeEntities(str(row.cat)), accountId: str(row.fa), type: 'Debit' }];
  });
}

const DAY_MS = 86400000;
const toTxns = (rows: Row[], type: 'Debit' | 'Credit'): Txn[] => rows.flatMap((row): Txn[] => {
  const amount = numeric(row.amt);
  return amount == null ? [] : [{ date: str(row.dt), amount, merchant: decodeEntities(str(row.merchant)),
    category: decodeEntities(str(row.cat)), accountId: str(row.fa), type, status: str(row.st), ...(row.pd ? { posted: str(row.pd) } : {}) }];
});

/** Fee debits (overdraft, NSF, service, late) in the 90 days before the request. */
export async function readFees(ownerId: string, clientId: string, arrivedAt: string): Promise<Txn[]> {
  const arrived = Date.parse(arrivedAt);
  if (!accountId.test(clientId) || Number.isNaN(arrived)) return [];
  const result = await queryDataCloudForBook<Row>(filter => `
    SELECT transactiondate__c dt, CAST(amount__c AS DECIMAL(18,2)) amt, description__c merchant,
           transaction_category__c cat, accountid__c fa, transaction_status__c st
    FROM Financial_Transactions_BT_Snow__dll
    WHERE sfaccountid__c = '${clientId}' AND sfaccountid__c ${filter}
      AND transaction_type__c = 'Debit' AND description__c LIKE '%Fee%'
      AND transactiondate__c >= TIMESTAMP '${stamp(arrived - 90 * DAY_MS)}' AND transactiondate__c <= TIMESTAMP '${stamp(arrived)}'
    ORDER BY transactiondate__c DESC LIMIT 20`, ownerId, 20, true);
  return toTxns(result.rows, 'Debit');
}

/** Payroll and other deposits (credits) in the 30 days before the request, pending ones included. */
export async function readDeposits(ownerId: string, clientId: string, arrivedAt: string): Promise<Txn[]> {
  const arrived = Date.parse(arrivedAt);
  if (!accountId.test(clientId) || Number.isNaN(arrived)) return [];
  const result = await queryDataCloudForBook<Row>(filter => `
    SELECT transactiondate__c dt, CAST(amount__c AS DECIMAL(18,2)) amt, description__c merchant,
           transaction_category__c cat, accountid__c fa, transaction_status__c st, postingdate__c pd
    FROM Financial_Transactions_BT_Snow__dll
    WHERE sfaccountid__c = '${clientId}' AND sfaccountid__c ${filter}
      AND transaction_type__c = 'Credit' AND transaction_category__c IN ('Paycheck','Transfer')
      AND transactiondate__c >= TIMESTAMP '${stamp(arrived - 30 * DAY_MS)}' AND transactiondate__c <= TIMESTAMP '${stamp(arrived + DAY_MS)}'
    ORDER BY transactiondate__c DESC LIMIT 20`, ownerId, 20, true);
  return toTxns(result.rows, 'Credit');
}

/** Cards on file in Salesforce for the client. */
export async function readCards(clientId: string): Promise<Card[]> {
  if (!accountId.test(clientId)) return [];
  const data = await executeGraphQL<Result>(`query RetailTriageCards { uiapi { query {
    FinServ__Card__c(first: 10, where: { FinServ__AccountHolder__c: { eq: "${clientId}" } }) { edges { node { Id Name @optional { value }
      Card_Type__c @optional { value } Card_Status__c @optional { value } Card_Number__c @optional { value }
      FinServ__FinancialAccount__r @optional { Name @optional { value } } } } }
  } } }`);
  return nodes(data, 'FinServ__Card__c').map(node => {
    const account = label(relation(node, 'FinServ__FinancialAccount__r'), 'Name', '');
    const number = field(node, 'Card_Number__c');
    const last4 = number != null && number !== '' ? String(number).replace(/\D/g, '').slice(-4) : account.match(/(\d{4})\s*$/)?.[1] ?? '';
    return { id: node.Id, name: label(node, 'Name'), type: label(node, 'Card_Type__c', ''), status: label(node, 'Card_Status__c', ''), last4, account };
  });
}

/** The client's financial accounts with balance and overdraft settings. */
export async function readFinAccounts(clientId: string): Promise<FinAccount[]> {
  if (!accountId.test(clientId)) return [];
  const data = await executeGraphQL<Result>(`query RetailTriageAccounts { uiapi { query {
    FinServ__FinancialAccount__c(first: 20, where: { FinServ__PrimaryOwner__c: { eq: "${clientId}" } }) { edges { node { Id Name @optional { value }
      FinServ__FinancialAccountType__c @optional { value } FinServ__Balance__c @optional { value } FinServ__Status__c @optional { value }
      FinServ__OverdraftProtection__c @optional { value } FinServ__OverdraftLinkedAccount__r @optional { Name @optional { value } } } } }
  } } }`);
  return nodes(data, 'FinServ__FinancialAccount__c').map(node => ({ id: node.Id, name: label(node, 'Name'),
    type: label(node, 'FinServ__FinancialAccountType__c', ''), balance: numeric(field(node, 'FinServ__Balance__c')) ?? null,
    overdraftProtection: field(node, 'FinServ__OverdraftProtection__c') === true,
    linkedAccount: label(relation(node, 'FinServ__OverdraftLinkedAccount__r'), 'Name', ''), status: label(node, 'FinServ__Status__c', '') }));
}

/** Phone and email from Data 360 contact points, mailing address from the person account. */
export async function readContact(ownerId: string, clientId: string): Promise<ContactInfo> {
  if (!accountId.test(clientId)) return { phones: [], emails: [], address: '' };
  const [phones, emails, account] = await Promise.all([
    queryDataCloudForBook<Row>(filter => `SELECT DISTINCT ssot__FormattedE164PhoneNumber__c phone FROM ssot__ContactPointPhone__dlm WHERE ssot__PartyId__c = '${clientId}' AND ssot__PartyId__c ${filter} LIMIT 3`, ownerId, 3, true),
    queryDataCloudForBook<Row>(filter => `SELECT DISTINCT ssot__EmailAddress__c email FROM ssot__ContactPointEmail__dlm WHERE ssot__PartyId__c = '${clientId}' AND ssot__PartyId__c ${filter} LIMIT 3`, ownerId, 3, true),
    executeGraphQL<Result>(`query RetailTriageAddress { uiapi { query {
      Account(where: { Id: { eq: "${clientId}" } }) { edges { node { Id PersonMailingStreet @optional { value } PersonMailingCity @optional { value }
        PersonMailingState @optional { value } PersonMailingPostalCode @optional { value } } } }
    } } }`),
  ]);
  const node = nodes(account, 'Account')[0];
  const part = (name: string) => node ? label(node, name, '') : '';
  const cityLine = [part('PersonMailingCity'), [part('PersonMailingState'), part('PersonMailingPostalCode')].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return { phones: [...new Set(phones.rows.map(row => str(row.phone)).filter(Boolean))],
    emails: [...new Set(emails.rows.map(row => str(row.email)).filter(Boolean))],
    address: [part('PersonMailingStreet').replace(/\s*\n\s*/g, ', '), cityLine].filter(Boolean).join(', ') };
}

/** Runs the readers the plan asks for. A failed source is left out rather than failing the triage. */
export async function readEvidence(plan: SourceName[], ownerId: string, clientId: string, arrivedAt: string,
  onDone?: (source: SourceName, ok: boolean) => void): Promise<Evidence> {
  const readers: Record<SourceName, () => Promise<Evidence[SourceName]>> = {
    cardActivity: () => readCardTransactions(ownerId, clientId, arrivedAt),
    fees: () => readFees(ownerId, clientId, arrivedAt),
    deposits: () => readDeposits(ownerId, clientId, arrivedAt),
    cards: () => readCards(clientId),
    accounts: () => readFinAccounts(clientId),
    contact: () => readContact(ownerId, clientId),
  };
  const results = await Promise.all(plan.map(source => readers[source]().then(
    value => { onDone?.(source, true); return [source, value] as const; },
    () => { onDone?.(source, false); return [source, undefined] as const; })));
  return Object.fromEntries(results.filter(([, value]) => value !== undefined));
}

export async function readTriageHistory(ownerId: string, clientId: string): Promise<{ tasks: HistoryTask[]; cases: HistoryCase[] }> {
  if (!accountId.test(clientId)) throw new Error(NOT_IN_BOOK);
  const [tasks, cases] = await Promise.all([
    readCustomerCrm('Task', ownerId, { Id: clientId }, 25),
    executeGraphQL<Result>(`query RetailTriageCases { uiapi { query {
      Case(first: 10, where: { AccountId: { eq: "${clientId}" } }, orderBy: { CreatedDate: { order: DESC } }) { edges { node { Id
        CaseNumber @optional { value } Subject @optional { value } Status @optional { value } Priority @optional { value }
        Origin @optional { value } CreatedDate @optional { value } IsClosed @optional { value }
        Owner @optional { ... on Group { Name @optional { value } } ... on User { Name @optional { value } } } } } }
    } } }`),
  ]);
  return {
    tasks: tasks.rows.map(row => ({ id: row.Id, subject: label(row, 'Subject'), date: str(field(row, 'ActivityDate')), status: label(row, 'Status', '') })),
    cases: nodes(cases, 'Case').map(node => ({ id: node.Id, number: label(node, 'CaseNumber'), subject: label(node, 'Subject'),
      status: label(node, 'Status', ''), priority: label(node, 'Priority', ''), origin: label(node, 'Origin', ''),
      createdAt: str(field(node, 'CreatedDate')), closed: field(node, 'IsClosed') === true, owner: ownerName(node) || 'Queue' })),
  };
}

const TRIAGE_PROMPT = 'You triage a retail bank client\'s request. Classify it into exactly one intent: Card dispute, Lost or stolen card, Fee question, Deposit hold, Check order, Contact update, Account question. Then list the data a banker must look at to resolve it, from: cardActivity (recent card purchases), fees (fees and charges), deposits (recent and pending deposits), cards (cards on file), accounts (deposit accounts, balances, overdraft settings), contact (phone, email and mailing address on file). Reply with JSON only: {"intent": "<one value>", "summary": "<one sentence, using only the request>", "needs": ["<source>", ...]}.';

/** Agentforce reads the email. A missing model, bad JSON or a timeout falls back to the keyword rules. */
export async function readIntent(subject: string, body: string): Promise<{ intent: Intent; summary: string; needs: SourceName[]; source: 'model' | 'rules' }> {
  const rules = { intent: classifyIntent(`${subject}\n${body}`), summary: '', needs: [], source: 'rules' as const };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const config = await loadCenterConfig('retail');
    const result = await Promise.race([
      generateText({ task: 'freeform', modelName: config.models.freeform, ...config.params, prompt: TRIAGE_PROMPT, context: `Subject: ${subject}\n\n${body}` }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 25000); }),
    ]);
    const parsed = result.source === 'model' ? parseTriageReply(result.text) : null;
    return parsed ? { ...parsed, source: 'model' } : rules;
  } catch {
    return rules;
  } finally {
    clearTimeout(timer);
  }
}

/** Posts the 'route' action to CrmWriteRest (same endpoint and envelope as crmWrite). */
export async function routeWrite(input: RouteInput): Promise<string> {
  const sdk = await createDataSDK();
  if (!sdk.fetch) throw new Error('fetch is not available on this surface');
  // Without Sforce-Auto-Assign: FALSE the API runs the case assignment rule, which hands the case to the
  // default case owner instead of the queue the banker picked.
  const res = await sdk.fetch('/services/apexrest/crm/write', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Sforce-Auto-Assign': 'FALSE' }, body: JSON.stringify(input) });
  const json: unknown = await res.json();
  const ok = typeof json === 'object' && json !== null && 'success' in json && json.success === true;
  if (!res.ok || !ok) {
    const message = typeof json === 'object' && json !== null && 'error' in json && typeof json.error === 'string' ? json.error : '';
    throw new Error(message || `Routing failed (HTTP ${res.status})`);
  }
  invalidateAtlasReads();
  return typeof json === 'object' && json !== null && 'id' in json && typeof json.id === 'string' ? json.id : '';
}

