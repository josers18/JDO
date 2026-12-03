/** Pure logic for the UC-16 Triage & Route panel. No React, no I/O. */

export const INTENTS = ['Card dispute', 'Lost or stolen card', 'Fee question', 'Deposit hold', 'Check order', 'Contact update', 'Account question'] as const;
export type Intent = typeof INTENTS[number];

/** The data Agentforce can ask for after it reads a request. Each answer becomes one context card. */
export const SOURCES = ['cardActivity', 'fees', 'deposits', 'cards', 'accounts', 'contact'] as const;
export type SourceName = typeof SOURCES[number];
export type SourceKind = 'dc' | 'crm' | 'email';
export const SOURCE_INFO: Record<SourceName, { step: string; from: string; kind: SourceKind }> = {
  cardActivity: { step: 'card activity', from: 'Data 360 · card transactions', kind: 'dc' },
  fees: { step: 'fees and charges', from: 'Data 360 · fee transactions', kind: 'dc' },
  deposits: { step: 'recent deposits', from: 'Data 360 · deposit transactions', kind: 'dc' },
  cards: { step: 'cards on file', from: 'Salesforce · cards', kind: 'crm' },
  accounts: { step: 'deposit accounts', from: 'Salesforce · financial accounts', kind: 'crm' },
  contact: { step: 'contact details on file', from: 'Data 360 · contact points', kind: 'dc' },
};
/** What each intent can't be resolved without; the model may ask for more. */
export const INTENT_SOURCES: Record<Intent, SourceName[]> = {
  'Card dispute': ['cardActivity', 'cards'],
  'Lost or stolen card': ['cards', 'cardActivity', 'contact'],
  'Fee question': ['fees', 'accounts'],
  'Deposit hold': ['deposits', 'accounts'],
  'Check order': ['accounts', 'contact'],
  'Contact update': ['contact'],
  'Account question': ['accounts'],
};

export type Txn = { date: string; amount: number; merchant: string; category: string; accountId: string; type?: string; status?: string; posted?: string };
export type Card = { id: string; name: string; type: string; status: string; last4: string; account: string };
export type FinAccount = { id: string; name: string; type: string; balance: number | null; overdraftProtection: boolean; linkedAccount: string; status: string };
export type ContactInfo = { phones: string[]; emails: string[]; address: string };
export type Evidence = { cardActivity?: Txn[]; fees?: Txn[]; deposits?: Txn[]; cards?: Card[]; accounts?: FinAccount[]; contact?: ContactInfo };

export type HistoryTask = { id: string; subject: string; date: string; status: string };
export type HistoryCase = { id: string; number: string; subject: string; status: string; priority: string;
  origin: string; createdAt: string; closed: boolean; owner: string };
export type Reason = { label: string; detail: string; source: string; date: string; recordId?: string };
export type ChargeMatch = { txn: Txn; largestThisWeek: boolean; others: { count: number; min: number; max: number } };
export type ContextCard = { id: SourceName | 'history'; kind: SourceKind; title: string; headline: string; lines: string[]; source: string; highlight?: boolean };
export type QueueName = 'FINS_Back_Office' | 'SDO_Service_General' | 'SDO_Service_Billing' | 'FINS_Tier_1_Queue';
export type RoutePriority = 'High' | 'Medium' | 'Low';
/** One banker task in the route plan; `inDays` is business days from the routing day, unless `due` (YYYY-MM-DD) pins a date. */
export type PlanStep = { subject: string; priority: 'High' | 'Normal'; inDays: number; due?: string };
export type Triage = {
  intent: Intent; summary: string; urgency: 'High' | 'Medium'; urgencyWhy: string[];
  route: { queue: QueueName; queueLabel: string; priority: RoutePriority; recordType?: string; recordTypeLabel?: string;
    typeLabel: string; reason: string; caseType: string; linkCase?: HistoryCase };
  steps: PlanStep[]; reasons: Reason[]; cards: ContextCard[]; match: ChargeMatch | null;
};
export type InboxItem = {
  id: string; kind: 'email' | 'case'; channel: 'email' | 'sms' | 'chat';
  clientId: string; clientName: string; subject: string; body: string;
  fromName: string; fromAddress: string; arrivedAt: string; caseNumber?: string;
  routed: null | { caseId: string; caseNumber: string; queue: string; priority: string; createdAt: string };
};
/** Body of the 'route' action posted to CrmWriteRest. */
export type RouteInput = {
  action: 'route'; requestId: string; subject: string; description: string; accountId: string; sourceId: string;
  queue: QueueName; priority: RoutePriority; recordType?: string; reason?: string; caseType?: string; parentId?: string;
  ownerId: string; followUpSubject: string; dueDate: string; steps: { subject: string; priority: 'High' | 'Normal'; dueDate: string }[];
};

