import { describe, expect, it } from 'vitest';
import {
  acceptReply, buildFacts, buildWrapUp, CAUSE_WORDS, composeReply, deriveChange, deriveCushion, lineTiming, nextMonday, pairTransfers, STREAM, toTxn, wordsShown,
  type CaseInfo, type Profile, type Txn,
} from './retailLiveAssistLogic';

const CHK = 'a7kam00000VTa3qAAD';
const MTG = 'a7kam00000VTa3rAAD';
const loan = (dt: string, fa: string, typ: string, amt: number) => ({ dt, fa, typ, descr: 'Loan Payment', cat: 'Loan Payment', amt });
const pay = (dt: string, amt: string) => ({ dt, fa: CHK, typ: 'Credit', descr: 'GUSTO PAYROLL DIRECT DEP', cat: 'Paycheck', amt });
const rows = [
  loan('2026-08-21 08:29:00.000 UTC', MTG, 'Credit', 3185.93), loan('2026-08-21 10:11:00.000 UTC', CHK, 'Debit', 3185.93),
  loan('2026-09-21 12:52:00.000 UTC', CHK, 'Debit', 3185.93), loan('2026-09-21 17:44:00.000 UTC', MTG, 'Credit', 3185.93),
  loan('2026-10-21 19:55:00.000 UTC', CHK, 'Debit', 3185.93), loan('2026-10-21 10:37:00.000 UTC', MTG, 'Credit', 3185.93),
  loan('2026-11-21 06:27:08.000 UTC', CHK, 'Debit', 3202.42), loan('2026-11-21 06:27:20.000 UTC', MTG, 'Credit', 3202.42),
  pay('2026-08-01 09:00:00.000 UTC', '592.50'), pay('2026-08-15 09:00:00.000 UTC', '611.37'),
  pay('2026-09-01 09:00:00.000 UTC', '589.75'), pay('2026-09-15 09:00:00.000 UTC', '608.16'),
  pay('2026-10-01 09:00:00.000 UTC', '601.27'), pay('2026-10-15 09:00:00.000 UTC', '600.99'),
  pay('2026-11-01 09:00:00.000 UTC', '601.22'), pay('2026-11-15 09:00:00.000 UTC', '588.15'),
];
const txns = rows.map(toTxn).filter((t): t is Txn => t !== null);
const change = deriveChange(pairTransfers(txns));
if (!change) throw new Error('fixture must produce a change');

describe('toTxn', () => {
  it('parses numbers and strings and rejects missing fields', () => {
    expect(txns).toHaveLength(16);
    expect(toTxn({ ...rows[0], amt: 12 })?.amount).toBe(12);
    expect(toTxn({ ...rows[0], dt: undefined })).toBeNull();
    expect(toTxn({ ...rows[0], amt: 'abc' })).toBeNull();
    expect(toTxn({ ...rows[0], typ: 'Other' })).toBeNull();
  });
});

describe('pairTransfers', () => {
  it('pairs the 8 loan legs into 4 transfers, including credit-first August', () => {
    const transfers = pairTransfers(txns);
    expect(transfers).toHaveLength(4);
    for (const t of transfers) expect([t.legs, t.fromFa, t.toFa]).toEqual([2, CHK, MTG]);
    expect(transfers[0].day).toBe('2026-08-21');
  });
  it('keeps unmatched debits and far credits separate', () => {
    const t = (r: ReturnType<typeof loan>) => toTxn(r) as Txn;
    const two = pairTransfers([t(loan('2026-01-01 00:00:00', CHK, 'Debit', 5)), t(loan('2026-01-02 12:00:00', CHK, 'Debit', 5))]);
    expect(two.map(x => x.legs)).toEqual([1, 1]);
    const far = pairTransfers([t(loan('2026-01-01 00:00:00', CHK, 'Debit', 5)), t(loan('2026-01-02 06:00:00', MTG, 'Credit', 5))]);
    expect(far).toHaveLength(2);
  });
});

describe('deriveChange and cushion', () => {
  it('finds the Nov 21 change', () => {
    expect(change.latest.amount).toBe(3202.42);
    expect(change.latest.day).toBe('2026-11-21');
    expect(change.previousAmount).toBe(3185.93);
    expect(change.previousDays).toEqual(['2026-08-21', '2026-09-21', '2026-10-21']);
    expect(change.delta).toBeCloseTo(16.49, 2);
  });
  it('returns null when unchanged or empty', () => {
    expect(deriveChange([])).toBeNull();
    const same = pairTransfers(txns.filter(t => !t.day.startsWith('2026-11')));
    expect(deriveChange(same)).toBeNull();
  });
  it('derives the paycheck cushion', () => {
    const c = deriveCushion(txns, 3202.42);
    expect(c?.checks).toEqual([{ day: '2026-11-01', amount: 601.22 }, { day: '2026-11-15', amount: 588.15 }]);
    expect(c?.total).toBe(1189.37);
    expect(c?.share).toBeCloseTo(0.371, 2);
  });
});

