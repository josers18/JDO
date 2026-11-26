import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useNavigate } from 'react-router';
import { PhoneIncoming } from 'lucide-react';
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
  acceptReply, acctLabel, buildFacts, buildWrapUp, composeReply, deriveChange, deriveCushion, fmt, LIVE_CALL, monthShort, nextMonday, pairTransfers, shortDay, STREAM,
  toTxn, weekdayDay, wordsShown, type CaseInfo, type Change, type Fact, type LineKey, type Profile, type Txn,
} from './retailLiveAssistLogic';
import type { DeskMode, VoiceLine } from './voiceDesk';
import './retailLiveAssist.css';

const CALLER = 'Joshua U James';
const str = (value: unknown) => typeof value === 'string' ? value : '';
const isLineKey = (value: unknown): value is LineKey => LIVE_CALL.lines.some(line => line.key === value);

const balance = (row: Row) => {
  const value = numeric(field(row, 'FinServ__Balance__c'));
  return value == null ? '—' : fmt(value);
};

const readCustomer = async (ownerId: string) => {
  const book = await readBook('Account', ownerId, { record: LIVE_CALL.accountId, count: 1 });
  const customer = book.rows[0];
  if (!customer) throw new Error('Joshua James is not in this book.');
  return customer;
};

async function readLiveCrm(ownerId: string) {
  const customer = await readCustomer(ownerId);
  const [holdings, cases] = await Promise.all([readCustomerHoldings(customer), readCustomerCrm('Case', ownerId, customer, 40)]);
  return { customer, holdings: holdings.rows, caseRow: cases.rows.find(row => label(row, 'CaseNumber') === LIVE_CALL.caseNumber) ?? null };
}

async function readLiveDataCloud(ownerId: string) {
  const id = LIVE_CALL.accountId;
  if (!accountId.test(id)) throw new Error('The relationship could not be verified.');
  const [txns, profile] = await Promise.all([
    queryDataCloudForBook<Row>(filter => `
      SELECT CAST(ssot__TransactionDate__c AS VARCHAR) dt, ssot__FinancialAccountID__c fa,
             ssot__FinancialAccountTransactionType__c typ, ssot__Description__c descr,
             ssot__FinancialTransactionCategory__c cat, ssot__TransactionAmount__c amt
      FROM ssot__FinancialAccountTransaction__dlm
      WHERE SFAccountID__c = '${id}' AND SFAccountID__c ${filter}
        AND (ssot__Description__c = 'Loan Payment' OR ssot__FinancialTransactionCategory__c = 'Paycheck')
        AND ssot__TransactionDate__c >= current_date - INTERVAL '120' DAY
      ORDER BY ssot__TransactionDate__c ASC LIMIT 40`, ownerId, 40, true),
    queryDataCloudForBook<Row>(filter => `
      SELECT CAST(profile_month__c AS VARCHAR) month, financial_stress_indicator__c stress, life_stage__c life_stage
      FROM BT_Claritas_Demographics__dlm
      WHERE account_id__c = '${id}' AND account_id__c ${filter}
      ORDER BY profile_month__c DESC LIMIT 1`, ownerId, 1, true),
  ]);
  return { txns: txns.rows, profile: profile.rows[0] };
}


export type RealCall = { mode: DeskMode; lines: VoiceLine[]; notice: string };

export function LiveCallBanner({ ownerId, answer, mode = 'scripted', answerVoice }: {
  ownerId: string; answer: () => void; mode?: DeskMode; answerVoice?: () => Promise<void>;
}) {
  const source = useSource(`live-call:banner:${ownerId}`, () => readCustomer(ownerId));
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
    <strong>{noConsole ? 'Open the Service Console to take calls' : `Incoming call · ${CALLER}`}</strong>
    <button type="button" className="primary" data-action="call" disabled={noConsole} onClick={() => void onAnswer()}>Answer call</button>
    {failed && <small role="alert">The call could not be answered. Try again.</small>}
  </div>;
}

type Stream = { heard: LineKey[]; streaming: { key: LineKey; startedAt: number } | null; thinking: boolean };
type Reply = { text: string; model: boolean };