export const QUEUE_LABELS: Record<QueueName, string> = {
  FINS_Back_Office: 'Back Office', SDO_Service_General: 'General', SDO_Service_Billing: 'Billing', FINS_Tier_1_Queue: 'Tier 1',
};

const normalize = (text: string) => text.replace(/[’‘]/g, "'").toLowerCase();
const UNAUTHORIZED = /(don't|do not|didn't) (recognize|make|authorize)|unauthori[sz]ed|fraud/;

export function classifyIntent(text: string): Intent {
  const t = normalize(text);
  if ((UNAUTHORIZED.test(t) || /dispute/.test(t)) && /(charge|transaction|payment|purchase|card)/.test(t)) return 'Card dispute';
  if (/(lost|stolen|missing|can't find|cannot find).{0,30}card|card.{0,20}(lost|stolen|missing)/.test(t)) return 'Lost or stolen card';
  if (/\bfee\b|overdraft/.test(t)) return 'Fee question';
  if (/(deposit|paycheck|direct dep).{0,40}(hold|clear|available|pending)|(hold|clear|available).{0,40}(deposit|paycheck|funds)/.test(t)) return 'Deposit hold';
  if (/\b(order|reorder|box of|out of)\b.{0,30}\bchecks\b|\bchecks\b.{0,20}\b(order|reorder)/.test(t)) return 'Check order';
  if (/(phone|number|address|email).{0,40}(chang|updat)|(chang|updat|new).{0,40}(phone|number|address|email)/.test(t)) return 'Contact update';
  return 'Account question';
}

export function parseTriageReply(text: string): { intent: Intent; summary: string; needs: SourceName[] } | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned); } catch { return null; }
  if (typeof parsed !== 'object' || parsed === null || !('intent' in parsed)) return null;
  const intent = INTENTS.find(value => value === parsed.intent);
  if (!intent) return null;
  const summary = 'summary' in parsed && typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  const asked = 'needs' in parsed && Array.isArray(parsed.needs) ? parsed.needs : [];
  return { intent, summary: summary.length <= 240 ? summary : '', needs: SOURCES.filter(source => asked.includes(source)) };
}

/** The intent's must-haves first, then anything else the model asked for. */
export function planSources(intent: Intent, asked: readonly string[]): SourceName[] {
  const required = INTENT_SOURCES[intent];
  return [...required, ...SOURCES.filter(source => asked.includes(source) && !required.includes(source))];
}

export function firstLine(body: string): string {
  const line = body.split(/\r?\n/).map(part => part.trim()).find(part => part && !/^(hi|hello|dear)\b[^.!?]*,?$/i.test(part));
  if (!line) return '';
  const sentence = line.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? line;
  return sentence.length > 90 ? `${sentence.slice(0, 89).trimEnd()}…` : sentence;
}

