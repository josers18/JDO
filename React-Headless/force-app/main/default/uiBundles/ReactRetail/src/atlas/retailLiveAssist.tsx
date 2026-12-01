import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowLeftRight, Banknote, CalendarClock, CalendarRange, CheckCircle2, Cloud, CreditCard, Database, Home, LifeBuoy, Lock, MessageSquareText, PhoneCall, PhoneIncoming, Receipt, SearchCheck, Smartphone, Sparkles, TrendingDown, TrendingUp, UserRound, Wallet,
} from 'lucide-react';
import { Modal } from '@shared/components/Modal';
import { generateText } from '@shared/data/aiGenerateClient';
import { loadCenterConfig } from '@shared/data/configCache';
import { crmWrite } from '@shared/data/crmWriteClient';
import { queryDataCloudForBook } from '@shared/data/dataCloudClient';
import { localIsoDate } from '@shared/data/localDate';
import { accountId, field, label, numeric, readBook, type Row } from './retailData';
import { readCustomerCrm, readCustomerHoldings } from './retailCustomerData';
import { date, initials, RecordLink, SourceNotice, useSource } from './retailUi';
import {
  acceptReply, acctLabel, buildFacts, buildWrapUp, composeReply, deriveChange, deriveCushion, firstName, fmt, LIVE_CALL, longDay, monthShort, SCRIPTED_CALLER, nextMonday, pairTransfers, shortDay,
  lineTiming, toTxn, weekdayDay, wordsShown, type Caller, type CaseInfo, type Change, type Fact, type LineKey, type Profile, type Txn,
} from './retailLiveAssistLogic';
import { groupThoughts, THOUGHT_GAP_MS, type DeskMode, type VoiceLine } from './voiceDesk';
import finMark from './fin-mark.svg';
import { assistLine, type Insight, type Topic } from './liveCallAssist';
import './retailLiveAssist.css';

const str = (value: unknown) => typeof value === 'string' ? value : '';
const isLineKey = (value: unknown): value is LineKey => LIVE_CALL.lines.some(line => line.key === value);

const balance = (row: Row) => {
  const value = numeric(field(row, 'FinServ__Balance__c'));
  return value == null ? '—' : fmt(value);
};

const readCustomer = async (ownerId: string, caller: Caller) => {
  const book = await readBook('Account', ownerId, { record: caller.accountId, count: 1 });
  const customer = book.rows[0];
  if (!customer) throw new Error(`${caller.name} is not in this book.`);
  return customer;
};

async function readLiveCrm(ownerId: string, caller: Caller) {
  const customer = await readCustomer(ownerId, caller);
  const [holdings, cases] = await Promise.all([readCustomerHoldings(customer), readCustomerCrm('Case', ownerId, customer, 40)]);
  const caseRow = cases.rows.find(row => caller.caseId ? row.Id === caller.caseId : label(row, 'CaseNumber') === caller.caseNumber) ?? null;
  return { customer, holdings: holdings.rows, caseRow };
}

async function readLiveDataCloud(ownerId: string, caller: Caller) {
  const id = caller.accountId;
  if (!accountId.test(id)) throw new Error('The relationship could not be verified.');
  // The transactions come from the Agentforce lookup actions, one caller line at a time; the panel reads only the profile.
  const profile = await queryDataCloudForBook<Row>(filter => `
    SELECT CAST(profile_month__c AS VARCHAR) month, financial_stress_indicator__c stress, life_stage__c life_stage
    FROM BT_Claritas_Demographics__dlm
    WHERE account_id__c = '${id}' AND account_id__c ${filter}
    ORDER BY profile_month__c DESC LIMIT 1`, ownerId, 1, true);
  return { profile: profile.rows[0] };
}


export type RealCall = { mode: DeskMode; lines: VoiceLine[]; notice: string; caller?: Caller | null };

export function LiveCallBanner({ ownerId, answer, mode = 'scripted', answerVoice, caller = SCRIPTED_CALLER }: {
  ownerId: string; answer: () => void; mode?: DeskMode; answerVoice?: () => Promise<void>; caller?: Caller;
}) {
  const source = useSource(`live-call:banner:${ownerId}:${caller.accountId}`, () => readCustomer(ownerId, caller));
  const [failed, setFailed] = useState(false);
  if (!source.data) return null;
  const noConsole = mode === 'no-console';
  const onAnswer = async () => {
    setFailed(false);
    if (mode === 'offer' && answerVoice) {
      try { await answerVoice(); } catch { setFailed(true); return; }
    }
    answer();
  };
  return <div className="cx-call-banner" role="status">
    <PhoneIncoming aria-hidden="true" size={20} />
    <strong>{noConsole ? 'Open the Service Console to take calls' : `Incoming call · ${caller.name}`}</strong>
    <button type="button" className="primary" data-action="call" disabled={noConsole} onClick={() => void onAnswer()}>Answer call</button>
    {failed && <small role="alert">The call could not be answered. Try again.</small>}
  </div>;
}

