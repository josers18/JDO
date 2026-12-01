import './retailTriage.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarClock, Check, Cloud, CreditCard, Database, Gauge, LifeBuoy, Link2, Mail, MessageSquare, MessagesSquare, Route, ShieldAlert, Tag, UserRound } from 'lucide-react';
import { Modal } from '@shared/components/Modal';
import { useToast } from '@shared/components/Toast';
import { localIsoDate } from '@shared/data/localDate';
import { lexRecordUrl } from '@shared/data/orgEnv';
import { Choices, date, SourceNotice, useFilters, useSource } from './retailUi';
import {
  NOT_IN_BOOK, readCardTransactions, readEmailOnFile, readInbox, readIntent, readTriageClient, readTriageHistory, routeWrite, ROUTE_QUEUES,
} from './retailTriageData';
import {
  ago, buildRouteInput, classifyIntent, deriveTriage, firstLine, minutesBetween, money2, nextDay, QUEUE_LABELS, shortAccountName, withOverrides,
  type InboxItem, type QueueName, type RoutePriority, type Triage as TriageResult,
} from './retailTriageLogic';

const lenses = [['service', 'Service'], ['commitments', 'Commitments'], ['triage', 'Triage']] as const;
const channels = { email: ['Email', Mail], sms: ['Text', MessageSquare], chat: ['Chat', MessagesSquare] } as const;
const queueChoices: readonly QueueName[] = [ROUTE_QUEUES.backOffice, ROUTE_QUEUES.general];
const priorityChoices: readonly RoutePriority[] = ['High', 'Medium'];

// Same source palette as the live-call panel: Data 360 teal, Salesforce blue, the client's own email in the accent color.
type SourceKind = 'dc' | 'crm' | 'email';
const sourceKind = (source: string): SourceKind => source.startsWith('Data 360') ? 'dc' : source.startsWith('Salesforce') ? 'crm' : 'email';
const SOURCE_ICON: Record<SourceKind, ReactNode> = {
  dc: <Database size={12} aria-hidden="true" />, crm: <Cloud size={12} aria-hidden="true" />, email: <Mail size={12} aria-hidden="true" />,
};
function SourceMark({ source, kind = sourceKind(source) }: { source: string; kind?: SourceKind }) {
  return <small className="tr-source" data-source={kind}>{SOURCE_ICON[kind]}{source}</small>;
}
const reasonIcon = (r: { label: string; source: string }) => r.label === 'Prior fraud alert' ? <ShieldAlert size={16} aria-hidden="true" />
  : r.source.startsWith('Data 360') ? <CreditCard size={16} aria-hidden="true" />
  : r.source === 'Salesforce Case' ? <LifeBuoy size={16} aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />;
function ContextRow({ id, kind, icon, rec, match, children }: { id: string; kind: SourceKind; icon: ReactNode; rec?: string; match?: boolean; children: ReactNode }) {
  return <li data-context={id} data-source={kind} data-rec={rec} className={match ? 'tr-match' : undefined}>
    <span className="tr-ctx-icon" aria-hidden="true">{icon}</span><div className="tr-ctx-body">{children}</div></li>;
}

type Loadable<T> = { data: T | null; loading: boolean; error: string | null; retry: () => void };

function RowState<T>({ source, children }: { source: Loadable<T>; children: (data: T) => ReactNode }) {
  if (source.loading) return <>Loading…</>;
  if (source.error || source.data == null) return <><span role="alert">Unavailable.</span> <button type="button" className="text-button" onClick={source.retry}>Retry</button></>;
  return <>{children(source.data)}</>;
}

