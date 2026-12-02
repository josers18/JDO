/** Pure logic for the UC-16 Triage & Route panel. No React, no I/O. */

export const INTENTS = ['Card dispute', 'Lost or stolen card', 'Fee question', 'Account question'] as const;
export type Intent = typeof INTENTS[number];

export type Txn = { date: string; amount: number; merchant: string; category: string; accountId: string; type?: string };
export type HistoryTask = { id: string; subject: string; date: string; status: string };
export type HistoryCase = { id: string; number: string; subject: string; status: string; priority: string;
  origin: string; createdAt: string; closed: boolean; owner: string };
export type Reason = { label: string; detail: string; source: string; date: string; recordId?: string };
export type ChargeMatch = { txn: Txn; largestThisWeek: boolean; others: { count: number; min: number; max: number } };
export type QueueName = 'FINS_Back_Office' | 'SDO_Service_General';
export type RoutePriority = 'High' | 'Medium';
export type Triage = {
  intent: Intent; summary: string; urgency: 'High' | 'Medium'; urgencyWhy: string[];
  route: { queue: QueueName; queueLabel: string; priority: RoutePriority;
    recordType?: 'FINS_Retail_Banking_Starter_Transaction_Dispute'; typeLabel: string; reason?: 'Fraud Concern';
    linkCase?: HistoryCase };
  reasons: Reason[]; match: ChargeMatch | null;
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
  queue: QueueName; priority: RoutePriority; recordType?: string; reason?: string; parentId?: string;
  ownerId: string; followUpSubject: string; dueDate: string;
};

export const QUEUE_LABELS: Record<QueueName, string> = { FINS_Back_Office: 'Back Office', SDO_Service_General: 'General' };

const normalize = (text: string) => text.replace(/[’‘]/g, "'").toLowerCase();

export function classifyIntent(text: string): Intent {
  const t = normalize(text);
  if (/(don't|do not|didn't) (recognize|make|authorize)|unauthori[sz]ed|dispute|fraud/.test(t) && /(charge|transaction|payment|purchase|card)/.test(t)) return 'Card dispute';
  if (/(lost|stolen|missing).{0,20}card/.test(t)) return 'Lost or stolen card';
  if (/\bfee\b|overdraft/.test(t)) return 'Fee question';
  return 'Account question';
}

export function parseTriageReply(text: string): { intent: Intent; summary: string } | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned); } catch { return null; }
  if (typeof parsed !== 'object' || parsed === null || !('intent' in parsed)) return null;
  const intent = INTENTS.find(value => value === parsed.intent);
  if (!intent) return null;
  const summary = 'summary' in parsed && typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  return { intent, summary: summary.length <= 240 ? summary : '' };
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
const shortDate = (value: string) => {
  const at = toMs(value);
  return Number.isNaN(at) ? '—' : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(at);
};
const monthName = (value: string) => {
  const at = toMs(value);
  return Number.isNaN(at) ? 'earlier' : new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(at);
};
const newest = <T>(rows: T[], when: (row: T) => string) => rows.reduce<T | undefined>((best, row) => !best || toMs(when(row)) > toMs(when(best)) ? row : best, undefined);

// A sentence ends at . ! or ? followed by a space or the line's end, so "$491.71" stays whole.
const disputeSentence = (body: string) =>
  body.match(/(?:[^.!?\n]|[.!?](?=\S))*(?:recogni[sz]e|authori[sz]e|dispute|fraud)(?:[^.!?\n]|[.!?](?=\S))*[.!?]?/i)?.[0].trim() || firstLine(body);