type Stream = { heard: LineKey[]; streaming: { key: LineKey; startedAt: number; audioMs?: number; wordAt?: number[] } | null };
/** A recording passes each line's audio length, and when each word is said (`cx:listen` detail `{ key, ms, at }`), so the words keep pace with the voice. */
const listenDetail = (detail: unknown): { key: LineKey; ms?: number; at?: number[] } | null => {
  if (isLineKey(detail)) return { key: detail };
  if (detail && typeof detail === 'object' && isLineKey((detail as { key?: unknown }).key)) {
    const ms = Number((detail as { ms?: unknown }).ms);
    const at = (detail as { at?: unknown }).at;
    const wordAt = Array.isArray(at) && at.every(n => typeof n === 'number' && Number.isFinite(n)) ? at as number[] : undefined;
    return { key: (detail as { key: LineKey }).key, ms: Number.isFinite(ms) && ms > 0 ? ms : undefined, at: wordAt };
  }
  return null;
};
type Reply = { text: string; model: boolean };
type LineInsight = { key: string; status: 'pending' | 'done' | 'failed'; insight?: Insight };

const TOPIC_LABEL: Record<Topic, string> = { payment_change: 'Payment change', fee_overdraft: 'Fee or overdraft', card_access: 'Card or access', none: 'No topic yet' };
const list = (value: unknown) => Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object') : [];
const amount = (value: unknown) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };

/** One caller line, as Agentforce routed it: the words it keyed on, the topic, and why. */
function RouteLine({ item }: { item: LineInsight }) {
  const insight = item.insight;
  if (item.status === 'pending') return <li className="cx-route" data-status="pending" role="status">
    <span className="cx-listening-dot" aria-hidden="true" /> Agentforce is checking what the client just said…</li>;
  if (item.status === 'failed' || !insight) return <li className="cx-route" data-status="failed">Agentforce could not check this line.</li>;
  if (insight.topic === 'none') return <li className="cx-route" data-status="done" data-topic="none">
    <span className="cx-listening-dot" aria-hidden="true" /> Listening… no matching evidence yet</li>;
  return <li className="cx-route" data-status="done" data-topic={insight.topic}>
    <p><q>{insight.heard}</q> → <b>{TOPIC_LABEL[insight.topic]}</b> · <span className="cx-route-by"><Sparkles size={12} aria-hidden="true" /> Agentforce</span></p>
    {insight.why && <small>{insight.why}</small>}
  </li>;
}

/** Fee or overdraft: what the fee lookup action read from Data 360 (money in and out, fee postings, online banking) and CRM. */
function FeeCard({ evidence, shownCase }: { evidence: Record<string, unknown>; shownCase: string | null }) {
  const flow = list(evidence.flow);
  const total = (typ: string) => flow.find(row => row.typ === typ);
  const credit = total('Credit');
  const debit = total('Debit');
  const fees = list(evidence.fees);
  const views = list(evidence.interactions);
  const cases = list(evidence.cases).filter(row => String(row.number) !== shownCase);
  return <ul className="cx-facts" aria-label="Fee and overdraft evidence" data-topic="fee_overdraft">
    {flow.length > 0 && <li className="cx-fact" data-fact="flow" data-source="dc">
      <span className="cx-fact-icon" aria-hidden="true"><ArrowLeftRight size={16} /></span>
      <strong>Last 30 days · money in and out</strong>
      <span>{fmt(amount(credit?.total))} in ({String(credit?.n ?? 0)}) · {fmt(amount(debit?.total))} out ({String(debit?.n ?? 0)}), not counting the mortgage</span>
      <small><SourceMark kind="dc">Data 360 transactions</SourceMark></small>
    </li>}
    {fees.length > 0 && <li className="cx-fact" data-fact="fees" data-source="dc">
      <span className="cx-fact-icon" aria-hidden="true"><Receipt size={16} /></span>
      <strong>Fee postings · last 90 days</strong>
      <span>{fees.map(row => `${fmt(amount(row.amt))} ${String(row.descr ?? '')} (${shortDay(String(row.dt ?? ''))})`).join(' · ')}</span>
      <small><SourceMark kind="dc">Data 360 transactions</SourceMark></small>
    </li>}
    {views.map((row, index) => <li key={'v' + index} className="cx-fact" data-fact="interaction" data-source="dc">
      <span className="cx-fact-icon" aria-hidden="true"><Smartphone size={16} /></span>
      <strong>{String(row.name ?? 'Online banking activity')}</strong>
      <span>{[row.purpose, row.status].filter(Boolean).map(String).join(' · ')}</span>
      <small><SourceMark kind="dc">Data 360 online banking</SourceMark> · {longDay(String(row.dt ?? ''))}</small>
    </li>)}
    {cases.map(row => <li key={String(row.id)} className="cx-fact" data-fact="fee-case" data-source="crm">
      <span className="cx-fact-icon" aria-hidden="true"><LifeBuoy size={16} /></span>
      <strong>Case {String(row.number)} · {String(row.subject ?? '')}</strong>
      <span>{String(row.priority ?? '')} · {String(row.status ?? '')}</span>
      <small><SourceMark kind="crm">Salesforce Case</SourceMark> · {longDay(String(row.created ?? ''))}</small>
    </li>)}
    {flow.length + fees.length + views.length + cases.length === 0 && <li className="cx-fact" data-fact="none" data-source="dc">
      <span className="cx-fact-icon" aria-hidden="true"><SearchCheck size={16} /></span>
      <strong>No fee evidence found</strong><span>No fee postings, fee views or open fee cases.</span>
    </li>}
  </ul>;
}

