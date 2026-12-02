import { describe, expect, it } from 'vitest';
import {
  ago, buildRouteInput, classifyIntent, deriveTriage, firstLine, matchCharge, minutesBetween, parseTriageReply, shortAccountName, withOverrides,
  type HistoryCase, type HistoryTask, type Txn,
} from './retailTriageLogic';

const BODY = "Hi Sarah,\nI just checked my account and I don't recognize a charge from yesterday on my debit card. Is my card safe? What should I do next?\nThanks,\nNicholas Jacobs";
const ARRIVED = '2026-11-25T14:05:00Z';
const tx = (date: string, amount: number, type = 'Debit'): Txn => ({ date, amount, merchant: 'Merchant', category: 'Food', accountId: 'a7kam00000VTYqoAAH', type });
const txns: Txn[] = [
  { ...tx('2026-11-24T06:29:00Z', 491.71), merchant: 'Grocery Stores and Supermarkets' },
  tx('2026-11-23T10:00:00Z', 185.28), tx('2026-11-22T10:00:00Z', 120), tx('2026-11-21T10:00:00Z', 99.5),
  tx('2026-11-19T10:00:00Z', 70), tx('2026-11-18T18:00:00Z', 55.24), tx('2026-11-17T10:00:00Z', 22.66),
];
const task: HistoryTask = { id: '00Tam00000RRpLAEA1', subject: 'Reissue debit card after fraud alert', date: '2024-12-13', status: 'Completed' };
const may: HistoryCase = { id: '500am00000sXzmuAAC', number: '00007854', subject: 'Disputed transaction on debit card', status: 'Working',
  priority: 'Medium', origin: 'Email', createdAt: '2026-05-26T14:52:00Z', closed: false, owner: 'General' };
const base = { intent: 'Card dispute' as const, summary: 'Unknown charge.', body: BODY, arrivedAt: ARRIVED, txns, tasks: [task], cases: [may], email: { id: '02sam00000AAAAA', date: ARRIVED } };

describe('classifyIntent', () => {
  it('detects a card dispute with straight or curly apostrophes', () => {
    expect(classifyIntent(BODY)).toBe('Card dispute');
    expect(classifyIntent(BODY.replace("don't", 'don’t'))).toBe('Card dispute');
  });
  it('detects the other intents', () => {
    expect(classifyIntent('I lost my card at the gym')).toBe('Lost or stolen card');
    expect(classifyIntent('Why was I charged an overdraft fee')).toBe('Fee question');
    expect(classifyIntent('Can I update my address')).toBe('Account question');
  });
});

describe('parseTriageReply', () => {
  it('parses plain and fenced JSON', () => {
    expect(parseTriageReply('{"intent":"Card dispute","summary":"A charge."}')).toEqual({ intent: 'Card dispute', summary: 'A charge.' });
    expect(parseTriageReply('```json\n{"intent":"Fee question","summary":"x"}\n```')?.intent).toBe('Fee question');
  });
  it('rejects unknown intents and non-JSON', () => {
    expect(parseTriageReply('{"intent":"Other","summary":"x"}')).toBeNull();
    expect(parseTriageReply('not json')).toBeNull();
  });
  it('drops an over-long summary', () => {
    expect(parseTriageReply(JSON.stringify({ intent: 'Card dispute', summary: 'x'.repeat(241) }))?.summary).toBe('');
  });
});

describe('matchCharge', () => {
  it('picks the largest charge from yesterday', () => {
    const match = matchCharge(txns, ARRIVED, BODY);
    expect(match?.txn.amount).toBe(491.71);
    expect(match?.txn.date.slice(0, 10)).toBe('2026-11-24');
    expect(match?.largestThisWeek).toBe(true);
    expect(match?.others).toEqual({ count: 5, min: 55.24, max: 185.28 });
  });
  it('still picks it without "yesterday"', () => {
    expect(matchCharge(txns, ARRIVED, 'I do not recognize a charge')?.txn.amount).toBe(491.71);
  });
  it('ignores credits and rows outside the window', () => {
    expect(matchCharge([tx('2026-11-24T06:29:00Z', 900, 'Credit'), tx('2026-11-10T06:29:00Z', 700)], ARRIVED, BODY)).toBeNull();
  });
  it('returns null for no rows', () => expect(matchCharge([], ARRIVED, BODY)).toBeNull());
  it('matches the amount the client named, even a week back', () => {
    const later = '2026-12-01T14:05:00Z';
    const rows = [...txns, { ...tx('2026-11-29T06:29:00Z', 105.39), merchant: 'Grocery' }, tx('2026-11-30T06:52:00Z', 6.64)];
    const match = matchCharge(rows, later, "I don't recognize a $491.71 charge on my debit card from last Tuesday.");
    expect(match?.txn.amount).toBe(491.71);
    expect(match?.largestThisWeek).toBe(true);
    expect(match?.others.max).toBe(185.28);
  });
  it('parses the Data 360 "UTC" date format', () => {
    expect(matchCharge([tx('2026-11-24 06:29:20.000 UTC', 491.71)], ARRIVED, BODY)?.txn.amount).toBe(491.71);
  });
});

describe('deriveTriage reason detail', () => {
  it('credits the channel the request came in on', () => {
    const t = deriveTriage({ ...base, intent: 'Lost or stolen card', from: 'Text from client' });
    expect(t.reasons[0].source).toBe('Text from client');
    expect(t.route.queue).toBe('SDO_Service_General');
  });
  it('quotes the sentence the client actually wrote', () => {
    const t = deriveTriage({ ...base, body: "Hi Sarah,\nI didn't authorize this purchase. Please help." });
    expect(t.reasons[0].detail).toBe("I didn't authorize this purchase.");
  });
});