export function deriveTriage(input: { intent: Intent; summary: string; body: string; arrivedAt: string;
  txns: Txn[]; tasks: HistoryTask[]; cases: HistoryCase[]; email: { id: string; date: string }; from?: string }): Triage {
  const { intent, txns, tasks, cases } = input;
  const dispute = intent === 'Card dispute';
  const fraudTask = newest(tasks.filter(task => /fraud|reissue.*card|card.*reissue/i.test(task.subject)), task => task.date);
  const openDispute = newest(cases.filter(c => !c.closed && /dispute|fraud|unauthori/i.test(c.subject)), c => c.createdAt);
  const high = dispute && (!!fraudTask || !!openDispute);
  const match = dispute ? matchCharge(txns, input.arrivedAt, input.body) : null;
  const priority: RoutePriority = high ? 'High' : 'Medium';
  const route: Triage['route'] = dispute
    ? { queue: 'FINS_Back_Office', queueLabel: 'Back Office', priority, typeLabel: 'Card dispute', reason: 'Fraud Concern',
        recordType: 'FINS_Retail_Banking_Starter_Transaction_Dispute', linkCase: openDispute }
    : { queue: 'SDO_Service_General', queueLabel: 'General', priority: 'Medium', typeLabel: 'General' };
  const reasons: Reason[] = [{ label: intent, detail: dispute ? disputeSentence(input.body) : input.summary || firstLine(input.body),
    source: input.from ?? 'Email from client', date: input.arrivedAt, recordId: input.email.id }];
  if (dispute && fraudTask) reasons.push({ label: 'Prior fraud alert', detail: fraudTask.subject, source: 'Salesforce Task', date: fraudTask.date, recordId: fraudTask.id });
  if (match) reasons.push({ label: 'Matching charge', detail: `${money2(match.txn.amount)} · ${match.txn.merchant}`,
    source: 'Data 360 · card transactions', date: match.txn.date });
  if (dispute && openDispute) reasons.push({ label: `Links the ${monthName(openDispute.createdAt)} case`,
    detail: `Case ${openDispute.number} · open in ${openDispute.owner} since ${shortDate(openDispute.createdAt)}`,
    source: 'Salesforce Case', date: openDispute.createdAt, recordId: openDispute.id });
  return { intent, summary: input.summary, urgency: high ? 'High' : 'Medium',
    urgencyWhy: high ? ['Possible fraud', ...(fraudTask ? ['A past fraud alert on this card'] : [])] : [], route, reasons, match };
}

/** Applies the banker's queue and priority choices; a General queue drops the dispute-only fields. */
export function withOverrides(t: Triage, queue: QueueName, priority: RoutePriority): Triage {
  const general = queue === 'SDO_Service_General';
  return { ...t, route: { ...t.route, queue, queueLabel: QUEUE_LABELS[queue], priority,
    recordType: general ? undefined : t.route.recordType, reason: general ? undefined : t.route.reason } };
}

export function nextDay(today: string): string {
  const parsed = new Date(`${today}T12:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

export function buildRouteInput(t: Triage, item: Pick<InboxItem, 'id' | 'clientId' | 'clientName' | 'subject'>,
  ownerId: string, today: string, requestId: string): RouteInput {
  const firstName = item.clientName.trim().split(/\s+/)[0] ?? 'the client';
  const lines = t.reasons.map(r => `${r.label}: ${r.detail} (${r.source}, ${shortDate(r.date)})`);
  return {
    action: 'route', requestId, subject: `${t.intent} · ${item.subject}`,
    description: [t.summary, ...lines].filter(Boolean).join('\n'),
    accountId: item.clientId, sourceId: item.id, queue: t.route.queue, priority: t.route.priority,
    recordType: t.route.recordType, reason: t.route.reason, parentId: t.route.linkCase?.id,
    ownerId, followUpSubject: `Follow up with ${firstName} on the ${t.intent.toLowerCase()}`, dueDate: nextDay(today),
  };
}

/** "Cumulus Everyday Checking - 6927" becomes "Checking 6927". */
export function shortAccountName(name: string): string {
  const m = name.match(/(Checking|Savings)\D*(\d{4})\s*$/i);
  return m ? `${m[1]} ${m[2]}` : name;
}