/** Card or access: online banking sessions and the latest debits, as the access lookup action read them from Data 360. */
function AccessCard({ evidence }: { evidence: Record<string, unknown> }) {
  const sessions = list(evidence.interactions);
  const debits = list(evidence.debits);
  return <ul className="cx-facts" aria-label="Card and access evidence" data-topic="card_access">
    <li className="cx-fact" data-fact="sessions" data-source="dc">
      <span className="cx-fact-icon" aria-hidden="true"><Smartphone size={16} /></span>
      <strong>Online banking · last 30 days</strong>
      <span>{sessions.length ? sessions.slice(0, 3).map(row => `${String(row.name ?? '')} (${shortDay(String(row.dt ?? ''))})`).join(' · ') : 'No sessions'}</span>
      <small><SourceMark kind="dc">Data 360 online banking</SourceMark></small>
    </li>
    <li className="cx-fact" data-fact="debits" data-source="dc">
      <span className="cx-fact-icon" aria-hidden="true"><CreditCard size={16} /></span>
      <strong>Latest debits</strong>
      <span>{debits.length ? debits.map(row => `${fmt(amount(row.amt))} ${String(row.descr ?? '')} (${shortDay(String(row.dt ?? ''))})`).join(' · ') : 'None'}</span>
      <small><SourceMark kind="dc">Data 360 transactions</SourceMark></small>
    </li>
  </ul>;
}

/** Where a fact comes from: Data 360 transactions, the Data 360 profile, or Salesforce CRM. */
type SourceKind = 'dc' | 'profile' | 'crm';
const factSource = (fact: Fact): SourceKind => fact.id === 'case' ? 'crm' : fact.id === 'profile' ? 'profile' : 'dc';
const SOURCE_ICON: Record<SourceKind, ReactNode> = {
  dc: <Database size={12} aria-hidden="true" />, profile: <Sparkles size={12} aria-hidden="true" />, crm: <Cloud size={12} aria-hidden="true" />,
};
const FACT_ICON: Record<Fact['id'], ReactNode> = {
  change: <Receipt size={16} />, pattern: <CalendarRange size={16} />, transfer: <ArrowLeftRight size={16} />,
  cushion: <Banknote size={16} />, case: <LifeBuoy size={16} />, profile: <UserRound size={16} />,
};
function SourceMark({ kind, children }: { kind: SourceKind; children: ReactNode }) {
  return <span className="cx-source" data-source={kind}>{SOURCE_ICON[kind]}{children}</span>;
}