export default function Triage({ ownerId }: { ownerId: string }) {
  const { params, update } = useFilters();
  const inbox = useSource(`triage-inbox:${ownerId}`, () => readInbox(ownerId));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const items = inbox.data ?? [];
  const selected = items.find(item => item.id === params.get('request') && item.kind === 'email');
  const open = (item: InboxItem) => item.kind === 'case'
    ? update({ lens: 'service', record: `Case:${item.id}`, request: null })
    : update({ request: item.id });
  return <section className="tr-desk" data-persona-scene="retail-triage">
    <aside className="tr-aside">
      <div className="ps-section-title"><h2>Incoming requests</h2><p>Not routed yet · newest first</p></div>
      <Choices className="ps-switches" label="Retail work queue" items={lenses} selected="triage"
        update={value => update({ lens: value, record: null, step: null, cursor: null, request: null })} />
      <SourceNotice source={inbox} empty={!items.length} />
      {items.length > 0 && <ul className="tr-inbox" aria-label="Incoming requests" data-rec="inbox">
        {items.map(item => {
          const [name, Icon] = channels[item.channel];
          return <li key={item.id}>
            <button type="button" data-request={item.id} data-channel={item.channel} data-client={item.clientName}
              aria-pressed={selected?.id === item.id} onClick={() => open(item)}>
              <span className="tr-channel" aria-label={name}><Icon aria-hidden /></span>
              <strong>{item.clientName}</strong>
              <span className="tr-first">{firstLine(item.body || item.subject)}</span>
              <small className="tr-age">{ago(minutesBetween(item.arrivedAt, new Date(now).toISOString()))}</small>
              <span className="tr-chip" data-status={item.routed ? 'routed' : 'open'}>{item.routed ? 'Routed' : 'Not routed'}</span>
            </button>
          </li>;
        })}
      </ul>}
    </aside>
    {selected
      ? <TriageWork key={selected.id} item={selected} ownerId={ownerId} now={now} refreshInbox={inbox.retry} />
      : <div className="tr-empty"><p>Choose a request to read it with Agentforce.</p></div>}
  </section>;
}

