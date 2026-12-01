import { describe, expect, it } from 'vitest';
import { deriveDeskMode, groupThoughts, mergeLines, parseVoiceState, THOUGHT_GAP_MS, type VoiceState } from './voiceDesk';

const base = (over: Partial<VoiceState> = {}): VoiceState => ({
  work: { id: 'w1', status: 'Assigned', voiceCallId: 'v1' }, ended: false, consoleAlive: true, lines: [], caller: null, ...over,
});
const raw = (lines: unknown[]) => ({ work: null, ended: false, consoleAlive: true, lines });

describe('parseVoiceState', () => {
  it('maps roles', () => {
    const s = parseVoiceState(raw([
      { id: 'a', role: 'EndUser', text: 'x', at: 1 },
      { id: 'b', role: 'Agent', text: 'y', at: 2 },
      { id: 'c', role: 'IVR', text: 'z', at: 3 },
    ]));
    expect(s?.lines.map(l => l.role)).toEqual(['Caller', 'Agent', 'Other']);
  });
  it('rejects junk', () => {
    expect(parseVoiceState({})).toBeNull();
    expect(parseVoiceState(null)).toBeNull();
  });
  it('unescapes text', () => {
    const s = parseVoiceState(raw([{ id: 'a', role: 'Agent', text: 'Hi &amp; hello', at: 1 }]));
    expect(s?.lines[0].text).toBe('Hi & hello');
  });
});

describe('mergeLines', () => {
  const l = (id: string, at: number) => ({ id, role: 'Agent' as const, text: id, at });
  it('dedupes and orders', () => {
    const out = mergeLines([l('b', 2), l('a', 1)], [l('b', 2), l('c', 0)]);
    expect(out.map(x => x.id)).toEqual(['c', 'a', 'b']);
  });
  it('keeps previous on error', () => {
    const prev = [l('a', 1), l('b', 2)];
    expect(mergeLines(prev, [])).toEqual(prev);
  });
});

describe('deriveDeskMode', () => {
  it('scripted', () => {
    expect(deriveDeskMode(null)).toBe('scripted');
    expect(deriveDeskMode(base({ work: null }))).toBe('scripted');
  });
  it('no-console', () => expect(deriveDeskMode(base({ consoleAlive: false }))).toBe('no-console'));
  it('offer', () => expect(deriveDeskMode(base())).toBe('offer'));
  it('live', () => expect(deriveDeskMode(base({ work: { id: 'w1', status: 'Opened', voiceCallId: 'v1' } }))).toBe('live'));
  it('ended', () => expect(deriveDeskMode(base({ ended: true }))).toBe('ended'));
});

describe('groupThoughts', () => {
  const v = (id: string, at: number, text: string, role: 'Agent' | 'Caller' = 'Caller') => ({ id, role, text, at });
  it('merges pieces of one sentence and closes a thought on a gap or another speaker', () => {
    const lines = [v('a', 0, 'Hi.'), v('b', 2000, 'Mortgage payment came out higher.'), v('c', 3700, 'Why did it change?'),
      v('d', 19500, 'Money is tight.'), v('e', 21600, 'Is this going to happen again?'), v('f', 22000, 'Let me check.', 'Agent')];
    const out = groupThoughts(lines, 22100);
    expect(out.map(t => [t.key, t.text, t.done])).toEqual([
      ['a', 'Hi. Mortgage payment came out higher. Why did it change?', true],
      ['d', 'Money is tight. Is this going to happen again?', true],
      ['f', 'Let me check.', false],
    ]);
    expect(groupThoughts(lines, 22000 + THOUGHT_GAP_MS).slice(-1)[0]?.done).toBe(true);
  });
});