/** Who is calling: the relationship from FSC, the Data 360 profile, and any open case. Every value is read, none is made up. */
function ClientCard({ customer, holdings, caseRow, profile, fallbackName, ready }: {
  customer: Row; holdings: Row[]; caseRow: CaseInfo | null; profile: Profile | null; fallbackName: string; ready: boolean;
}) {
  const name = label(customer, 'Name', fallbackName);
  const place = [label(customer, 'BillingCity', ''), label(customer, 'BillingState', '')].filter(Boolean).join(', ');
  const meta = [label(customer, 'Type', ''), place].filter(Boolean);
  const sum = (kind: RegExp) => holdings.filter(row => kind.test(label(row, 'FinServ__FinancialAccountType__c', '')))
    .reduce((total, row) => total + (numeric(field(row, 'FinServ__Balance__c')) ?? 0), 0);
  const deposits = sum(/deposit|checking|savings/i);
  const loans = sum(/loan|mortgage|credit/i);
  return <article className="cx-who" data-ready={ready || undefined}>
    <header className="cx-who-head">
      <span className="cx-avatar" aria-hidden="true">{initials(name)}</span>
      <div>
        <small className="cx-who-kicker">Caller · matched in Salesforce</small>
        <h3>{name}</h3>
        {meta.length > 0 && <small className="cx-who-meta">{meta.join(' · ')}</small>}
      </div>
      <dl className="cx-who-totals">
        {deposits > 0 && <div><dt>Deposits</dt><dd>{fmt(deposits)}</dd></div>}
        {loans > 0 && <div data-kind="loan"><dt>Lending</dt><dd>{fmt(loans)}</dd></div>}
      </dl>
    </header>
    {holdings.length > 0 && <ul className="cx-holdings" aria-label="Relationship">
      {holdings.map(row => {
        const type = label(row, 'FinServ__FinancialAccountType__c', '');
        const isLoan = /loan|mortgage|credit/i.test(type) || /mortgage/i.test(label(row, 'Name', ''));
        const full = label(row, 'Name');
        const tail = /-\s*(\d+)\s*$/.exec(full);
        const status = label(row, 'FinServ__Status__c', '');
        return <li key={String(row.Id)} className="cx-holding" data-kind={isLoan ? 'loan' : 'deposit'}>
          <span className="cx-holding-icon" aria-hidden="true">{isLoan ? <Home size={16} /> : <Wallet size={16} />}</span>
          <span className="cx-holding-name">
            <b>{tail ? full.slice(0, tail.index).trim() : full}</b>
            <small>{[type, tail ? `•••• ${tail[1]}` : '', status].filter(Boolean).join(' · ')}</small>
          </span>
          <span className="cx-holding-balance">{balance(row)}</span>
        </li>;
      })}
    </ul>}
    {ready && <div className="cx-profile-badge">
      <span className="cx-profile-source"><Sparkles size={13} aria-hidden="true" /> Data 360 profile{profile ? ` · ${date(profile.month)}` : ''}</span>
      <dl className="cx-profile-rows">
        {profile ? <>
          <div><dt>Financial stress</dt><dd><span className="cx-tag" data-tone={/high|severe/i.test(profile.stress) ? 'alert' : /moderate|medium/i.test(profile.stress) ? 'warn' : 'ok'}>{profile.stress}</span></dd></div>
          <div><dt>Life stage</dt><dd>{profile.lifeStage}</dd></div>
        </> : <div><dt>Profile</dt><dd>Unavailable</dd></div>}
        {caseRow && <div data-source="crm"><dt>Open case</dt><dd>
          <span>{caseRow.number}</span>
          <span className="cx-tag" data-tone={/critical|high/i.test(caseRow.priority) ? 'alert' : undefined}>{caseRow.priority}</span>
          <small className="cx-source" data-source="crm">Salesforce</small>
        </dd></div>}
      </dl>
    </div>}
  </article>;
}