const toMs = (value: string) => {
  const iso = value.trim().replace(/\s*UTC$/i, 'Z').replace(' ', 'T');
  return Date.parse(/(?:z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);
};

export function minutesBetween(fromIso: string, toIso: string): number | null {
  const from = toMs(fromIso);
  const to = toMs(toIso);
  return Number.isNaN(from) || Number.isNaN(to) ? null : Math.max(0, Math.round((to - from) / 60000));
}

export function ago(minutes: number | null): string {
  if (minutes == null) return '';
  if (minutes < 1) return 'Just now';
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} hr ago`;
}

const DAY = 86400000;

export function matchCharge(txns: Txn[], arrivedAt: string, body: string): ChargeMatch | null {
  const arrived = toMs(arrivedAt);
  if (Number.isNaN(arrived)) return null;
  const inWindow = txns.filter(txn => {
    const at = toMs(txn.date);
    return txn.type !== 'Credit' && txn.amount > 0 && at >= arrived - 7 * DAY && at <= arrived;
  });
  const dayStart = Math.floor(arrived / DAY) * DAY;
  // The client named the amount: that exact debit in the last 30 days is the charge.
  const named = body.match(/\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/)?.[1];
  const amount = named ? Number(named.replace(/,/g, '')) : NaN;
  const exact = Number.isNaN(amount) ? undefined : txns
    .filter(txn => txn.type !== 'Credit' && Math.abs(txn.amount - amount) < 0.005 && toMs(txn.date) >= arrived - 30 * DAY && toMs(txn.date) <= arrived)
    .reduce<Txn | undefined>((best, txn) => !best || toMs(txn.date) > toMs(best.date) ? txn : best, undefined);
  const yesterday = /\byesterday\b/i.test(body)
    ? inWindow.filter(txn => { const at = toMs(txn.date); return at >= dayStart - DAY && at < dayStart; })
    : [];
  const candidates = yesterday.length ? yesterday : inWindow;
  const pick = exact ?? candidates.reduce<Txn | null>((best, txn) => !best || txn.amount > best.amount ? txn : best, null);
  if (!pick) return null;
  // "This week" is the seven days up to the charge.
  const pickAt = toMs(pick.date);
  const week = exact ? txns.filter(txn => { const at = toMs(txn.date); return txn.type !== 'Credit' && txn.amount > 0 && at > pickAt - 7 * DAY && at <= pickAt; }) : inWindow;
  const rest = week.filter(txn => txn !== pick).map(txn => txn.amount);
  return {
    txn: pick,
    largestThisWeek: rest.length > 0 && rest.every(amount => amount < pick.amount),
    others: { count: rest.length, min: rest.length ? Math.min(...rest) : 0, max: rest.length ? Math.max(...rest) : 0 },
  };
}

export const money2 = (amount: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
const fmt = (value: string, options: Intl.DateTimeFormatOptions, fallback: string) => {
  const at = toMs(value);
  return Number.isNaN(at) ? fallback : new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(at);
};
const shortDate = (value: string) => fmt(value, { month: 'short', day: 'numeric', year: 'numeric' }, '—');
const dayLabel = (value: string) => fmt(value, { month: 'short', day: 'numeric' }, '—');
const weekdayLabel = (value: string) => fmt(value, { weekday: 'short', month: 'short', day: 'numeric' }, '—');
const monthName = (value: string) => fmt(value, { month: 'long' }, 'earlier');
const newest = <T>(rows: T[], when: (row: T) => string) => rows.reduce<T | undefined>((best, row) => !best || toMs(when(row)) > toMs(when(best)) ? row : best, undefined);
const byNewest = (rows: Txn[]) => [...rows].sort((a, b) => toMs(b.date) - toMs(a.date));
const sum = (rows: Txn[]) => rows.reduce((total, txn) => total + txn.amount, 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function nextDay(today: string): string {
  const parsed = new Date(`${today}T12:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

/** Adds business days (Monday to Friday) to a YYYY-MM-DD date. Zero keeps the day. */
export function addBusinessDays(day: string, count: number): string {
  const parsed = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  for (let left = count; left > 0;) {
    parsed.setUTCDate(parsed.getUTCDate() + 1);
    if (parsed.getUTCDay() % 6 !== 0) left -= 1;
  }
  return parsed.toISOString().slice(0, 10);
}

/** "Cumulus Everyday Checking - 6927" becomes "Checking 6927". */
export function shortAccountName(name: string): string {
  const m = name.match(/(Checking|Savings)\D*(\d{4})\s*$/i);
  return m ? `${m[1]} ${m[2]}` : name;
}

const cardLabel = (card: Card | undefined) => !card ? 'the card'
  : `the ${card.type ? `${card.type.toLowerCase()} ` : ''}card${card.last4 ? ` ending ${card.last4}` : ''}`;
const isChecking = (account: FinAccount) => /checking/i.test(account.name);
const isSavings = (account: FinAccount) => /savings/i.test(account.name);
const deposits = (accounts: FinAccount[] = []) => accounts.filter(account => /deposit/i.test(account.type) || isChecking(account) || isSavings(account));
/** The bank's posting date when it has one (a check hold); otherwise ACH timing, the business day after it lands. */
const availableOn = (txn: Txn) => {
  const posted = txn.posted ? toMs(txn.posted) : NaN;
  return Number.isNaN(posted) ? addBusinessDays(new Date(toMs(txn.date)).toISOString().slice(0, 10), 1) : new Date(posted).toISOString().slice(0, 10);
};
const LARGE_DEPOSIT = 5525;

function cardFor(intent: Intent, source: SourceName, ev: Evidence, match: ChargeMatch | null, arrivedAt: string, holdings: { id: string; name: string }[]): ContextCard | null {
  const { from, kind } = SOURCE_INFO[source];
  const base = { id: source, kind, source: from };
  const arrived = toMs(arrivedAt);
  switch (source) {
    case 'cardActivity': {
      const rows = ev.cardActivity;
      if (!rows) return null;
      if (match) {
        const account = holdings.find(h => h.id.slice(0, 15) === match.txn.accountId.slice(0, 15));
        return { ...base, title: 'Matching charge', highlight: true,
          headline: `${money2(match.txn.amount)} on ${dayLabel(match.txn.date)} · ${match.txn.merchant}${account ? ` · ${shortAccountName(account.name)}` : ''}`,
          lines: match.largestThisWeek ? [`Largest that week · ${match.others.count} others ${money2(match.others.min)}–${money2(match.others.max)}`] : [] };
      }
      const week = byNewest(rows.filter(txn => toMs(txn.date) >= arrived - 7 * DAY));
      return { ...base, title: intent === 'Card dispute' ? 'Card activity · no match' : 'Card activity · last 7 days',
        headline: week.length ? `${plural(week.length, 'card purchase')} · ${money2(sum(week))}` : 'No card purchases in the last 7 days',
        lines: week.slice(0, 3).map(txn => `${dayLabel(txn.date)} · ${money2(txn.amount)} · ${txn.merchant}${txn.status === 'Pending' ? ' · pending' : ''}`) };
    }
    case 'fees': {
      const rows = ev.fees;
      if (!rows) return null;
      const sorted = byNewest(rows);
      return { ...base, title: 'Fees · last 90 days', highlight: rows.length > 0,
        headline: rows.length ? `${plural(rows.length, 'fee')} · ${money2(sum(rows))}` : 'No fees posted in the last 90 days',
        lines: rows.length ? sorted.slice(0, 3).map(txn => `${dayLabel(txn.date)} · ${txn.merchant} · ${money2(txn.amount)}`) : ['The fee may still be pending'] };
    }
    case 'deposits': {
      const rows = byNewest(ev.deposits ?? []);
      if (!ev.deposits) return null;
      const pending = rows.find(txn => txn.status === 'Pending');
      const prior = pending && rows.find(txn => txn !== pending && txn.status !== 'Pending' && txn.merchant === pending.merchant);
      if (pending) return { ...base, title: 'Pending deposit', highlight: true,
        headline: `${money2(pending.amount)} · ${pending.merchant} · pending since ${dayLabel(pending.date)}`,
        lines: [`Expected available ${weekdayLabel(availableOn(pending))}`, ...(prior ? [`Last one posted ${dayLabel(prior.date)} · ${money2(prior.amount)}`] : [])] };
      return { ...base, title: 'Deposits · last 30 days', headline: rows.length ? 'No deposit is pending' : 'No deposits in the last 30 days',
        lines: rows.slice(0, 3).map(txn => `${dayLabel(txn.date)} · ${money2(txn.amount)} · ${txn.merchant}`) };
    }
    case 'cards': {
      const rows = ev.cards;
      if (!rows) return null;
      return { ...base, title: 'Cards on file', headline: rows.length ? plural(rows.length, 'card') : 'No cards on file in Salesforce',
        lines: rows.slice(0, 3).map(card => [card.name, card.type, card.status, card.last4 && `ends ${card.last4}`].filter(Boolean).join(' · ')) };
    }
    case 'accounts': {
      const rows = deposits(ev.accounts);
      if (!ev.accounts) return null;
      const checking = rows.find(isChecking) ?? rows[0];
      const headline = !rows.length ? 'No deposit accounts on file'
        : intent === 'Fee question' && checking ? (checking.overdraftProtection
          ? `Overdraft protection on ${shortAccountName(checking.name)}${checking.linkedAccount ? ` · linked to ${shortAccountName(checking.linkedAccount)}` : ''}`
          : `No overdraft protection on ${shortAccountName(checking.name)}`)
        : intent === 'Check order' && checking ? `Checks for ${shortAccountName(checking.name)}`
        : plural(rows.length, 'deposit account');
      return { ...base, title: 'Deposit accounts', headline, highlight: intent === 'Fee question' && !!checking && !checking.overdraftProtection,
        lines: rows.slice(0, 3).map(account => [shortAccountName(account.name), account.balance == null ? '' : money2(account.balance), account.status].filter(Boolean).join(' · ')) };
    }
    case 'contact': {
      const info = ev.contact;
      if (!info) return null;
      return { ...base, title: 'Contact details on file', headline: info.phones.length ? `Phone ${info.phones.join(' · ')}` : 'No phone on file',
        lines: [...info.emails.slice(0, 1), info.address ? `Mails to ${info.address}` : 'No mailing address on file'] };
    }
  }
}

const TOPIC: Record<Intent, RegExp> = {
  'Card dispute': /dispute|fraud|unauthori|charge/i, 'Lost or stolen card': /card|fraud|lost|stolen/i,
  'Fee question': /fee|overdraft|refund/i, 'Deposit hold': /deposit|hold|funds/i, 'Check order': /check/i,
  'Contact update': /phone|address|email|contact/i, 'Account question': /./,
};

function routeFor(intent: Intent, ctx: { first: string; ev: Evidence; match: ChargeMatch | null; high: boolean; unauthorized: boolean; summary: string; body: string; arrivedAt: string }):
  { route: Omit<Triage['route'], 'queueLabel' | 'linkCase'>; steps: PlanStep[]; urgencyWhy: string[] } {
  const { first, ev, match } = ctx;
  const card = ev.cards?.find(c => c.status === 'Active') ?? ev.cards?.[0];
  const accounts = deposits(ev.accounts);
  const checking = accounts.find(isChecking) ?? accounts[0];
  const savings = accounts.find(isSavings);
  const address = ev.contact?.address;
  const step = (subject: string, priority: PlanStep['priority'] = 'Normal', inDays = 0): PlanStep => ({ subject, priority, inDays });
  switch (intent) {
    case 'Card dispute': {
      const charge = match ? `${money2(match.txn.amount)} at ${match.txn.merchant} on ${dayLabel(match.txn.date)}` : '';
      return { route: { queue: 'FINS_Back_Office', priority: ctx.high ? 'High' : 'Medium', typeLabel: 'Transaction dispute', caseType: 'Account Support',
        reason: ctx.unauthorized ? 'Fraud Concern' : 'Transaction Dispute', recordType: 'FINS_Retail_Banking_Starter_Transaction_Dispute', recordTypeLabel: 'Transaction Dispute' },
        urgencyWhy: [], steps: [
          step(`Block ${cardLabel(card)} and order a replacement`, 'High'),
          step(charge ? `Open a Reg E dispute for ${charge}` : `Confirm the charge with ${first} and open a Reg E dispute`, 'High'),
          step(`Post provisional credit${match ? ` of ${money2(match.txn.amount)}` : ''} if the investigation is still open`, 'Normal', 10),
          step(`Call ${first} with the dispute number and the replacement card timeline`, 'High', 1),
        ] };
    }
    case 'Lost or stolen card':
      return { route: { queue: 'FINS_Back_Office', priority: 'High', typeLabel: 'Lost or stolen card', caseType: 'Product Support', reason: 'Lost Card',
        recordType: 'FINS_Retail_Banking_Starter_Lost_Stolen_Card', recordTypeLabel: 'Lost Stolen Card' },
        urgencyWhy: ['The card may be in someone else\'s hands'], steps: [
          step(`Block ${cardLabel(card)} now`, 'High'),
          step(`Review the last 7 days of card purchases with ${first} for any they didn't make`, 'High'),
          step(`Order a replacement card to ${address || 'the mailing address on file'}`, 'High'),
          step('Move recurring payments and digital wallets to the new card', 'Normal', 7),
          step(`Confirm ${first} received and activated the new card`, 'Normal', 7),
        ] };
    case 'Fee question': {
      const fees = byNewest(ev.fees ?? []);
      const where = checking ? shortAccountName(checking.name) : 'the checking account';
      return { route: { queue: 'SDO_Service_Billing', priority: 'Medium', typeLabel: 'Fee review', caseType: 'Account Support', reason: 'General Inquiry',
        recordType: 'Retail_Banking_Fee_Waiver', recordTypeLabel: 'Fee Waiver' },
        urgencyWhy: [], steps: [
          step(fees.length ? `Review the ${money2(fees[0].amount)} ${fees[0].merchant.toLowerCase()} from ${dayLabel(fees[0].date)} on ${where}`
            : `Find the fee ${first} mentions; none has posted in the last 90 days`),
          step(checking?.overdraftProtection
            ? `Check why the transfer from ${checking.linkedAccount ? shortAccountName(checking.linkedAccount) : 'the linked account'} didn't cover the overdraft`
            : `Explain overdraft protection isn't set up on ${where} and offer to link ${savings ? shortAccountName(savings.name) : 'a savings account'}`),
          step(fees.length <= 1 ? `Refund the fee as a first-time courtesy${fees[0] ? ` (${money2(fees[0].amount)})` : ''}`
            : `Decide on a courtesy refund of ${money2(sum(fees))} for ${fees.length} fees in 90 days`),
          step(`Reply to ${first} with the outcome`, 'Normal', 1),
        ] };
    }
    case 'Deposit hold': {
      const pending = byNewest(ev.deposits ?? []).find(txn => txn.status === 'Pending');
      return { route: { queue: 'FINS_Tier_1_Queue', priority: 'Medium', typeLabel: 'Deposit hold', caseType: 'Account Support', reason: 'General Inquiry' },
        urgencyWhy: [], steps: [
          step(pending ? `Confirm the hold on the ${money2(pending.amount)} ${pending.merchant} deposit from ${dayLabel(pending.date)}`
            : `Find the deposit ${first} mentions; none is pending in Data 360`),
          step(pending ? `Tell ${first} the funds are expected ${weekdayLabel(availableOn(pending))}` : `Tell ${first} when the funds will be available`),
          ...(pending && pending.amount > LARGE_DEPOSIT ? [step(`Check whether a large-deposit hold applies to the amount over ${money2(LARGE_DEPOSIT)}`)] : []),
          { ...step(`Confirm the deposit posted and let ${first} know`, 'Normal', 1), ...(pending ? { due: availableOn(pending) } : {}) },
        ] };
    }
    case 'Check order':
      return { route: { queue: 'SDO_Service_General', priority: 'Low', typeLabel: 'Check order', caseType: 'Product Support', reason: 'Check Reorder' },
        urgencyWhy: [], steps: [
          step(`Order a box of checks for ${checking ? shortAccountName(checking.name) : 'the checking account'}, continuing the check numbers`),
          step(address ? `Confirm the checks mail to ${address}` : `Get a mailing address from ${first}; none is on file`),
          step(`Tell ${first} the checks arrive in 7–10 business days`),
          step(`Confirm the checks arrived`, 'Normal', 10),
        ] };
    case 'Contact update': {
      const phone = ev.contact?.phones[0];
      const email = ev.contact?.emails[0];
      return { route: { queue: 'FINS_Tier_1_Queue', priority: 'Medium', typeLabel: 'Contact update', caseType: 'Account Support', reason: 'General Inquiry' },
        urgencyWhy: ['Verify identity before changing contact details'], steps: [
          step(`Verify ${first}'s identity before any change${phone ? `: call ${phone}, the number on file` : ''}`, 'High'),
          step('Update the phone number on the profile and the alert settings'),
          step(`Send a change confirmation to ${email || 'the email on file'}`),
        ] };
    }
    case 'Account question':
      return { route: { queue: 'SDO_Service_General', priority: 'Medium', typeLabel: 'General', caseType: 'General', reason: 'General Inquiry' },
        urgencyWhy: [], steps: [
          step(`Answer ${first}'s question: ${(ctx.summary || firstLine(ctx.body)).replace(/\.$/, '')}`),
          step(`Reply to ${first}`, 'Normal', 1),
        ] };
  }
}

// A sentence ends at . ! or ? followed by a space or the line's end, so "$491.71" stays whole.
const disputeSentence = (body: string) =>
  body.match(/(?:[^.!?\n]|[.!?](?=\S))*(?:recogni[sz]e|authori[sz]e|dispute|fraud)(?:[^.!?\n]|[.!?](?=\S))*[.!?]?/i)?.[0].trim() || firstLine(body);

export function deriveTriage(input: { intent: Intent; summary: string; body: string; arrivedAt: string;
  txns?: Txn[]; evidence?: Evidence; tasks: HistoryTask[]; cases: HistoryCase[]; email: { id: string; date: string }; from?: string;
  plan?: SourceName[]; clientName?: string; holdings?: { id: string; name: string }[] }): Triage {
  const { intent, tasks, cases } = input;
  const ev: Evidence = input.evidence ?? { cardActivity: input.txns };
  const plan = input.plan ?? INTENT_SOURCES[intent];
  const dispute = intent === 'Card dispute';
  const cardRisk = dispute || intent === 'Lost or stolen card';
  const fraudTask = cardRisk ? newest(tasks.filter(task => /fraud|reissue.*card|card.*reissue/i.test(task.subject)), task => task.date) : undefined;
  const openDispute = dispute ? newest(cases.filter(c => !c.closed && /dispute|fraud|unauthori/i.test(c.subject)), c => c.createdAt) : undefined;
  const match = dispute && ev.cardActivity ? matchCharge(ev.cardActivity, input.arrivedAt, input.body) : null;
  const high = (dispute && (!!fraudTask || !!openDispute)) || intent === 'Lost or stolen card';
  const first = input.clientName?.trim().split(/\s+/)[0] || 'the client';
  const plannedRoute = routeFor(intent, { first, ev, match, high, unauthorized: UNAUTHORIZED.test(normalize(input.body)), summary: input.summary, body: input.body, arrivedAt: input.arrivedAt });
  const route: Triage['route'] = { ...plannedRoute.route, queueLabel: QUEUE_LABELS[plannedRoute.route.queue], linkCase: openDispute };

  const cards = plan.map(source => cardFor(intent, source, ev, match, input.arrivedAt, input.holdings ?? [])).filter((card): card is ContextCard => !!card);
  const related = cases.filter(c => !c.closed && TOPIC[intent].test(c.subject));
  const relatedTasks = tasks.filter(task => TOPIC[intent].test(task.subject)).slice(0, 2);
  cards.push({ id: 'history', kind: 'crm', title: 'Salesforce history', source: 'Salesforce · cases and tasks', highlight: !!openDispute || !!fraudTask,
    headline: related.length ? `${plural(related.length, 'open case')} on this topic` : 'No open case on this topic',
    lines: [...related.slice(0, 2).map(c => `Case ${c.number} · ${c.subject} · open in ${c.owner} since ${dayLabel(c.createdAt)}`),
      ...(fraudTask ? [`${fraudTask.subject} · ${shortDate(fraudTask.date)}`] : relatedTasks.map(task => `${task.subject} · ${shortDate(task.date)}`))] });

  const reasons: Reason[] = [{ label: intent, detail: dispute ? disputeSentence(input.body) : input.summary || firstLine(input.body),
    source: input.from ?? 'Email from client', date: input.arrivedAt, recordId: input.email.id }];
  if (fraudTask) reasons.push({ label: 'Prior fraud alert', detail: fraudTask.subject, source: 'Salesforce Task', date: fraudTask.date, recordId: fraudTask.id });
  if (match) reasons.push({ label: 'Matching charge', detail: `${money2(match.txn.amount)} · ${match.txn.merchant}`, source: 'Data 360 · card transactions', date: match.txn.date });
  if (openDispute) reasons.push({ label: `Links the ${monthName(openDispute.createdAt)} case`,
    detail: `Case ${openDispute.number} · open in ${openDispute.owner} since ${shortDate(openDispute.createdAt)}`,
    source: 'Salesforce Case', date: openDispute.createdAt, recordId: openDispute.id });
  // Outside a dispute, the deciding fact is the highlighted card for the intent's first source.
  const key = !dispute && cards.find(card => card.id === INTENT_SOURCES[intent][0]);
  if (key) reasons.push({ label: key.title, detail: key.headline, source: key.source, date: input.arrivedAt });

  const urgencyWhy = dispute && high ? ['Possible fraud', ...(fraudTask ? ['A past fraud alert on this card'] : [])] : plannedRoute.urgencyWhy;
  return { intent, summary: input.summary, urgency: high ? 'High' : 'Medium', urgencyWhy, route, steps: plannedRoute.steps, reasons, cards, match };
}

/** Applies the banker's queue and priority choices; the case type, reason and record type stay with the intent. */
export function withOverrides(t: Triage, queue: QueueName, priority: RoutePriority): Triage {
  return { ...t, route: { ...t.route, queue, queueLabel: QUEUE_LABELS[queue], priority } };
}

export function buildRouteInput(t: Triage, item: Pick<InboxItem, 'id' | 'clientId' | 'clientName' | 'subject'>,
  ownerId: string, today: string, requestId: string, steps: PlanStep[] = t.steps): RouteInput {
  const firstName = item.clientName.trim().split(/\s+/)[0] ?? 'the client';
  const lines = t.reasons.map(r => `${r.label}: ${r.detail} (${r.source}, ${shortDate(r.date)})`);
  const plan = steps.map((s, index) => `${index + 1}. ${s.subject}`);
  return {
    action: 'route', requestId, subject: `${t.intent} · ${item.subject}`,
    description: [t.summary, ...lines, ...(plan.length ? ['', 'Plan:', ...plan] : [])].filter((line, index) => line || index > 0).join('\n'),
    accountId: item.clientId, sourceId: item.id, queue: t.route.queue, priority: t.route.priority,
    recordType: t.route.recordType, reason: t.route.reason, caseType: t.route.caseType, parentId: t.route.linkCase?.id,
    ownerId, followUpSubject: `Follow up with ${firstName} on the ${t.intent.toLowerCase()}`, dueDate: nextDay(today),
    // A pinned date already behind the routing day falls back to today.
    steps: steps.map(s => ({ subject: s.subject, priority: s.priority, dueDate: s.due ? (s.due > today ? s.due : today) : addBusinessDays(today, s.inDays) })),
  };
}