function TriageWork({ item, ownerId, now, refreshInbox }: { item: InboxItem; ownerId: string; now: number; refreshInbox: () => void }) {
  const [reviewing, setReviewing] = useState(false);
  const [reading, setReading] = useState(false);
  const client = useSource(`triage-client:${ownerId}:${item.clientId}`, () => readTriageClient(ownerId, item.clientId));
  const onFile = useSource(`triage-dc:${ownerId}:${item.id}`, () => readEmailOnFile(ownerId, item.clientId, item.fromAddress));
  const txns = useSource(`triage-txn:${ownerId}:${item.id}`, () => readCardTransactions(ownerId, item.clientId, item.arrivedAt));
  const history = useSource(`triage-history:${ownerId}:${item.clientId}`, () => readTriageHistory(ownerId, item.clientId));
  const model = useSource(`triage-model:${item.id}`, () => readIntent(item.subject, item.body));
  const settled = !client.loading && !onFile.loading && !txns.loading && !history.loading && !model.loading;
  const outside = client.error === NOT_IN_BOOK;
  const failed = !!history.error || !!txns.error;
  const state = !reading ? 'idle' : outside || failed ? 'error' : settled ? 'ready' : 'reading';
  const source = model.data?.source ?? 'rules';
  const triage = state === 'ready' ? deriveTriage({
    intent: model.data?.intent ?? classifyIntent(`${item.subject}\n${item.body}`), summary: model.data?.summary ?? '',
    body: item.body, arrivedAt: item.arrivedAt, txns: txns.data ?? [], tasks: history.data?.tasks ?? [], cases: history.data?.cases ?? [],
    email: { id: item.id, date: item.arrivedAt },
  }) : null;
  const iso = new Date(now).toISOString();
  const match = triage?.match ?? null;
  const fraud = history.data?.tasks.find(task => task.subject === triage?.reasons.find(r => r.label === 'Prior fraud alert')?.detail);
  const account = match && client.data?.holdings.find(h => h.id.slice(0, 15) === match.txn.accountId.slice(0, 15));
  const dispute = triage?.route.linkCase ?? history.data?.cases.find(c => !c.closed && /dispute|fraud|unauthori/i.test(c.subject));
  const routedAfter = item.routed ? minutesBetween(item.arrivedAt, item.routed.createdAt) : null;

  return <div className="tr-work">
    <section className="tr-request" data-rec="request" aria-label="Request">
      <header><Mail aria-hidden /><h2>{item.subject}</h2>
        <p>{[item.fromName, item.fromAddress, ago(minutesBetween(item.arrivedAt, iso))].filter(Boolean).join(' · ')}</p></header>
      <div className="tr-request-body">{item.body.split(/\r?\n/).filter(line => line.trim()).map((line, index) => <p key={index}>{line}</p>)}</div>
      {item.routed && <p className="tr-routed" data-rec="routed" role="status"><Check aria-hidden /> Routed to {item.routed.queue} · {item.routed.priority}{' '}
        <a className="tr-open" data-source="crm" href={lexRecordUrl('Case', item.routed.caseId)} target="_blank" rel="noreferrer">Open Case {item.routed.caseNumber}</a>
        {routedAfter != null && <span>{routedAfter} min from email to route</span>}</p>}
    </section>

    <section className="tr-card" data-rec="triage" data-triage={state} data-source={source === 'model' ? 'model' : 'rules'} aria-busy={state === 'reading'}>
      <h2>Agentforce triage</h2>
      {state === 'idle' && <><p className="tr-reading">Agentforce hasn't read this request yet.</p>
        <button type="button" className="primary" data-action="read" onClick={() => setReading(true)}>Read with Agentforce</button></>}
      {state === 'reading' && <p className="tr-reading" role="status">Agentforce is reading…</p>}
      {state === 'error' && (outside
        ? <p role="alert">This request isn't linked to a client in your book.</p>
        : <p role="alert">Agentforce couldn't load the history it needs. <button type="button" className="text-button" onClick={() => { history.retry(); txns.retry(); }}>Retry</button></p>)}
      {triage && <>
        <p className="tr-caption">{source === 'model' ? 'Agentforce · read from the email' : 'Agentforce triage rules · model unavailable'}</p>
        <div data-field="intent"><span><Tag size={14} aria-hidden="true" />Intent</span><strong>{triage.intent}</strong><p>{triage.summary}</p></div>
        <div data-field="urgency" data-level={triage.urgency}><span><Gauge size={14} aria-hidden="true" />Urgency</span><strong>{triage.urgency === 'High' ? 'Urgent · High' : 'Medium'}</strong>
          <ul>{triage.urgencyWhy.map(why => <li key={why}>{why}</li>)}</ul></div>
        <div data-field="route"><span><Route size={14} aria-hidden="true" />Suggested route</span><strong>{triage.route.queueLabel} · {triage.route.priority} priority</strong>
          <p>Type {triage.route.typeLabel}{triage.route.linkCase && ` · links Case ${triage.route.linkCase.number}`}</p></div>
        <ul data-field="reasons" aria-label="Reasons">{triage.reasons.map(r => <li key={r.label} data-reason={r.label} data-source={sourceKind(r.source)}>
          <span className="tr-ctx-icon" aria-hidden="true">{reasonIcon(r)}</span>
          <div className="tr-ctx-body"><strong>{r.label}</strong> <span>{r.detail}</span> <SourceMark source={`${r.source} · ${date(r.date)}`} kind={sourceKind(r.source)} /></div></li>)}</ul>
        {!item.routed && <button type="button" className="primary" data-action="route" onClick={() => setReviewing(true)}>Review route</button>}
      </>}
    </section>

    <section className="tr-context" data-rec="context" aria-label="Connected context">
      <h2>Connected context</h2>
      <ul>
        <ContextRow id="profile" kind="crm" icon={<UserRound size={16} />}><RowState source={client}>{profile => <>
          {profile.name} · <b>{profile.segment}</b> · {profile.category} · {profile.owner ? `${profile.owner}'s book` : 'Your book'}
          {profile.holdings.length > 0 && ` · ${profile.holdings.map(h => h.name).join(', ')}`}{' '}
          <span className="tr-marks"><SourceMark source="Salesforce profile" />{onFile.data && <SourceMark source="Data 360 email on file" />}</span></>}</RowState></ContextRow>
        <ContextRow id="txn" rec="txn" kind="dc" match={!!match} icon={<CreditCard size={16} />}><RowState source={txns}>{() => match
          ? <><b>{money2(match.txn.amount)}</b> on {date(match.txn.date)} · {match.txn.merchant}{account ? ` · ${shortAccountName(account.name)}` : ''}{' '}
            {match.largestThisWeek && <small className="tr-note">Largest this week · {match.others.count} others {money2(match.others.min)}–{money2(match.others.max)}</small>}{' '}
            <SourceMark source="Data 360 · card transactions" /></>
          : 'No card charge matched in the week before the email.'}</RowState></ContextRow>
      </ul>
      <div className="tr-history" data-rec="history"><h3>History</h3><ul>
        <ContextRow id="fraud" kind="crm" icon={<ShieldAlert size={16} />}><RowState source={history}>{() => fraud
          ? <>{fraud.subject} · {date(fraud.date)} · {fraud.status} <SourceMark source="Salesforce Task" /></>
          : 'No earlier fraud alert on file.'}</RowState></ContextRow>
        <ContextRow id="case" kind="crm" icon={<LifeBuoy size={16} />}><RowState source={history}>{() => dispute
          ? <>Case {dispute.number} · {dispute.subject} · open in {dispute.owner} since {date(dispute.createdAt)}{' '}
            <SourceMark source={`Salesforce Case · ${dispute.origin} · ${dispute.priority}`} /></>
          : 'No open dispute case on file.'}</RowState></ContextRow>
      </ul></div>
    </section>
    {reviewing && triage && <RouteReview item={item} triage={triage} ownerId={ownerId} ownerName={client.data?.owner || 'You'} arrivedAfter={ago(minutesBetween(item.arrivedAt, iso))}
      clientName={client.data?.name ?? item.clientName} close={() => setReviewing(false)} refreshInbox={refreshInbox} />}
  </div>;
}

function RouteReview({ item, triage, ownerId, ownerName, clientName, arrivedAfter, close, refreshInbox }: {
  item: InboxItem; triage: TriageResult; ownerId: string; ownerName: string; clientName: string; arrivedAfter: string; close: () => void; refreshInbox: () => void;
}) {
  const { toast } = useToast();
  const [queue, setQueue] = useState<QueueName>(triage.route.queue);
  const [priority, setPriority] = useState<RoutePriority>(triage.route.priority);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const locked = useRef(false);
  const final = withOverrides(triage, queue, priority);
  const today = localIsoDate();
  const input = buildRouteInput(final, item, ownerId, today, requestId);
  async function send() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      await routeWrite(input);
      toast(`Routed to ${final.route.queueLabel}`, input.subject);
      close();
      refreshInbox();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Routing failed.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const linked = final.route.linkCase;
  return <Modal open onClose={busy ? () => undefined : close} title="Review route" subtitle={`${clientName} · nothing is written until you submit`}
    icon={<Route size={18} aria-hidden="true" />} tone="accent" wide
    footer={<><button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" data-action="submit" className="primary" disabled={busy}
      onClick={() => void send()}>{busy ? 'Routing…' : `Route to ${final.route.queueLabel}`}</button></>}>
    <div className="tr-review">
      <ul className="tr-review-items">
        <li className="tr-review-item" data-item="case">
          <header><span className="tr-review-icon" aria-hidden="true"><LifeBuoy size={20} /></span>
            <span className="tr-review-heading"><span className="tr-review-kind">New case · {final.route.queueLabel} queue</span><strong>{input.subject}</strong></span>
            <span className="tr-review-pill" data-level={priority}>{priority} priority</span></header>
          <div className="tr-review-meta">
            <span className="tr-meta-chip"><Tag size={13} aria-hidden="true" />{final.route.typeLabel}{final.route.reason && ` · ${final.route.reason}`}</span>
            <span className="tr-meta-chip"><Route size={13} aria-hidden="true" />Queue {final.route.queueLabel}</span>
            <span className="tr-meta-chip"><Mail size={13} aria-hidden="true" />Email from {item.fromName || clientName} · {arrivedAfter}</span>
            {linked && <span className="tr-meta-chip"><Link2 size={13} aria-hidden="true" />Links Case {linked.number} · open in {linked.owner}</span>}
          </div>
          {final.route.recordType && <SourceMark source="Salesforce record type: Transaction Dispute" kind="crm" />}
          {linked && <footer><a className="tr-open" data-source="crm" href={lexRecordUrl('Case', linked.id)} target="_blank" rel="noreferrer">Open Case {linked.number}</a></footer>}
        </li>
        <li className="tr-review-item" data-item="task">
          <header><span className="tr-review-icon" aria-hidden="true"><CalendarClock size={20} /></span>
            <span className="tr-review-heading"><span className="tr-review-kind">Follow-up task</span><strong>{ownerName} owns the follow-up</strong></span></header>
          <div className="tr-review-meta">
            <span className="tr-meta-chip"><UserRound size={13} aria-hidden="true" />{ownerName}</span>
            <span className="tr-meta-chip"><CalendarClock size={13} aria-hidden="true" />Due {date(nextDay(today))}</span>
          </div>
        </li>
      </ul>
      <div className="tr-review-controls"><label>Priority <select value={priority} disabled={busy} onChange={event => setPriority(priorityChoices.find(p => p === event.target.value) ?? priority)}>
        {priorityChoices.map(p => <option key={p} value={p}>{p}</option>)}</select></label>
      <label>Queue <select value={queue} disabled={busy} onChange={event => setQueue(queueChoices.find(q => q === event.target.value) ?? queue)}>
        {queueChoices.map(q => <option key={q} value={q}>{QUEUE_LABELS[q]}</option>)}</select></label></div>
      {error && <p role="alert">{error}</p>}
    </div>
  </Modal>;
}
