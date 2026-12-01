/**
 * Pure logic for the UC-15 live conversation assistant. No React or SDK imports.
 * Dates are UTC posting days, matching the ledger on the customer page.
 */
export const LIVE_CALL = {
  accountId: '001am00002AYQkoAAH', caseNumber: '00009189',
  // The recording's call, both sides, in order. Sarah's reply is her own words, built from the suggested answer.
  lines: [
    { key: 'a1', role: 'agent', text: 'Thanks for calling, this is Sarah. How can I help?' },
    { key: 'q1', role: 'caller', text: "Hi, my mortgage payment came out higher this month, and I didn't get any notice. Why did it change?" },
    { key: 'a2', role: 'agent', text: 'Let me pull that up for you.' },
    { key: 'q2', role: 'caller', text: "Well, money is tight right now. I already got hit with an overdraft fee. Is this going to happen again?" },
    { key: 'a3', role: 'agent', text: "I can see it, Joshua. Your payment went up $16.49 on November 21. The reason isn't in what I can see, so I'm asking our servicing team to review it. I'm adding it to your overdraft case, and I'll call you Monday with what we find." },
    { key: 'q3', role: 'caller', text: 'Okay. Thanks, Sarah.' },
  ],
} as const;
export type LineKey = typeof LIVE_CALL.lines[number]['key'];
/** Who is on the line: from the call's From number on a real call, the recording's client otherwise. */
export type Caller = { accountId: string; name: string; caseId: string | null; caseNumber: string | null };
export const SCRIPTED_CALLER: Caller = { accountId: LIVE_CALL.accountId, name: 'Joshua U James', caseId: null, caseNumber: LIVE_CALL.caseNumber };
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';
export const STREAM = { leadMs: 600, wordMs: 85, thinkMs: 900 };

export type Txn = { dt: string; day: string; fa: string; typ: 'Debit' | 'Credit'; descr: string; category: string; amount: number };
export type Transfer = { day: string; amount: number; fromFa: string | null; toFa: string | null; legs: 1 | 2 };
export type Change = { latest: Transfer; previousAmount: number; previousDays: string[]; delta: number };
export type Cushion = { checks: { day: string; amount: number }[]; total: number; share: number; descr: string };
export type Fact = { id: 'change' | 'pattern' | 'transfer' | 'cushion' | 'case' | 'profile'; title: string; value: string; source: string; date: string };
export type CaseInfo = { number: string; subject: string; priority: string; status: string; created: string };
export type Profile = { month: string; stress: string; lifeStage: string };

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const fmt = (n: number) => usd.format(n);
const shortFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const monthShortFormat = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const weekdayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const noon = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00Z');
const safe = (iso: string, format: Intl.DateTimeFormat) => {
  const dt = noon(iso);
  return Number.isNaN(dt.getTime()) ? '—' : format.format(dt);
};

export const utcDay = (dt: unknown) => String(dt).slice(0, 10);
export const shortDay = (iso: string) => safe(iso, shortFormat);
export const longDay = (iso: string) => safe(iso, longFormat);
export const monthName = (iso: string) => safe(iso, monthFormat);
export const monthShort = (iso: string) => safe(iso, monthShortFormat);
export const weekdayDay = (iso: string) => safe(iso, weekdayFormat);
export const cents = (n: number) => Math.round(n * 100);

function toMs(dt: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(dt);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
}

export function toTxn(row: Record<string, unknown>): Txn | null {
  const { dt, fa, typ, descr, cat, amt } = row;
  if (typeof dt !== 'string' || !dt || typeof fa !== 'string' || !fa || typeof descr !== 'string' || !descr) return null;
  if (typ !== 'Debit' && typ !== 'Credit') return null;
  if (typeof cat !== 'string' || !cat) return null;
  const amount = typeof amt === 'number' ? amt : typeof amt === 'string' && amt.trim() ? Number(amt) : NaN;
  if (!Number.isFinite(amount)) return null;
  return { dt, day: utcDay(dt), fa, typ, descr, category: cat, amount };
}