export function LiveAssist({ ownerId, end, real }: { ownerId: string; end: () => void; real?: RealCall }) {
  const crm = useSource(`live-call:crm:${ownerId}`, () => readLiveCrm(ownerId));
  const dc = useSource(`live-call:dc:${ownerId}`, () => readLiveDataCloud(ownerId));
  const [today] = useState(() => localIsoDate());
  const [stream, setStream] = useState<Stream>({ heard: [], streaming: null, thinking: false });
  const [now, setNow] = useState(0);
  const [suggest, setSuggest] = useState<'idle' | 'busy' | Reply>('idle');
  const [wrapOpen, setWrapOpen] = useState(false);
  const [wrap, setWrap] = useState<WrapState>(() => ({ commentReq: crypto.randomUUID(), taskReq: crypto.randomUUID(), comment: { status: 'proposed' }, task: { status: 'proposed' } }));

  const listen = (key: LineKey) => {
    if (real) return;
    const startedAt = Date.now();
    setNow(startedAt);
    setStream(previous => {
      const index = LIVE_CALL.lines.findIndex(line => line.key === key);
      if (previous.heard.includes(key) || previous.streaming || previous.thinking) return previous;
      if (index > 0 && !previous.heard.includes(LIVE_CALL.lines[index - 1].key)) return previous;
      return { ...previous, streaming: { key, startedAt } };
    });
  };
  useEffect(() => {
    const onListen = (event: Event) => {
      if (event instanceof CustomEvent && isLineKey(event.detail)) listen(event.detail);
    };
    window.addEventListener('cx:listen', onListen);
    return () => window.removeEventListener('cx:listen', onListen);
  }, []);

  const streamingKey = stream.streaming?.key;
  const startedAt = stream.streaming?.startedAt ?? 0;
  useEffect(() => {
    if (!streamingKey) return;
    const text = LIVE_CALL.lines.find(line => line.key === streamingKey)?.text ?? '';
    const total = text.split(/\s+/).filter(Boolean).length;
    const timer = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (wordsShown(text, at - startedAt) >= total) {
        window.clearInterval(timer);
        setStream(previous => previous.streaming?.key === streamingKey
          ? { heard: [...previous.heard, streamingKey], streaming: null, thinking: true } : previous);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [streamingKey, startedAt]);
  useEffect(() => {
    if (!stream.thinking) return;
    const timer = window.setTimeout(() => setStream(previous => ({ ...previous, thinking: false })), STREAM.thinkMs);
    return () => window.clearTimeout(timer);
  }, [stream.thinking]);

  const names = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of crm.data?.holdings ?? []) map[row.Id] = label(row, 'Name', '');
    return map;
  }, [crm.data]);
  const derived = useMemo(() => {
    const txns = (dc.data?.txns ?? []).map(toTxn).filter((txn): txn is Txn => txn !== null);
    const transfers = pairTransfers(txns);
    const change = deriveChange(transfers);
    const cushion = change ? deriveCushion(txns, change.latest.amount) : null;
    const p = dc.data?.profile;
    const profile: Profile | null = p && str(p.month) ? { month: str(p.month), stress: str(p.stress) || 'Unknown', lifeStage: str(p.life_stage) || 'Unknown' } : null;
    const row = crm.data?.caseRow;
    const caseRow: CaseInfo | null = row ? { number: label(row, 'CaseNumber'), subject: label(row, 'Subject'), priority: label(row, 'Priority'),
      status: label(row, 'Status'), created: label(row, 'CreatedDate', '') } : null;
    return { change, cushion, profile, caseRow, facts: buildFacts({ change, transfers, cushion, caseRow, profile, names }) };
  }, [dc.data, crm.data, names]);
  const { change, cushion, profile, facts } = derived;

  const callerLines = real ? real.lines.filter(line => line.role === 'Caller') : [];
  const heard = stream.heard;
  const streaming = stream.streaming;
  const q1 = real ? callerLines.length >= 1 : heard.includes('q1');
  const q2 = real ? callerLines.length >= 2 : heard.includes('q2');
  const firstThink = !real && stream.thinking && heard.length === 1;
  const busy = dc.loading || !!streaming || stream.thinking;
  const state = crm.error ? 'error' : crm.data ? 'live' : 'connecting';
  const whoReady = !!crm.data && !dc.loading;
  const nextKey = LIVE_CALL.lines.find(line => !heard.includes(line.key))?.key;
  const heardText = real ? callerLines.map(line => line.text) : LIVE_CALL.lines.filter(line => heard.includes(line.key)).map(line => line.text);

  const requestReply = async (found: Change) => {
    setSuggest('busy');
    const fallback = composeReply(found);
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
      <div><h2>Live call · {CALLER}</h2><small>{real ? 'Live call' : 'Recording-safe simulation'}</small></div>
      <div>{real?.mode === 'ended' && <small role="status">Call ended</small>} <button type="button" className="text-button" onClick={end}>End call</button></div>
    </header>
    {state === 'connecting' && <p role="status">Connecting the call…</p>}
    {state === 'error' && <SourceNotice source={crm} />}
    {state === 'live' && crm.data && <>
      <div className="cx-transcript" aria-live="polite" aria-label="Live transcript">
        {real ? <>
          {real.notice && <small role="status">{real.notice}</small>}
          {real.lines.filter(line => line.role !== 'Other').map(line => <p key={line.id} className="cx-line" data-complete="true">
            <b>{line.role === 'Caller' ? 'Joshua' : 'Sarah'}</b> {line.text}
          </p>)}
        </> : <>
        {LIVE_CALL.lines.map(line => {
          const done = heard.includes(line.key);
          const active = streaming?.key === line.key;
          if (!done && !active) return null;
          const words = line.text.split(/\s+/).filter(Boolean);
          const shown = done ? words.length : wordsShown(line.text, Math.max(0, now - (streaming?.startedAt ?? now)));
          return <p key={line.key} className="cx-line" data-line={line.key} data-complete={String(done)}>
            <b>Joshua</b> {shown === 0 ? 'Joshua is speaking…' : words.slice(0, shown).join(' ')}
          </p>;
        })}
        {nextKey && !streaming && <button type="button" className="text-button" data-listen={nextKey} disabled={stream.thinking}
          onClick={() => listen(nextKey)}>Play caller line</button>}
        </>}
      </div>
      <div className="cx-assist" aria-busy={busy}>
        <article className="cx-who" data-ready={whoReady || undefined}>
          <span className="cx-avatar" aria-hidden="true">{initials(label(crm.data.customer, 'Name', CALLER))}</span>
          <div>
            <h3>{label(crm.data.customer, 'Name', CALLER)}</h3>
            <ul>{crm.data.holdings.map(row => <li key={row.Id}>{label(row, 'Name')} · {label(row, 'FinServ__FinancialAccountType__c')} · {balance(row)}</li>)}</ul>
            {whoReady && <p className="cx-profile-badge">{profile
              ? `Data 360 profile · ${date(profile.month)} · Financial stress ${profile.stress} · ${profile.lifeStage}` : 'Data 360 profile unavailable'}</p>}
          </div>
        </article>
        {!q1 && <p className="cx-listening">Agentforce is listening.</p>}
        {q1 && !firstThink && <>
          <article className="cx-reason">
            <header><h3>What changed</h3><span className="cx-chip">Agentforce · from Data 360 transactions</span></header>
            {change ? <>
              <p className="cx-amount">{fmt(change.latest.amount)} · {shortDay(change.latest.day)}</p>
              <p>{change.delta >= 0 ? 'Up' : 'Down'} from {fmt(change.previousAmount)} · {change.delta >= 0 ? '+' : '-'}{fmt(Math.abs(change.delta))}</p>
              <p>Sources: Data 360 transactions on {sourceLabels(change, names)}</p>
              <p>Agentforce does not see the cause in the data. It needs a servicing review.</p>
            </> : dc.loading ? <p role="status">Checking Data 360 transactions…</p> : dc.error ? <SourceNotice source={dc} /> : <p>No loan payment change found in the last 120 days.</p>}
          </article>
          {facts.length > 0 && <ul className="cx-facts" aria-label="Evidence">
            {facts.map((fact: Fact) => <li key={fact.id} className="cx-fact" data-fact={fact.id}>
              <strong>{fact.title}</strong><span>{fact.value}</span>
              <small>{fact.source} · {fact.date}</small>
              {fact.id === 'case' && q2 && <em className="cx-chip">Raised on this call</em>}
            </li>)}
          </ul>}
          <div className="cx-suggest-slot">
            {suggest === 'idle' && <>
              <button type="button" className="primary" data-action="suggest" disabled={!q2 || !change || busy} onClick={() => change && void requestReply(change)}>Suggest a reply</button>
              {!q2 && <small>Waiting for the client's question</small>}
            </>}
            {suggest === 'busy' && <p role="status">Preparing with Agentforce…</p>}
            {typeof suggest === 'object' && <>
              <article className="cx-suggest" data-ready="true">
                <p>{suggest.text}</p>
                <span className="cx-chip">{suggest.model ? 'Agentforce · generated from the evidence' : 'Agentforce · composed from the evidence'}</span>
                <small>Built from: {change ? builtFrom(change) : 'Data 360 transactions'} · Case {LIVE_CALL.caseNumber}</small>
              </article>
              <div className="cx-next">
                <p>Next step · Add the payment change to Case {LIVE_CALL.caseNumber}, and set a follow-up call for {weekdayDay(nextMonday(today))}.</p>
                <p>Say it in your own words.</p>
                <button type="button" className="primary" data-action="wrap" onClick={() => setWrapOpen(true)}>
                  {wrap.comment.status === 'written' && wrap.task.status === 'written' ? 'Review after-call updates' : 'End call and wrap up'}</button>
              </div>
            </>}
          </div>
        </>}
      </div>
      {wrapOpen && change && <WrapUp onClose={() => setWrapOpen(false)} change={change} cushion={cushion} caseId={crm.data.caseRow?.Id ?? null}
        ownerId={ownerId} today={today} names={names} wrap={wrap} setWrap={setWrap} />}
    </>}
  </section>;
}

type ItemStatus = 'proposed' | 'writing' | 'written' | 'failed';
const statusText: Record<ItemStatus, string> = { proposed: 'Proposed · not written yet', writing: 'Writing…', written: 'Written to Salesforce', failed: 'Not written' };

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

function WrapUp({ onClose, change, cushion, caseId, ownerId, today, names, wrap, setWrap }: {
  onClose: () => void; change: Change; cushion: ReturnType<typeof deriveCushion>; caseId: string | null; ownerId: string; today: string;
  names: Record<string, string>; wrap: WrapState; setWrap: Dispatch<SetStateAction<WrapState>>;
}) {
  const navigate = useNavigate();
  const initial = useMemo(() => buildWrapUp({ change, cushion, caseId: caseId ?? '', accountId: LIVE_CALL.accountId, ownerId, today, names }), [change, cushion, caseId, ownerId, today, names]);
  const [commentText, setCommentText] = useState(initial.comment.description);
  const [taskText, setTaskText] = useState(initial.task.description);
  const { commentReq, taskReq, comment, task } = wrap;
  const setComment = (next: ItemState) => setWrap(previous => ({ ...previous, comment: next }));
  const setTask = (next: ItemState) => setWrap(previous => ({ ...previous, task: next }));
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const done = comment.status === 'written' && task.status === 'written';
  const due = initial.task.dueDate;

  const write = async () => {
    setBusy(true);
    setConfirm(false);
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
  const openService = () => navigate(`/client/${LIVE_CALL.accountId}?${new URLSearchParams({ tab: 'engagement', returnTo: '/work?view=desk' })}`);

  const footer = done ? <>
    <button type="button" className="secondary" onClick={onClose}>Close</button>
    <button type="button" className="primary" data-action="open-service" onClick={openService}>Open Service tab</button>
  </> : <>
    <button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
    <button type="button" className="primary" data-action="submit" data-confirm={confirm || undefined} disabled={busy || !caseId}
      onClick={() => confirm ? void write() : setConfirm(true)}>
      {busy ? 'Writing…' : confirm ? 'Confirm Salesforce submission' : 'Submit to Salesforce'}
    </button>
  </>;

  return <Modal open onClose={busy ? () => {} : onClose} title="Review after-call updates" size="md" footer={footer}>
    <ul className="cx-proposal-items">
      <li data-item="comment" data-status={comment.status}>
        <strong>Comment on Case {LIVE_CALL.caseNumber} · internal</strong>
        <textarea aria-label="Case comment" rows={6} value={commentText} disabled={confirm || busy || comment.status === 'written'} onChange={event => setCommentText(event.target.value)} />
        {caseId ? <span className="cx-item-status">{statusText[comment.status]}{comment.status === 'written' && caseId && <> <RecordLink object="Case" id={caseId} title="Open case" /></>}</span>
          : <span className="cx-item-status" role="alert">Case {LIVE_CALL.caseNumber} is unavailable in this book</span>}
      </li>
      <li data-item="task" data-status={task.status}>
        <strong>Task on {CALLER} · Call · due {weekdayDay(due)}, {due.slice(0, 4)}</strong>
        <span>{initial.task.subject}</span>
        <textarea aria-label="Task description" rows={3} value={taskText} disabled={confirm || busy || task.status === 'written'} onChange={event => setTaskText(event.target.value)} />
        <span className="cx-item-status">{statusText[task.status]}{task.status === 'written' && task.id && <> <RecordLink object="Task" id={task.id} title="Open task" /></>}</span>
      </li>
    </ul>
    {confirm && !busy && <p role="status">Nothing is written until you confirm. Click again to write both updates.</p>}
    {errors.map(message => <p key={message} role="alert">{message}</p>)}
  </Modal>;
}
