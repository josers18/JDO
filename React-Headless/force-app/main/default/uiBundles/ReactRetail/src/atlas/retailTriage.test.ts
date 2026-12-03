import { describe, expect, it } from 'vitest';
import {
  addBusinessDays, ago, buildRouteInput, classifyIntent, deriveTriage, firstLine, matchCharge, minutesBetween, parseTriageReply, planSources,
  shortAccountName, withOverrides, type Evidence, type HistoryCase, type HistoryTask, type Txn,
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
    expect(classifyIntent("I can't find my debit card since the weekend. Can you lock it?")).toBe('Lost or stolen card');
    expect(classifyIntent('My paycheck deposit shows a hold. When will the funds be available?')).toBe('Deposit hold');
    expect(classifyIntent("I'm almost out of checks. Can you order a new box?")).toBe('Check order');
    expect(classifyIntent('I changed my phone number. Can you update it on my accounts?')).toBe('Contact update');
    expect(classifyIntent('What are your branch hours?')).toBe('Account question');
  });
});

describe('parseTriageReply', () => {
  it('parses plain and fenced JSON', () => {
    expect(parseTriageReply('{"intent":"Card dispute","summary":"A charge."}')).toEqual({ intent: 'Card dispute', summary: 'A charge.', needs: [] });
    expect(parseTriageReply('```json\n{"intent":"Fee question","summary":"x"}\n```')?.intent).toBe('Fee question');
  });
  it('keeps only known data sources the model asks for', () => {
    expect(parseTriageReply('{"intent":"Fee question","summary":"x","needs":["fees","accounts","weather"]}')?.needs).toEqual(['fees', 'accounts']);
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
    expect(t.route).toMatchObject({ queue: 'FINS_Back_Office', recordType: 'FINS_Retail_Banking_Starter_Lost_Stolen_Card', reason: 'Lost Card' });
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
  it('routes a fee question to Billing as a fee waiver', () => {
    const t = deriveTriage({ ...base, intent: 'Fee question' });
    expect(t.route).toMatchObject({ queue: 'SDO_Service_Billing', queueLabel: 'Billing', priority: 'Medium', recordType: 'Retail_Banking_Fee_Waiver' });
    expect(t.urgency).toBe('Medium');
  });
  it('keeps the case type when the banker overrides the queue', () => {
    const t = withOverrides(deriveTriage(base), 'SDO_Service_General', 'Medium');
    expect(t.route).toMatchObject({ queue: 'SDO_Service_General', queueLabel: 'General', priority: 'Medium', reason: 'Fraud Concern' });
  });
});

describe('buildRouteInput', () => {
  const item = { id: '02sam00000AAAAA', clientId: '001am00002AYQKRAA5', clientName: 'Nicholas J Jacobs', subject: "Charge I don't recognize" };
  it('builds the route request', () => {
    const input = buildRouteInput(deriveTriage(base), item, '005am000006ffBpAAI', '2026-11-25', 'req-1');
    expect(input).toMatchObject({ action: 'route', sourceId: item.id, accountId: item.clientId, queue: 'FINS_Back_Office', priority: 'High',
      parentId: '500am00000sXzmuAAC', recordType: 'FINS_Retail_Banking_Starter_Transaction_Dispute', reason: 'Fraud Concern',
      ownerId: '005am000006ffBpAAI', followUpSubject: 'Follow up with Nicholas on the card dispute', dueDate: '2026-11-26', requestId: 'req-1',
      caseType: 'Account Support' });
    expect(input.subject).toBe("Card dispute · Charge I don't recognize");
    expect(input.steps.map(s => s.dueDate)).toEqual(['2026-11-25', '2026-11-25', '2026-12-09', '2026-11-26']);
    expect(input.steps[1].subject).toBe('Open a Reg E dispute for $491.71 at Grocery Stores and Supermarkets on Nov 24');
    expect(input.description).toContain('Plan:\n1. Block the card and order a replacement');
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

const fee: Txn = { date: '2026-11-30 06:00:00.000 UTC', amount: 35, merchant: 'Overdraft Fee', category: 'Fees & Charges', accountId: 'a7k', type: 'Debit' };
const checking = { id: 'a7k', name: 'Cumulus Everyday Checking - 6927', type: 'Checking', balance: 1200, overdraftProtection: false, linkedAccount: '', status: 'Open' };
const savings = { ...checking, id: 'a7s', name: 'Cumulus Savings - 1180', type: 'Savings' };

describe('planSources', () => {
  it('starts with what the intent needs and adds what the model asked for', () => {
    expect(planSources('Fee question', ['contact', 'fees'])).toEqual(['fees', 'accounts', 'contact']);
    expect(planSources('Contact update', [])).toEqual(['contact']);
  });
});

describe('dynamic cards and plans', () => {
  const ev = (evidence: Evidence) => ({ ...base, txns: undefined, tasks: [], cases: [], evidence, clientName: 'Erin M Gonzalez' });
  it('shows a card per source, plus the Salesforce history', () => {
    const t = deriveTriage({ ...ev({ fees: [fee], accounts: [checking, savings] }), intent: 'Fee question', plan: ['fees', 'accounts'] });
    expect(t.cards.map(c => [c.id, c.headline])).toEqual([
      ['fees', '1 fee · $35.00'], ['accounts', 'No overdraft protection on Checking 6927'], ['history', 'No open case on this topic']]);
    expect(t.steps.map(s => s.subject)).toEqual([
      'Review the $35.00 overdraft fee from Nov 30 on Checking 6927',
      "Explain overdraft protection isn't set up on Checking 6927 and offer to link Savings 1180",
      'Refund the fee as a first-time courtesy ($35.00)', 'Reply to Erin with the outcome']);
    expect(t.reasons.map(r => r.label)).toEqual(['Fee question', 'Fees · last 90 days']);
  });
  it('skips a source that failed to load rather than inventing a card', () => {
    const t = deriveTriage({ ...ev({ accounts: [checking] }), intent: 'Fee question', plan: ['fees', 'accounts'] });
    expect(t.cards.map(c => c.id)).toEqual(['accounts', 'history']);
    expect(t.steps[0].subject).toBe('Find the fee Erin mentions; none has posted in the last 90 days');
  });
  it('tells the client when a pending paycheck will be available', () => {
    const pay: Txn = { date: '2026-12-01 06:43:21.000 UTC', amount: 5887.64, merchant: 'ADP PAYROLL DIRECT DEP', category: 'Paycheck', accountId: 'a7k', type: 'Credit', status: 'Pending' };
    const t = deriveTriage({ ...ev({ deposits: [pay], accounts: [checking] }), intent: 'Deposit hold', plan: ['deposits', 'accounts'] });
    expect(t.cards[0]).toMatchObject({ title: 'Pending deposit', headline: '$5,887.64 · ADP PAYROLL DIRECT DEP · pending since Dec 1' });
    expect(t.steps.map(s => s.subject)).toContain('Tell Erin the funds are expected Wed, Dec 2');
    expect(t.steps.some(s => s.subject.startsWith('Check whether a large-deposit hold'))).toBe(true);
  });
  it('uses the posting date for a held check deposit', () => {
    const check: Txn = { date: '2026-12-01 23:12:48.000 UTC', posted: '2026-12-04 09:00:00.000 UTC', amount: 1850, merchant: 'MOBILE CHECK DEPOSIT', category: 'Transfer', accountId: 'a7k', type: 'Credit', status: 'Pending' };
    const t = deriveTriage({ ...ev({ deposits: [check], accounts: [checking] }), intent: 'Deposit hold', plan: ['deposits', 'accounts'] });
    expect(t.cards[0].lines[0]).toBe('Expected available Fri, Dec 4');
    expect(t.steps.map(s => s.subject)).toContain('Tell Erin the funds are expected Fri, Dec 4');
    const input = buildRouteInput(t, { id: '02s', clientId: '001', clientName: 'Erin M Gonzalez', subject: 'When will my deposit clear?' }, '005', '2026-12-03', 'r');
    expect(input.steps[input.steps.length - 1]).toEqual({ subject: 'Confirm the deposit posted and let Erin know', priority: 'Normal', dueDate: '2026-12-04' });
  });
  it('keeps the confirm step from falling due before the routing day', () => {
    const pay: Txn = { date: '2026-12-01 06:43:21.000 UTC', amount: 2214.96, merchant: 'WORKDAY PAY DIRECT DEP', category: 'Paycheck', accountId: 'a7k', type: 'Credit', status: 'Pending' };
    const t = deriveTriage({ ...ev({ deposits: [pay], accounts: [checking] }), intent: 'Deposit hold', plan: ['deposits', 'accounts'] });
    const input = buildRouteInput(t, { id: '02s', clientId: '001', clientName: 'Erin M Gonzalez', subject: 'When will my deposit clear?' }, '005', '2026-12-03', 'r');
    expect(input.steps[input.steps.length - 1].dueDate).toBe('2026-12-03');
  });
  it('sends checks to the address on file', () => {
    const t = deriveTriage({ ...ev({ accounts: [checking], contact: { phones: ['(551) 892-1406'], emails: [], address: '12 Elm St, Hoboken, NJ 07030' } }),
      intent: 'Check order', plan: ['accounts', 'contact'] });
    expect(t.route).toMatchObject({ queue: 'SDO_Service_General', reason: 'Check Reorder', caseType: 'Product Support', priority: 'Low' });
    expect(t.steps.slice(0, 2).map(s => s.subject)).toEqual([
      'Order a box of checks for Checking 6927, continuing the check numbers', 'Confirm the checks mail to 12 Elm St, Hoboken, NJ 07030']);
  });
  it('verifies identity before a contact change', () => {
    const t = deriveTriage({ ...ev({ contact: { phones: ['(551) 892-1406'], emails: ['e@example.org'], address: '' } }), intent: 'Contact update', plan: ['contact'] });
    expect(t.steps[0]).toEqual({ subject: "Verify Erin's identity before any change: call (551) 892-1406, the number on file", priority: 'High', inDays: 0 });
    expect(t.urgencyWhy).toEqual(['Verify identity before changing contact details']);
  });
});

describe('addBusinessDays', () => {
  it('skips weekends', () => {
    expect(addBusinessDays('2026-12-04', 1)).toBe('2026-12-07');
    expect(addBusinessDays('2026-12-02', 0)).toBe('2026-12-02');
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