export function pairTransfers(txns: Txn[]): Transfer[] {
  const loans = txns.filter(t => t.descr === 'Loan Payment').sort((a, b) => toMs(a.dt) - toMs(b.dt));
  const credits = loans.filter(t => t.typ === 'Credit');
  const used = new Set<Txn>();
  const out: Transfer[] = [];
  for (const debit of loans.filter(t => t.typ === 'Debit')) {
    const match = credits.find(c => !used.has(c) && cents(c.amount) === cents(debit.amount) && c.fa !== debit.fa
      && Math.abs(toMs(c.dt) - toMs(debit.dt)) <= 24 * 3600 * 1000);
    if (match) used.add(match);
    out.push({ day: debit.day, amount: debit.amount, fromFa: debit.fa, toFa: match ? match.fa : null, legs: match ? 2 : 1 });
  }
  for (const credit of credits) if (!used.has(credit)) out.push({ day: credit.day, amount: credit.amount, fromFa: null, toFa: credit.fa, legs: 1 });
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

export function deriveChange(transfers: Transfer[]): Change | null {
  const latest = transfers[transfers.length - 1];
  const before = transfers[transfers.length - 2];
  if (!latest || !before) return null;
  if (cents(before.amount) === cents(latest.amount)) return null;
  const previousDays: string[] = [];
  for (let i = transfers.length - 2; i >= 0 && cents(transfers[i].amount) === cents(before.amount); i--) previousDays.unshift(transfers[i].day);
  return { latest, previousAmount: before.amount, previousDays, delta: (cents(latest.amount) - cents(before.amount)) / 100 };
}

export function deriveCushion(txns: Txn[], payment: number): Cushion | null {
  const pay = txns
    .filter(t => t.typ === 'Credit' && (t.category === 'Paycheck' || t.descr.startsWith('GUSTO PAYROLL')))
    .sort((a, b) => toMs(a.dt) - toMs(b.dt))
    .slice(-2);
  if (pay.length < 2 || payment <= 0) return null;
  const total = (cents(pay[0].amount) + cents(pay[1].amount)) / 100;
  return { checks: pay.map(t => ({ day: t.day, amount: t.amount })), total, share: total / payment, descr: pay[1].descr };
}

const nameList = (items: string[]) => items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
const countWord = (n: number) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? String(n);

export function acctLabel(name: string | undefined) {
  if (!name) return 'account';
  const kind = /checking/i.test(name) ? 'checking' : /mortgage/i.test(name) ? 'mortgage' : 'account';
  const tail = /-\s*(\d+)\s*$/.exec(name);
  return tail ? `${kind} ${tail[1]}` : kind;
}

export function buildFacts({ change, transfers, cushion, caseRow, profile, names }: {
  change: Change | null; transfers: Transfer[]; cushion: Cushion | null; caseRow: CaseInfo | null; profile: Profile | null; names: Record<string, string>;
}): Fact[] {
  const facts: Fact[] = [];
  const dcSource = 'Data 360 transactions';
  if (change) {
    const { latest } = change;
    const from = acctLabel(latest.fromFa ? names[latest.fromFa] : undefined);
    const to = acctLabel(latest.toFa ? names[latest.toFa] : undefined);
    const last = change.previousDays[change.previousDays.length - 1] ?? latest.day;
    facts.push({ id: 'change', title: `Loan Payment · ${shortDay(latest.day)}`, value: `${fmt(latest.amount)} from ${from}`,
      source: 'Data 360 · Financial account transactions', date: longDay(latest.day) });
    facts.push({ id: 'pattern', title: `Loan Payment · ${change.previousDays.map(shortDay).join(', ')}`,
      value: `${fmt(change.previousAmount)} each, ${countWord(change.previousDays.length)} months running`, source: dcSource, date: longDay(last) });
    if (latest.legs === 2) facts.push({ id: 'transfer', title: 'One transfer per month, not a duplicate',
      value: `Each debit on ${from} has a matching credit on ${to}`, source: dcSource, date: longDay(latest.day) });
    if (cushion) facts.push({ id: 'cushion', title: `Recent paychecks · ${cushion.descr}`,
      value: `${cushion.checks.map(c => `${fmt(c.amount)} (${shortDay(c.day)})`).join(' and ')}, together ${fmt(cushion.total)}, about ${Math.round(cushion.share * 100)}% of the new payment`,
      source: dcSource, date: longDay(cushion.checks[cushion.checks.length - 1].day) });
  } else if (transfers.length === 0 && cushion) {
    facts.push({ id: 'cushion', title: `Recent paychecks · ${cushion.descr}`, value: `Together ${fmt(cushion.total)}`, source: dcSource,
      date: longDay(cushion.checks[cushion.checks.length - 1].day) });
  }
  if (caseRow) facts.push({ id: 'case', title: `Case ${caseRow.number} · ${caseRow.subject}`,
    value: `${caseRow.priority} · ${caseRow.status} · open since ${shortDay(caseRow.created)}`, source: 'Salesforce Case', date: longDay(caseRow.created) });
  if (profile) facts.push({ id: 'profile', title: 'Demographic profile', value: `Financial stress ${profile.stress} · ${profile.lifeStage}`,
    source: 'Data 360', date: longDay(profile.month) });
  return facts;
}

export function composeReply(change: Change, name = 'Joshua'): string {
  const months = nameList(change.previousDays.map(monthName));
  const move = change.delta >= 0 ? 'up' : 'down';
  return `I can see it, ${name}. Your mortgage payment posted at ${fmt(change.latest.amount)} on ${monthName(change.latest.day)} ${Number(change.latest.day.slice(8, 10))}. `
    + `It was ${fmt(change.previousAmount)} in ${months}, so it went ${move} ${fmt(Math.abs(change.delta))}. `
    + "The reason isn't in what I can see, so I'm asking our servicing team to review it. "
    + "I'm also adding this to your open overdraft case so both get looked at together, and I'll call you Monday with what we find.";
}

export const CAUSE_WORDS = /\b(escrow|tax(es)?|insurance|interest rate)\b/i;
const BANNED = /\b(escrow|tax(es)?|insurance|interest rate|refund|waive[sd]?|guarantee[sd]?|duplicate)\b/i;

export function acceptReply(text: string, change: Change): boolean {
  const trimmed = text.trim();
  return trimmed.length >= 1 && trimmed.length <= 700 && trimmed.includes(fmt(change.latest.amount))
    && /review/i.test(trimmed) && /overdraft|case/i.test(trimmed) && !BANNED.test(trimmed);
}

export function nextMonday(isoDate: string): string {
  const dt = noon(isoDate);
  dt.setUTCDate(dt.getUTCDate() + ((8 - dt.getUTCDay()) % 7 || 7));
  return dt.toISOString().slice(0, 10);
}

/**
 * Words of a streaming line on screen. A recording passes the line's audio length, so the words keep pace with the voice.
 * With audio, each word shows once it has been said, the way live transcription lags the voice. Without per-word times,
 * the clip's speech time is shared by word length, and a comma or sentence end adds the pause the speaker takes there.
 */
export function lineTiming(text: string, audioMs?: number, wordAt?: number[]): { leadMs: number; wordMs: number; at?: number[] } {
  const words = text.split(/\s+/).filter(Boolean);
  // A recording can pass when each word is actually said (from the clip's transcription); that wins.
  if (wordAt && wordAt.length === words.length) return { leadMs: wordAt[0] ?? 0, wordMs: 0, at: wordAt };
  if (!audioMs || audioMs <= 0) return { leadMs: STREAM.leadMs, wordMs: STREAM.wordMs };
  const leadMs = 100;
  const tailMs = Math.min(700, audioMs * 0.25);
  const speak = words.map(w => 2 + w.replace(/[^\p{L}\p{N}]/gu, '').length);
  const pause = words.map((w): number => (/[.?!]$/.test(w) ? 9 : /[,;:]$/.test(w) ? 5 : 0));
  const units = speak.reduce((a, b) => a + b, 0) + pause.slice(0, -1).reduce((a, b) => a + b, 0);
  const unitMs = Math.max(1, audioMs - leadMs - tailMs) / Math.max(1, units);
  let t = leadMs;
  const at = words.map((_, i) => { t += speak[i] * unitMs; const shown = t; t += pause[i] * unitMs; return Math.round(shown); });
  return { leadMs, wordMs: unitMs, at };
}

export function wordsShown(text: string, elapsedMs: number, timing: { leadMs: number; wordMs: number; at?: number[] } = { leadMs: STREAM.leadMs, wordMs: STREAM.wordMs }): number {
  if (timing.at) return timing.at.filter(ms => ms <= elapsedMs).length;
  if (elapsedMs < timing.leadMs) return 0;
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(words, Math.floor((elapsedMs - timing.leadMs) / timing.wordMs) + 1);
}

export function buildWrapUp({ change, cushion, caseId, caseNumber, accountId, ownerId, today, names, name = 'Joshua' }: {
  change: Change; cushion: Cushion | null; caseId: string; caseNumber: string; accountId: string; ownerId: string; today: string; names: Record<string, string>; name?: string;
}) {
  const days = nameList(change.previousDays.map(shortDay));
  const paychecks = cushion ? ` Last paychecks: ${cushion.checks.map(c => `${fmt(c.amount)} (${shortDay(c.day)})`).join(' and ')}.` : '';
  const sign = change.delta >= 0 ? '+' : '-';
  const { fromFa, toFa, legs } = change.latest;
  const transfer = legs === 2 ? `Each payment is one transfer (debit on ${acctLabel(fromFa ? names[fromFa] : undefined)}, credit on ${acctLabel(toFa ? names[toFa] : undefined)}), not a duplicate. ` : '';
  const description = `Live call on ${longDay(today)}. Client reported a higher mortgage payment with no notice. `
    + `Data 360 transactions: Loan Payment ${fmt(change.previousAmount)} on ${days}; ${fmt(change.latest.amount)} on ${shortDay(change.latest.day)} (${sign}${fmt(Math.abs(change.delta))}). `
    + transfer
    + 'The cause is not in the data and needs a servicing review. Client is worried about another overdraft; review together with this case.' + paychecks;
  return {
    comment: { recordId: caseId, description },
    task: {
      subject: 'Follow-up call: mortgage payment change',
      description: `Call ${name} with the servicing review result for the ${shortDay(change.latest.day)} payment change (${fmt(change.previousAmount)} to ${fmt(change.latest.amount)}). Linked to Case ${caseNumber}.`,
      whatId: accountId, ownerId, dueDate: nextMonday(today), type: 'Call' as const, status: 'Not Started' as const,
    },
  };
}