describe('deriveTriage', () => {
  it('keeps a dollar amount whole in the dispute reason', () => {
    const body = "Hi Sarah,\nI don't recognize a charge of $491.71 on my debit card from last Tuesday, November 24. Is my card safe?\nThanks";
    expect(deriveTriage({ ...base, body }).reasons[0].detail).toBe("I don't recognize a charge of $491.71 on my debit card from last Tuesday, November 24.");
  });
  it('is urgent with full evidence', () => {
    const t = deriveTriage(base);
    expect(t.urgency).toBe('High');
    expect(t.urgencyWhy).toEqual(['Possible fraud', 'A past fraud alert on this card']);
    expect(t.route).toMatchObject({ queue: 'FINS_Back_Office', queueLabel: 'Back Office', priority: 'High',
      recordType: 'FINS_Retail_Banking_Starter_Transaction_Dispute', reason: 'Fraud Concern' });
    expect(t.route.linkCase?.number).toBe('00007854');
    expect(t.reasons.map(r => r.label)).toEqual(['Card dispute', 'Prior fraud alert', 'Matching charge', 'Links the May case']);
    expect(t.reasons[2].detail).toBe('$491.71 · Grocery Stores and Supermarkets');
    t.reasons.forEach(r => { expect(r.source).toBeTruthy(); expect(r.date).toBeTruthy(); });
  });
  it('is medium without history but still routes to Back Office', () => {
    const t = deriveTriage({ ...base, tasks: [], cases: [] });
    expect(t.urgency).toBe('Medium');
    expect(t.route).toMatchObject({ queue: 'FINS_Back_Office', priority: 'Medium' });
    expect(t.reasons.map(r => r.label)).toEqual(['Card dispute', 'Matching charge']);
  });
  it('does not link a closed dispute', () => {
    const t = deriveTriage({ ...base, cases: [{ ...may, closed: true }] });
    expect(t.route.linkCase).toBeUndefined();
  });
  it('routes a fee question to General', () => {
    const t = deriveTriage({ ...base, intent: 'Fee question' });
    expect(t.route).toMatchObject({ queue: 'SDO_Service_General', queueLabel: 'General', priority: 'Medium' });
    expect(t.urgency).toBe('Medium');
  });
  it('drops dispute-only fields when the banker overrides to General', () => {
    const t = withOverrides(deriveTriage(base), 'SDO_Service_General', 'Medium');
    expect(t.route).toMatchObject({ queue: 'SDO_Service_General', queueLabel: 'General', priority: 'Medium', recordType: undefined, reason: undefined });
  });
});

describe('buildRouteInput', () => {
  const item = { id: '02sam00000AAAAA', clientId: '001am00002AYQKRAA5', clientName: 'Nicholas J Jacobs', subject: "Charge I don't recognize" };
  it('builds the route request', () => {
    const input = buildRouteInput(deriveTriage(base), item, '005am000006ffBpAAI', '2026-11-25', 'req-1');
    expect(input).toMatchObject({ action: 'route', sourceId: item.id, accountId: item.clientId, queue: 'FINS_Back_Office', priority: 'High',
      parentId: '500am00000sXzmuAAC', recordType: 'FINS_Retail_Banking_Starter_Transaction_Dispute', reason: 'Fraud Concern',
      ownerId: '005am000006ffBpAAI', followUpSubject: 'Follow up with Nicholas on the card dispute', dueDate: '2026-11-26', requestId: 'req-1' });
    expect(input.subject).toBe("Card dispute · Charge I don't recognize");
  });
  it('rolls the due date over a month end', () => {
    expect(buildRouteInput(deriveTriage(base), item, '005am000006ffBpAAI', '2026-11-30', 'r').dueDate).toBe('2026-12-01');
  });
  it('names the request in the follow-up for any intent', () => {
    const t = deriveTriage({ ...base, intent: 'Lost or stolen card', cases: [] });
    expect(buildRouteInput(t, { ...item, clientName: 'Maureen T House' }, '005am000006ffBpAAI', '2026-11-25', 'r').followUpSubject)
      .toBe('Follow up with Maureen on the lost or stolen card');
  });
  it('omits parentId without a linked case', () => {
    const input = buildRouteInput(deriveTriage({ ...base, cases: [] }), item, '005am000006ffBpAAI', '2026-11-25', 'r');
    expect(JSON.parse(JSON.stringify(input))).not.toHaveProperty('parentId');
  });
});

describe('time helpers', () => {
  it('formats ages', () => {
    expect(ago(12)).toBe('12 min ago');
    expect(ago(0)).toBe('Just now');
    expect(ago(125)).toBe('2 hr ago');
    expect(ago(null)).toBe('');
  });
  it('computes minutes between', () => {
    expect(minutesBetween('2026-11-25T13:53:00Z', ARRIVED)).toBe(12);
    expect(minutesBetween('nope', ARRIVED)).toBeNull();
  });
});

describe('text helpers', () => {
  it('skips the greeting for the first line', () => {
    expect(firstLine(BODY)).toBe("I just checked my account and I don't recognize a charge from yesterday on my debit card.");
  });
  it('shortens account names', () => {
    expect(shortAccountName('Cumulus Everyday Checking - 6927')).toBe('Checking 6927');
  });
});