export function LiveAssist({ ownerId, end, real }: { ownerId: string; end: () => void; real?: RealCall }) {
  const caller = real?.caller ?? SCRIPTED_CALLER;
  const crm = useSource(`live-call:crm:${ownerId}:${caller.accountId}`, () => readLiveCrm(ownerId, caller));
  const dc = useSource(`live-call:dc:${ownerId}:${caller.accountId}`, () => readLiveDataCloud(ownerId, caller));
  const first = firstName(caller.name);
  const caseNumber = caller.caseNumber ?? '';
  const [today] = useState(() => localIsoDate());
  const [stream, setStream] = useState<Stream>({ heard: [], streaming: null });
  const [now, setNow] = useState(0);
  const [suggest, setSuggest] = useState<'idle' | 'busy' | Reply>('idle');
  const [wrapOpen, setWrapOpen] = useState(false);
  const [wrap, setWrap] = useState<WrapState>(() => ({ commentReq: crypto.randomUUID(), taskReq: crypto.randomUUID(), comment: { status: 'proposed' }, task: { status: 'proposed' } }));

  const listen = (key: LineKey, audioMs?: number, wordAt?: number[]) => {
    if (real) return;
    const startedAt = Date.now();
    setNow(startedAt);
    setStream(previous => {
      const index = LIVE_CALL.lines.findIndex(line => line.key === key);
      if (previous.heard.includes(key) || previous.streaming) return previous;
      if (index > 0 && !previous.heard.includes(LIVE_CALL.lines[index - 1].key)) return previous;
      return { ...previous, streaming: { key, startedAt, audioMs, wordAt } };
    });
  };
  useEffect(() => {
    const onListen = (event: Event) => {
      const detail = event instanceof CustomEvent ? listenDetail(event.detail) : null;
      if (detail) listen(detail.key, detail.ms, detail.at);
    };
    window.addEventListener('cx:listen', onListen);
    return () => window.removeEventListener('cx:listen', onListen);
  }, []);

  const streamingKey = stream.streaming?.key;
  const startedAt = stream.streaming?.startedAt ?? 0;
  const audioMs = stream.streaming?.audioMs;
  const wordAt = stream.streaming?.wordAt;
  useEffect(() => {
    if (!streamingKey) return;
    const line = LIVE_CALL.lines.find(item => item.key === streamingKey);
    const text = line?.text ?? '';
    const timing = lineTiming(text, audioMs, wordAt);
    const total = text.split(/\s+/).filter(Boolean).length;
    // With audio, the line completes when the voice does, not when the last word appears.
    const doneMs = audioMs ?? 0;
    const timer = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (wordsShown(text, at - startedAt, timing) >= total && at - startedAt >= doneMs) {
        window.clearInterval(timer);
        setStream(previous => previous.streaming?.key === streamingKey ? { heard: [...previous.heard, streamingKey], streaming: null } : previous);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [streamingKey, startedAt, audioMs, wordAt]);

  // Each caller line goes to the Live Call Assistant agent, in order, in one agent session. The agent picks the topic
  // and runs that topic's Data 360 lookup action; the cards below show only what the action returned.
  // Voice transcription splits one sentence into several pieces; merge them into one line per thought first.
  const [clock, setClock] = useState(() => Date.now());
  const thoughts = real ? groupThoughts(real.lines.filter(line => line.role !== 'Other'), clock) : [];
  const thinking = thoughts.some(thought => !thought.done);
  useEffect(() => {
    if (!thinking) return;
    const timer = window.setTimeout(() => setClock(Date.now()), THOUGHT_GAP_MS / 5);
    return () => window.clearTimeout(timer);
  });
  const callerThoughts = thoughts.filter(thought => thought.role === 'Caller');
  const callerSaid = real ? callerThoughts.filter(thought => thought.done).map(thought => ({ key: thought.key, text: thought.text }))
    : LIVE_CALL.lines.filter(line => line.role === 'caller' && stream.heard.includes(line.key)).map(line => ({ key: line.key as string, text: line.text as string }));
  const saidKey = callerSaid.map(line => line.key).join('|');
  const [insights, setInsights] = useState<LineInsight[]>([]);
  const asked = useRef(new Set<string>());
  const session = useRef<string | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    for (const line of callerSaid) {
      if (asked.current.has(line.key) || !line.text.trim()) continue;
      asked.current.add(line.key);
      setInsights(previous => [...previous, { key: line.key, status: 'pending' }]);
      queue.current = queue.current.then(async () => {
        try {
          const result = await assistLine(caller.accountId, line.text, session.current);
          session.current = result.sessionId ?? session.current;
          setInsights(previous => previous.map(item => item.key === line.key ? { ...item, status: 'done', insight: result } : item));
        } catch {
          setInsights(previous => previous.map(item => item.key === line.key ? { ...item, status: 'failed' } : item));
        }
      });
    }
  }, [saidKey]);
  const latest = (topic: Topic) => [...insights].reverse().find(item => item.status === 'done' && item.insight?.topic === topic);
  const payment = latest('payment_change');
  const fee = latest('fee_overdraft');
  const access = latest('card_access');

  const names = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of crm.data?.holdings ?? []) map[row.Id] = label(row, 'Name', '');
    return map;
  }, [crm.data]);
  const derived = useMemo(() => {
    const rows = payment?.insight?.evidence?.txns;
    const txns = (Array.isArray(rows) ? rows as Record<string, unknown>[] : []).map(toTxn).filter((txn): txn is Txn => txn !== null);
    const transfers = pairTransfers(txns);
    const change = deriveChange(transfers);
    const cushion = change ? deriveCushion(txns, change.latest.amount) : null;
    const p = dc.data?.profile;
    const profile: Profile | null = p && str(p.month) ? { month: str(p.month), stress: str(p.stress) || 'Unknown', lifeStage: str(p.life_stage) || 'Unknown' } : null;
    const row = crm.data?.caseRow;
    const caseRow: CaseInfo | null = row ? { number: label(row, 'CaseNumber'), subject: label(row, 'Subject'), priority: label(row, 'Priority'),
      status: label(row, 'Status'), created: label(row, 'CreatedDate', '') } : null;
    return { change, cushion, profile, caseRow, facts: buildFacts({ change, transfers, cushion, caseRow, profile, names }) };
  }, [dc.data, crm.data, names, payment]);
  const { change, cushion, profile, facts } = derived;

  const heard = stream.heard;
  const streaming = stream.streaming;
  // Busy from the moment a caller line lands until the agent's answer for it is back.
  const assisting = insights.some(item => item.status === 'pending') || callerThoughts.some(thought => !thought.done) || callerSaid.some(line => line.text.trim() && !insights.some(item => item.key === line.key));
  const busy = dc.loading || !!streaming || assisting;
  const state = crm.error ? 'error' : crm.data ? 'live' : 'connecting';
  const whoReady = !!crm.data && !dc.loading;
  const nextKey = LIVE_CALL.lines.find(line => !heard.includes(line.key))?.key;
  const heardText = real ? callerThoughts.map(thought => thought.text) : LIVE_CALL.lines.filter(line => line.role === 'caller' && heard.includes(line.key)).map(line => line.text);

  const requestReply = async (found: Change) => {
    setSuggest('busy');
    const fallback = composeReply(found, first);
    let reply: Reply = { text: fallback, model: false };
    try {
      const config = await loadCenterConfig('retail');
      let timer = 0;
      const timeout = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('Timed out.')), 15000); });
      const result = await Promise.race([generateText({
        task: 'freeform', modelName: config.models.freeform, ...config.params,
        prompt: 'Draft what the banker can say next to the client: 2 to 4 short sentences, first person, US English. Use only the supplied facts. '
          + 'State the new amount, the date it posted, and the prior amount. Say the reason is not in the data and a servicing review will find it. '
          + 'Mention linking this to the open overdraft case. Do not guess a cause (no escrow, taxes, insurance, or interest rate). '
          + 'Do not promise a refund, a fee waiver, or any outcome.',
        context: JSON.stringify({ facts, transcript: heardText }),
      }), timeout]).finally(() => window.clearTimeout(timer));
      if (result.source === 'model' && acceptReply(result.text, found)) reply = { text: result.text.trim(), model: true };
    } catch {
      // Fall back to the deterministic reply.
    }
    setSuggest(reply);
  };

  return <section className="cx-live" data-state={state} aria-label="Live conversation assistant">
    <header className="cx-live-head">
      {real && <img className="cx-fin-mark" src={finMark} alt="Fin" width={28} height={28} />}
      <div className="cx-live-title"><h2>Live call · {caller.name}</h2><small>{real ? 'Live call · Service Cloud Voice' : 'Live call'}</small></div>
      <div>{real?.mode === 'ended' && <small role="status">Call ended</small>} <button type="button" className="text-button" onClick={end}>End call</button></div>
    </header>
    {state === 'connecting' && <p role="status">Connecting the call…</p>}
    {state === 'error' && <SourceNotice source={crm} />}
    {state === 'live' && crm.data && <>
      <div className="cx-transcript" aria-live="polite" aria-label="Live transcript">
        {real ? <>
          {real.notice && <small role="status">{real.notice}</small>}
          {thoughts.map(line => <p key={line.key} className="cx-line" data-complete={line.done ? 'true' : 'false'}>
            <b>{line.role === 'Caller' ? first : 'Sarah'}</b> {line.text}
          </p>)}
        </> : <>
        {LIVE_CALL.lines.map(line => {
          const done = heard.includes(line.key);
          const active = streaming?.key === line.key;
          if (!done && !active) return null;
          const words = line.text.split(/\s+/).filter(Boolean);
          const shown = done ? words.length : wordsShown(line.text, Math.max(0, now - (streaming?.startedAt ?? now)), lineTiming(line.text, streaming?.audioMs, streaming?.wordAt));
          const speaker = line.role === 'caller' ? first : 'Sarah';
          return <p key={line.key} className="cx-line" data-line={line.key} data-role={line.role} data-complete={String(done)}>
            <b>{speaker}</b> {shown === 0 ? `${speaker} is speaking…` : words.slice(0, shown).join(' ')}
          </p>;
        })}
        {nextKey && !streaming && <button type="button" className="text-button" data-listen={nextKey}
          onClick={() => listen(nextKey)}>Play next line</button>}
        </>}
      </div>
      <div className="cx-assist" aria-busy={busy}>
        <ClientCard customer={crm.data.customer} holdings={crm.data.holdings} caseRow={derived.caseRow} profile={profile}
          fallbackName={caller.name} ready={whoReady} />
        <ol className="cx-routes" aria-label="Agentforce topic per line">
          {insights.map(item => <RouteLine key={item.key} item={item} />)}
        </ol>
        {insights.length === 0 && <p className="cx-listening"><span className="cx-listening-dot" aria-hidden="true" />
          {real ? 'Listening · live transcript from Service Cloud Voice' : `Listening for ${first}`}</p>}
        {payment && <>
          <article className="cx-reason">
            <header><h3>What changed</h3><SourceMark kind="dc">Agentforce · Data 360 transactions</SourceMark></header>
            {change ? <>
              <div className="cx-reason-figures">
                <div><small>Now · {shortDay(change.latest.day)}</small><p className="cx-amount">{fmt(change.latest.amount)}</p></div>
                <span className="cx-delta" data-dir={change.delta >= 0 ? 'up' : 'down'}>
                  {change.delta >= 0 ? <TrendingUp size={15} aria-hidden="true" /> : <TrendingDown size={15} aria-hidden="true" />}
                  {change.delta >= 0 ? '+' : '-'}{fmt(Math.abs(change.delta))}</span>
                <div className="cx-reason-before"><small>Before</small><p>{change.delta >= 0 ? 'Up' : 'Down'} from {fmt(change.previousAmount)}</p></div>
              </div>
              <p className="cx-reason-src">Sources: Data 360 transactions on {sourceLabels(change, names)}</p>
              <p className="cx-reason-note"><SearchCheck size={15} aria-hidden="true" /> The cause is not in these transactions. It needs a servicing review.</p>
            </> : <p>No loan payment change found in the last 120 days.</p>}
          </article>
          {facts.length > 0 && <ul className="cx-facts" aria-label="Evidence">
            {facts.map((fact: Fact) => <li key={fact.id} className="cx-fact" data-fact={fact.id} data-source={factSource(fact)}>
              <span className="cx-fact-icon" aria-hidden="true">{FACT_ICON[fact.id]}</span>
              <strong>{fact.title}</strong><span>{fact.value}</span>
              <small><SourceMark kind={factSource(fact)}>{fact.source}</SourceMark> · {fact.date}</small>
              {fact.id === 'case' && fee && <em className="cx-chip">Raised on this call</em>}
            </li>)}
          </ul>}
        </>}
        {fee?.insight?.evidence && <FeeCard evidence={fee.insight.evidence} shownCase={derived.caseRow?.number ?? null} />}
        {access?.insight?.evidence && <AccessCard evidence={access.insight.evidence} />}
        {payment && <>
          <div className="cx-suggest-slot">
            {suggest === 'idle' && <>
              <button type="button" className="primary" data-action="suggest" disabled={!fee || !change || busy} onClick={() => change && void requestReply(change)}>Suggest a reply</button>
              {!fee && <small>Waiting for the client's question</small>}
            </>}
            {suggest === 'busy' && <p role="status">Preparing with Agentforce…</p>}
            {typeof suggest === 'object' && <>
              <article className="cx-suggest" data-ready="true" data-model={suggest.model || undefined}>
                <span className="cx-suggest-icon" aria-hidden="true">{suggest.model ? <Sparkles size={16} /> : <MessageSquareText size={16} />}</span>
                <p>{suggest.text}</p>
                <span className="cx-chip">{suggest.model ? 'Agentforce · generated from the evidence' : 'Template · Agentforce was unavailable'}</span>
                <small>Built from: {change ? builtFrom(change) : 'Data 360 transactions'} {caseNumber && ` · Case ${caseNumber}`}</small>
              </article>
              <div className="cx-next">
                <span className="cx-next-icon" aria-hidden="true"><CalendarClock size={18} /></span>
                <small className="cx-next-kicker">Next step</small>
                <p>Add the payment change to {caseNumber ? `Case ${caseNumber}` : 'a new case'}, and set a follow-up call for {weekdayDay(nextMonday(today))}.</p>
                <button type="button" className="primary" data-action="wrap" onClick={() => setWrapOpen(true)}>
                  {wrap.comment.status === 'written' && wrap.task.status === 'written' ? 'Review after-call updates' : 'End call and wrap up'}</button>
              </div>
            </>}
          </div>
        </>}
      </div>
      {wrapOpen && change && <WrapUp onClose={() => setWrapOpen(false)} change={change} cushion={cushion} caseId={crm.data.caseRow?.Id ?? null}
        ownerId={ownerId} today={today} names={names} wrap={wrap} setWrap={setWrap} caller={caller} />}
    </>}
  </section>;
}

