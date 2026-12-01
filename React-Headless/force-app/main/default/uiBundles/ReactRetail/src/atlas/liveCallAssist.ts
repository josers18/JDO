import { createDataSDK } from '@salesforce/platform-sdk';

/** What the Live Call Assistant agent decided for one caller line, and what its Data 360 lookup action returned. */
export type Topic = 'payment_change' | 'fee_overdraft' | 'card_access' | 'none';
export type Insight = { topic: Topic; heard: string; why: string; evidence: Record<string, unknown> | null; failed?: boolean };

const TOPICS: Topic[] = ['payment_change', 'fee_overdraft', 'card_access', 'none'];
const decode = (text: string) => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const clean = (value: unknown): unknown => typeof value === 'string' ? decode(value)
  : Array.isArray(value) ? value.map(clean)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)])) : value;
// The agent sometimes echoes the reply's closing quote or brace; drop it.
const text = (value: unknown) => typeof value === 'string' ? decode(value).replace(/["'}\s]+$/, '').replace(/^["'\s]+/, '') : '';

/** POST one caller line to /livecall/assist. Reuse the returned session id so the agent keeps the call's context. */
export async function assistLine(accountId: string, line: string, sessionId?: string): Promise<Insight & { sessionId?: string }> {
  const sdk = await createDataSDK();
  if (!sdk.fetch) throw new Error('fetch is not available on this surface');
  const res = await sdk.fetch('/services/apexrest/livecall/assist', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId, text: line, sessionId }),
  });
  if (!res.ok) throw new Error('Live Call Assistant request failed: ' + res.status);
  const raw = await res.json() as Record<string, unknown>;
  const topic = TOPICS.includes(raw.topic as Topic) ? raw.topic as Topic : 'none';
  const evidence = topic !== 'none' && raw.evidence && typeof raw.evidence === 'object' ? clean(raw.evidence) as Record<string, unknown> : null;
  return { topic: evidence ? topic : 'none', heard: text(raw.heard), why: text(raw.why), evidence,
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : undefined };
}