describe('time helpers', () => {
  it('nextMonday is strictly later', () => {
    expect(nextMonday('2026-11-25')).toBe('2026-11-30');
    expect(nextMonday('2026-11-30')).toBe('2026-12-07');
    expect(nextMonday('2026-11-29')).toBe('2026-11-30');
  });
  it('wordsShown is monotonic', () => {
    const text = 'one two three four five';
    expect(wordsShown(text, STREAM.leadMs - 1)).toBe(0);
    expect(wordsShown(text, 100000)).toBe(5);
    let last = 0;
    for (let ms = 0; ms < 2000; ms += 50) { const n = wordsShown(text, ms); expect(n).toBeGreaterThanOrEqual(last); last = n; }
  });
  it('a word shows only once the voice has said it', () => {
    const text = 'Let me pull that up for you.';
    const timing = lineTiming(text, 2136, [150, 250, 460, 650, 820, 900, 1240]);
    expect(wordsShown(text, 149, timing)).toBe(0);
    expect(wordsShown(text, 459, timing)).toBe(2);
    expect(wordsShown(text, 1240, timing)).toBe(7);
  });
  it('without word times, the first word waits until it could have been said and the last lands before the clip ends', () => {
    const text = 'Thanks for calling, this is Sarah. How can I help?';
    const timing = lineTiming(text, 3200);
    expect(wordsShown(text, 200, timing)).toBe(0);
    expect(wordsShown(text, 2400, timing)).toBeLessThan(10);
    expect(wordsShown(text, 3000, timing)).toBe(10);
  });
});

describe('reply and wrap-up', () => {
  it('composeReply is accepted, bad replies rejected', () => {
    const reply = composeReply(change);
    expect(reply).toContain('November 21');
    expect(reply).toContain('August, September, and October');
    expect(acceptReply(reply, change)).toBe(true);
    expect(acceptReply(reply + ' It is the escrow.', change)).toBe(false);
    expect(acceptReply(reply + ' The interest rate moved.', change)).toBe(false);
    expect(acceptReply(reply + ' We will waive it.', change)).toBe(false);
    expect(acceptReply(reply.replace('$3,202.42', '$3,200'), change)).toBe(false);
    expect(acceptReply(reply.replace(/review/g, 'look'), change)).toBe(false);
  });
  it('buildWrapUp', () => {
    const cushion = deriveCushion(txns, change.latest.amount);
    const w = buildWrapUp({ change, cushion, caseId: '500am00000sY0JpAAK', caseNumber: '00009189', accountId: '001am00002AYQkoAAH', ownerId: '005am000006ffBpAAI', today: '2026-11-25', names: { [CHK]: 'Checking - 1154', [MTG]: 'Mortgage - 9064' } });
    for (const s of ['debit on checking 1154, credit on mortgage 9064', '$3,185.93', '$3,202.42', 'not a duplicate', 'servicing review', 'Aug 21, Sep 21, and Oct 21', '$601.22 (Nov 1)']) expect(w.comment.description).toContain(s);
    expect(w.task).toMatchObject({ dueDate: '2026-11-30', whatId: '001am00002AYQkoAAH', type: 'Call' });
    expect(CAUSE_WORDS.test(w.comment.description)).toBe(false);
    expect(CAUSE_WORDS.test(w.task.description)).toBe(false);
  });
});

describe('buildFacts', () => {
  it('orders facts with sources and dates', () => {
    const caseRow: CaseInfo = { number: '00009189', subject: 'Question about overdraft fee', priority: 'Critical', status: 'Working', created: '2026-05-26T10:00:00.000Z' };
    const profile: Profile = { month: '2026-11-01', stress: 'Moderate', lifeStage: 'Young Couples' };
    const names = { [CHK]: 'Cumulus Everyday Checking - 1154', [MTG]: 'Cumulus First Mortgage - 9064' };
    const facts = buildFacts({ change, transfers: pairTransfers(txns), cushion: deriveCushion(txns, change.latest.amount), caseRow, profile, names });
    expect(facts.map(f => f.id)).toEqual(['change', 'pattern', 'transfer', 'cushion', 'case', 'profile']);
    for (const f of facts) { expect(f.source).not.toBe(''); expect(f.date).not.toBe('—'); }
    expect(facts[0].value).toBe('$3,202.42 from checking 1154');
    expect(facts[3].value).toContain('about 37%');
  });
});