type ItemStatus = 'proposed' | 'writing' | 'written' | 'failed';
const statusText: Record<ItemStatus, string> = { proposed: 'Draft', writing: 'Writing…', written: 'Written', failed: 'Not written' };

type ItemState = { status: ItemStatus; id?: string };
type WrapState = { commentReq: string; taskReq: string; comment: ItemState; task: ItemState };

const sourceLabels = (change: Change, names: Record<string, string>) =>
  [change.latest.fromFa, change.latest.toFa].filter((id): id is string => !!id).map(id => acctLabel(names[id])).join(' and ');
const builtFrom = (change: Change) => {
  const first = change.previousDays[0];
  const last = change.previousDays[change.previousDays.length - 1];
  const pattern = first && last ? `${monthShort(first)}${monthShort(first) === monthShort(last) ? '' : ` to ${monthShort(last)}`} pattern` : 'prior pattern';
  return `${shortDay(change.latest.day)} payment · ${pattern}`;
};

function WrapUp({ onClose, change, cushion, caseId, ownerId, today, names, wrap, setWrap, caller }: {
  onClose: () => void; change: Change; cushion: ReturnType<typeof deriveCushion>; caseId: string | null; ownerId: string; today: string;
  names: Record<string, string>; wrap: WrapState; setWrap: Dispatch<SetStateAction<WrapState>>; caller: Caller;
}) {
  const caseNumber = caller.caseNumber ?? '';
  const navigate = useNavigate();
  const initial = useMemo(() => buildWrapUp({ change, cushion, caseId: caseId ?? '', caseNumber, accountId: caller.accountId, ownerId, today, names, name: firstName(caller.name) }), [change, cushion, caseId, caseNumber, caller, ownerId, today, names]);
  const [commentText, setCommentText] = useState(initial.comment.description);
  const [taskText, setTaskText] = useState(initial.task.description);
  const { commentReq, taskReq, comment, task } = wrap;
  const setComment = (next: ItemState) => setWrap(previous => ({ ...previous, comment: next }));
  const setTask = (next: ItemState) => setWrap(previous => ({ ...previous, task: next }));
  const [errors, setErrors] = useState<string[]>([]);
  const [editing, setEditing] = useState<'comment' | 'task' | null>(null);
  const [busy, setBusy] = useState(false);
  const done = comment.status === 'written' && task.status === 'written';
  const due = initial.task.dueDate;
  const pending = (comment.status === 'written' ? 0 : 1) + (task.status === 'written' ? 0 : 1);

  const write = async () => {
    setBusy(true);
    setEditing(null);
    const failures: string[] = [];
    let unsupported = false;
    if (comment.status !== 'written' && caseId) {
      setComment({ status: 'writing' });
      try {
        const result = await crmWrite({ action: 'caseComment', recordId: caseId, description: commentText, requestId: commentReq });
        setComment({ status: 'written', id: result.id ?? undefined });
      } catch (error) {
        setComment({ status: 'failed' });
        const message = error instanceof Error ? error.message : 'The case comment could not be written.';
        failures.push(message);
        unsupported = /unknown action/i.test(message);
      }
    }
    if (!unsupported && task.status !== 'written') {
      setTask({ status: 'writing' });
      try {
        const result = await crmWrite({ action: 'task', subject: initial.task.subject, description: taskText, whatId: initial.task.whatId,
          ownerId: initial.task.ownerId, dueDate: due, type: 'Call', status: 'Not Started', requestId: taskReq });
        setTask({ status: 'written', id: result.id ?? undefined });
      } catch (error) {
        setTask({ status: 'failed' });
        failures.push(error instanceof Error ? error.message : 'The task could not be written.');
      }
    }
    setErrors(failures);
    setBusy(false);
  };
  const openService = () => navigate(`/client/${caller.accountId}?${new URLSearchParams({ tab: 'engagement', returnTo: '/work?view=desk' })}`);

  const footer = done ? <>
    <span className="cx-proposal-done" role="status">Both updates are in Salesforce</span>
    <button type="button" className="secondary" onClick={onClose}>Close</button>
    <button type="button" className="primary" data-action="open-service" onClick={openService}>Open Service tab</button>
  </> : <>
    <span className="cx-proposal-note">Nothing is written until you submit.</span>
    <button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
    <button type="button" className="primary" data-action="submit" disabled={busy || !caseId} onClick={() => void write()}>
      {busy ? 'Writing…' : pending === 2 ? 'Write 2 updates to Salesforce' : 'Write the remaining update'}
    </button>
  </>;

  const item = (key: 'comment' | 'task', state: ItemState, kind: string, target: string, text: string, setText: (v: string) => void,
    label: string, link: ReactNode, extra?: ReactNode) => {
    const locked = busy || state.status === 'written';
    return <li className="cx-proposal" data-item={key} data-status={state.status}>
      <header>
        <span className="cx-proposal-icon" aria-hidden="true">
          {key === 'comment' ? <MessageSquareText size={20} /> : <PhoneCall size={20} />}</span>
        <span className="cx-proposal-heading">
          <span className="cx-proposal-kind">{kind}</span>
          <strong className="cx-proposal-target">{target}</strong>
        </span>
        <span className="cx-proposal-pill" data-status={state.status}>{state.status === 'written' && <CheckCircle2 size={13} aria-hidden="true" />}{statusText[state.status]}</span>
      </header>
      {extra && <div className="cx-proposal-meta">{extra}</div>}
      {editing === key && !locked
        ? <textarea aria-label={label} rows={Math.min(10, Math.max(3, Math.ceil(text.length / 70)))} value={text} autoFocus onChange={event => setText(event.target.value)} />
        : <p className="cx-proposal-text">{text}</p>}
      <footer>
        {!locked && <button type="button" className="cx-proposal-edit" onClick={() => setEditing(editing === key ? null : key)}>
          {editing === key ? 'Done editing' : 'Edit'}</button>}
        {link}
      </footer>
    </li>;
  };

  return <Modal open onClose={busy ? () => {} : onClose} title="Review after-call updates" subtitle={`${caller.name} · drafted from this call`} size="md" footer={footer}>
    <ul className="cx-proposal-items">
      {item('comment', comment, 'Case comment · internal', `Case ${caseNumber}`, commentText, setCommentText, 'Case comment',
        comment.status === 'written' && caseId ? <RecordLink object="Case" id={caseId} title="Open case" /> : null,
        caseId ? <><span className="cx-meta-chip"><Lock size={13} aria-hidden="true" /> Internal, not shown to the client</span>
          <span className="cx-meta-chip"><Database size={13} aria-hidden="true" /> Data 360 evidence attached</span></>
          : <span className="cx-item-status" role="alert">Case {caseNumber || '(none open)'} is unavailable in this book</span>)}
      {item('task', task, `Task · Call · due ${weekdayDay(due)}, ${due.slice(0, 4)}`, initial.task.subject, taskText, setTaskText, 'Task description',
        task.status === 'written' && task.id ? <RecordLink object="Task" id={task.id} title="Open task" /> : null,
        <><span className="cx-meta-chip"><UserRound size={13} aria-hidden="true" /> {caller.name}</span>
          <span className="cx-meta-chip"><CalendarClock size={13} aria-hidden="true" /> Due {weekdayDay(due)}</span>
          {caseNumber && <span className="cx-meta-chip"><LifeBuoy size={13} aria-hidden="true" /> Case {caseNumber}</span>}</>)}
    </ul>
    {errors.map(message => <p key={message} role="alert" className="cx-proposal-error">{message}</p>)}
  </Modal>;
}
