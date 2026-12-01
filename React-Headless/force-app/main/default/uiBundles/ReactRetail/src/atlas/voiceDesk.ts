import { useCallback, useEffect, useRef, useState } from 'react';
import { createDataSDK } from '@salesforce/platform-sdk';
import type { Caller } from './retailLiveAssistLogic';

export type VoiceLine = { id: string; role: 'Agent' | 'Caller' | 'Other'; text: string; at: number };
export type VoiceState = { work: { id: string; status: string; voiceCallId: string } | null; ended: boolean; consoleAlive: boolean; lines: VoiceLine[]; caller: Caller | null };
export type DeskMode = 'scripted' | 'offer' | 'live' | 'ended' | 'no-console';

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'" };
const unescapeHtml = (s: string) => s.replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, m => ENTITIES[m]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function parseVoiceState(raw: unknown): VoiceState | null {
  if (!isObj(raw) || !Array.isArray(raw.lines)) return null;
  const lines: VoiceLine[] = [];
  for (const l of raw.lines) {
    if (!isObj(l) || typeof l.id !== 'string' || typeof l.at !== 'number') continue;
    lines.push({
      id: l.id,
      role: l.role === 'Agent' ? 'Agent' : l.role === 'EndUser' ? 'Caller' : 'Other',
      text: unescapeHtml(typeof l.text === 'string' ? l.text : ''),
      at: l.at,
    });
  }
  const w = raw.work;
  const work = isObj(w) && typeof w.id === 'string'
    ? { id: w.id, status: String(w.status ?? ''), voiceCallId: String(w.voiceCallId ?? '') }
    : null;
  const c = raw.caller;
  const caller = isObj(c) && typeof c.accountId === 'string' && typeof c.name === 'string'
    ? { accountId: c.accountId, name: c.name, caseId: typeof c.caseId === 'string' ? c.caseId : null, caseNumber: typeof c.caseNumber === 'string' ? c.caseNumber : null }
    : null;
  return { work, ended: raw.ended === true, consoleAlive: raw.consoleAlive === true, lines, caller };
}

export function mergeLines(previous: VoiceLine[], incoming: VoiceLine[]): VoiceLine[] {
  const byId = new Map<string, VoiceLine>();
  for (const l of [...previous, ...incoming]) if (!byId.has(l.id)) byId.set(l.id, l);
  return [...byId.values()].sort((a, b) => a.at - b.at);
}

/** Gap that separates two thoughts. Voice transcription splits one sentence into pieces ~1.5-3 s apart. */
export const THOUGHT_GAP_MS = 2500;
export type Thought = { key: string; role: VoiceLine['role']; text: string; done: boolean };

/** Merge consecutive same-speaker pieces into one line per thought. A thought is done once another speaker
 *  talks or `now` is a full gap past its last piece. Keyed by the first piece's id so the key never changes. */
export function groupThoughts(lines: VoiceLine[], now: number, gapMs = THOUGHT_GAP_MS): Thought[] {
  const out: (Thought & { last: number })[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (prev && prev.role === line.role && line.at - prev.last < gapMs) {
      prev.text = [prev.text, line.text.trim()].filter(Boolean).join(' ');
      prev.last = line.at;
    } else {
      if (prev) prev.done = true;
      out.push({ key: line.id, role: line.role, text: line.text.trim(), done: false, last: line.at });
    }
  }
  const tail = out[out.length - 1];
  if (tail && now - tail.last >= gapMs) tail.done = true;
  return out.map(({ last: _last, ...thought }) => thought);
}

export function deriveDeskMode(state: VoiceState | null): DeskMode {
  if (!state || !state.work) return 'scripted';
  if (state.ended) return 'ended';
  if (state.work.status === 'Assigned') return state.consoleAlive ? 'offer' : 'no-console';
  if (state.work.status === 'Opened') return 'live';
  return 'scripted';
}

async function voiceFetch(path: string, method: 'GET' | 'POST'): Promise<unknown> {
  const sdk = await createDataSDK();
  if (!sdk.fetch) throw new Error('fetch is not available on this surface');
  const res = await sdk.fetch('/services/apexrest/voice/' + path, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
  if (!res.ok) throw new Error('Voice request failed: ' + res.status);
  return res.json();
}

export function useVoiceDesk(): { mode: DeskMode; lines: VoiceLine[]; notice: string; caller: Caller | null; answer: () => Promise<void> } {
  const [state, setState] = useState<VoiceState | null>(null);
  const [lines, setLines] = useState<VoiceLine[]>([]);
  const [notice, setNotice] = useState('');
  const lastAt = useRef(0);
  const lastCallId = useRef<string | null>(null);
  const mode = deriveDeskMode(state);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const delay = mode === 'offer' || mode === 'live' ? 1000 : 4000;
    const tick = async () => {
      try {
        const parsed = parseVoiceState(await voiceFetch('state?after=' + lastAt.current, 'GET'));
        if (!alive) return;
        if (!parsed) throw new Error('Unexpected voice state');
        setState(parsed);
        const callId = parsed.work ? parsed.work.voiceCallId : null;
        const changed = callId !== lastCallId.current;
        lastCallId.current = callId;
        if (changed) lastAt.current = 0;
        setLines(prev => {
          const next = mergeLines(changed ? [] : prev, parsed.lines);
          lastAt.current = next.length ? next[next.length - 1].at : 0;
          return next;
        });
        setNotice('');
      } catch {
        if (alive) setNotice('Live transcript paused, retrying.');
      }
      if (alive) timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [mode]);

  const answer = useCallback(async () => {
    await voiceFetch('answer', 'POST');
  }, []);

  return { mode, lines, notice, caller: state?.caller ?? null, answer };
}
