import './retailTriage.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AtSign, Banknote, CalendarClock, Check, CheckCircle2, Clock3, Cloud, CreditCard, Database, Inbox, Landmark, LifeBuoy, Link2, ListChecks, Mail, MessageSquare, MessagesSquare, Phone, Receipt, Route, ShieldAlert, Sparkles, Star, Tag, UserRound, WalletCards } from 'lucide-react';
import { Modal } from '@shared/components/Modal';
import { localIsoDate } from '@shared/data/localDate';
import { Choices, date, SourceNotice, useFilters, useSource } from './retailUi';
import {
  NOT_IN_BOOK, readCardTransactions, readCards, readContact, readDeposits, readEmailOnFile, readFees, readFinAccounts, readInbox, readIntent,
  readQueueStats, readTriageClient, readTriageHistory, routeWrite, ROUTE_QUEUES,
} from './retailTriageData';
import {
  ago, buildRouteInput, classifyIntent, deriveTriage, firstLine, minutesBetween, planSources, QUEUE_LABELS, SOURCE_INFO, withOverrides,
  type ContextCard, type Evidence, type InboxItem, type QueueName, type RoutePriority, type SourceName, type Triage as TriageResult,
} from './retailTriageLogic';

const lenses = [['service', 'Service'], ['commitments', 'Commitments'], ['triage', 'Triage']] as const;
const channels = { email: ['Email', Mail], sms: ['Text', MessageSquare], chat: ['Chat', MessagesSquare] } as const;
const queueChoices: readonly QueueName[] = [ROUTE_QUEUES.backOffice, ROUTE_QUEUES.billing, ROUTE_QUEUES.tier1, ROUTE_QUEUES.general];
const priorityChoices: readonly RoutePriority[] = ['High', 'Medium', 'Low'];

// Same source palette as the live-call panel: Data 360 teal, Salesforce blue, the client's own email in the accent color.
type SourceKind = ContextCard['kind'];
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
function ContextRow({ id, kind, icon, title, rec, match, children }: { id: string; kind: SourceKind; icon: ReactNode; title: string; rec?: string; match?: boolean; children: ReactNode }) {
  return <li data-context={id} data-source={kind} data-rec={rec} className={match ? 'tr-fact tr-match' : 'tr-fact'}>
    <span className="tr-ctx-icon" aria-hidden="true">{icon}</span><div className="tr-ctx-body"><strong>{title}</strong>{children}</div></li>;
}

type Loadable<T> = { data: T | null; loading: boolean; error: string | null; retry: () => void };

function RowState<T>({ source, children }: { source: Loadable<T>; children: (data: T) => ReactNode }) {
  if (source.loading) return <>Loading…</>;
  if (source.error || source.data == null) return <><span role="alert">Unavailable.</span> <button type="button" className="text-button" onClick={source.retry}>Retry</button></>;
  return <span className="tr-in">{children(source.data)}</span>;
}

// Each step ticks when its own call answers (the model, the Salesforce history query, the Data 360 query), in the
// order they really finish. Once all are done the checklist holds for a beat before the card fills in.
const HOLD_MS = 600;
function useHeld(active: boolean) {
  const [held, setHeld] = useState(false);
  if (!active && held) setHeld(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setHeld(true), HOLD_MS);
    return () => clearTimeout(timer);
  }, [active]);
  return active && held;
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
  const waiting = items.filter(item => !item.routed);
  const selected = items.find(item => item.id === params.get('request'));
  const open = (item: InboxItem) => update({ request: item.id });
  return <section className="tr-desk" data-persona-scene="retail-triage">
    <QueueMetrics ownerId={ownerId} waiting={waiting} routedToday={items.length - waiting.length} now={now} />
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
              <span className="tr-channel" aria-hidden="true"><Icon /></span>
              <strong>{item.clientName}</strong>
              <small className="tr-age">{ago(minutesBetween(item.arrivedAt, new Date(now).toISOString()))}</small>
              <span className="tr-subject">{item.subject}</span>
              <span className="tr-first">{firstLine(item.body || item.subject)}</span>
              <span className="tr-tags"><span className="tr-tag" data-tone="channel">{name}</span>
                <span className="tr-tag" data-status={item.routed ? 'routed' : 'open'}>{item.routed ? `Routed · ${item.routed.queue}` : 'Needs a route'}</span></span>
            </button>
          </li>;
        })}
      </ul>}
    </aside>
    {selected
      ? <TriageWork key={selected.id} item={selected} ownerId={ownerId} now={now} refreshInbox={inbox.retry} />
      : <div className="tr-empty" data-rec="empty"><Sparkles aria-hidden="true" />
        <h2>{waiting.length ? `${waiting.length} requests are waiting for a route` : 'Every request today is routed'}</h2>
        <p>Choose a request. Agentforce reads it, decides which Salesforce and Data 360 records it needs, and proposes a route with the steps to resolve it.</p></div>}
  </section>;
}

const sinceDay = (iso: string) => {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? '' : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(at);
};

function QueueMetrics({ ownerId, waiting, routedToday, now }: { ownerId: string; waiting: InboxItem[]; routedToday: number; now: number }) {
  const stats = useSource(`triage-queues:${ownerId}`, () => readQueueStats(ownerId));
  const by = (channel: InboxItem['channel']) => waiting.filter(item => item.channel === channel).length;
  const oldest = waiting.reduce<number | null>((best, item) => {
    const at = Date.parse(item.arrivedAt);
    return Number.isNaN(at) ? best : best == null || at < best ? at : best;
  }, null);
  const general = stats.data?.general;
  const backOffice = stats.data?.backOffice;
  const billing = stats.data?.billing;
  return <ul className="tr-metrics" data-rec="metrics" aria-label="Queue metrics">
    <li data-metric="waiting"><span className="tr-metric-icon" aria-hidden="true"><Inbox size={18} /></span>
      <div><small>Not routed today</small><strong>{waiting.length}</strong>
        <p>{by('email')} email · {by('sms')} text · {by('chat')} chat</p></div></li>
    <li data-metric="wait"><span className="tr-metric-icon" aria-hidden="true"><Clock3 size={18} /></span>
      <div><small>Longest wait</small><strong>{oldest == null ? '—' : ago(minutesBetween(new Date(oldest).toISOString(), new Date(now).toISOString()))}</strong>
        <p>{routedToday} routed so far today</p></div></li>
    <li data-metric="general" data-source="crm"><span className="tr-metric-icon" aria-hidden="true"><Landmark size={18} /></span>
      <div><small>General queue · your book</small><strong>{stats.loading ? '…' : general ? general.open.toLocaleString('en-US') : '—'}</strong>
        <p>{general?.oldest ? `Open cases · oldest since ${sinceDay(general.oldest)}` : 'Open cases'}</p></div></li>
    <li data-metric="back-office" data-source="crm"><span className="tr-metric-icon" aria-hidden="true"><ShieldAlert size={18} /></span>
      <div><small>Back Office · your book</small><strong>{stats.loading ? '…' : backOffice ? backOffice.open.toLocaleString('en-US') : '—'}</strong>
        <p>{billing ? `Disputes and fraud · Billing ${billing.open.toLocaleString('en-US')} open` : 'Disputes and fraud concerns'}</p></div></li>
  </ul>;
}

// The card each data source renders as, by icon.
const CARD_ICON: Record<ContextCard['id'], ReactNode> = {
  cardActivity: <CreditCard size={16} />, fees: <Receipt size={16} />, deposits: <Banknote size={16} />, cards: <WalletCards size={16} />,
  accounts: <Landmark size={16} />, contact: <Phone size={16} />, history: <LifeBuoy size={16} />,
};

function TriageWork({ item, ownerId, now, refreshInbox }: { item: InboxItem; ownerId: string; now: number; refreshInbox: () => void }) {
  const { update } = useFilters();
  const openCase = (id: string) => update({ lens: 'service', record: `Case:${id}`, request: null });
  const [reviewing, setReviewing] = useState(false);
  const [reading, setReading] = useState(false);
  const client = useSource(`triage-client:${ownerId}:${item.clientId}`, () => readTriageClient(ownerId, item.clientId));
  const onFile = useSource(`triage-dc:${ownerId}:${item.id}`, () => item.kind === 'email' ? readEmailOnFile(ownerId, item.clientId, item.fromAddress) : Promise.resolve(false));
  // Agentforce reads the request first; its intent and the data it asks for decide which reads run next.
  const model = useSource(`triage-model:${item.id}:${reading}`, () => reading ? readIntent(item.subject, item.body) : Promise.resolve(null));
  const intent = model.data?.intent ?? (reading && !model.loading ? classifyIntent(`${item.subject}\n${item.body}`) : null);
  const plan = intent ? planSources(intent, model.data?.needs ?? []) : [];
  const wants = (name: SourceName) => plan.includes(name);
  const key = (name: string) => `triage-${name}:${ownerId}:${item.id}:${wants(name as SourceName) || name === 'history' && !!intent}`;
  const none = Promise.resolve(undefined);
  const reads = {
    cardActivity: useSource(key('cardActivity'), () => wants('cardActivity') ? readCardTransactions(ownerId, item.clientId, item.arrivedAt) : none),
    fees: useSource(key('fees'), () => wants('fees') ? readFees(ownerId, item.clientId, item.arrivedAt) : none),
    deposits: useSource(key('deposits'), () => wants('deposits') ? readDeposits(ownerId, item.clientId, item.arrivedAt) : none),
    cards: useSource(key('cards'), () => wants('cards') ? readCards(item.clientId) : none),
    accounts: useSource(key('accounts'), () => wants('accounts') ? readFinAccounts(item.clientId) : none),
    contact: useSource(key('contact'), () => wants('contact') ? readContact(ownerId, item.clientId) : none),
  };
  const history = useSource(key('history'), () => intent ? readTriageHistory(ownerId, item.clientId) : Promise.resolve(null));
  const settled = !!intent && !client.loading && !onFile.loading && !history.loading && plan.every(name => !reads[name].loading);
  const outside = client.error === NOT_IN_BOOK;
  const failed = !!history.error;
  const held = useHeld(settled && !outside && !failed);
  const state = !reading ? 'idle' : outside || failed ? 'error' : held ? 'ready' : 'reading';
  const source = model.data?.source ?? 'rules';
  const [channelName, ChannelIcon] = channels[item.channel];
  const message = item.kind === 'email' ? 'email' : item.channel === 'chat' ? 'chat' : 'text';
  const fromClient = `${channelName} from client`;
  // The request itself is a case for texts and chats; it is never its own history.
  const pastCases = (history.data?.cases ?? []).filter(c => c.id !== item.id);
  const firstName = item.clientName.trim().split(/\s+/)[0];
  const whose = firstName ? `${firstName}'s` : "the client's";
  const steps: (readonly [string, string, boolean])[] = [
    [`Reading the ${message}`, model.loading || source === 'model' ? `${fromClient} · Agentforce model` : `${fromClient} · triage rules, model unavailable`, model.loading],
    ...(intent ? [
      ...plan.map(name => [`Checking ${whose} ${SOURCE_INFO[name].step}`, SOURCE_INFO[name].from, reads[name].loading] as const),
      [`Checking ${whose} Salesforce history`, 'Salesforce · tasks and cases', history.loading || client.loading] as const,
    ] : []),
  ];
  const evidence: Evidence = Object.fromEntries(plan.flatMap(name => reads[name].data != null && !reads[name].error ? [[name, reads[name].data]] : []));
  const triage = state === 'ready' && intent ? deriveTriage({
    intent, summary: model.data?.summary ?? '', body: item.body, arrivedAt: item.arrivedAt, evidence, plan,
    tasks: history.data?.tasks ?? [], cases: pastCases, email: { id: item.id, date: item.arrivedAt }, from: fromClient,
    clientName: client.data?.name ?? item.clientName, holdings: client.data?.holdings ?? [],
  }) : null;
  const iso = new Date(now).toISOString();
  const routedAfter = item.routed ? minutesBetween(item.arrivedAt, item.routed.createdAt) : null;

  return <div className="tr-work">
    <div className="tr-main">
    <section className="tr-request" data-rec="request" aria-label="Request">
      <header><ChannelIcon aria-hidden /><h2>{item.subject}</h2>
        <p>{[item.fromName, item.fromAddress, ago(minutesBetween(item.arrivedAt, iso))].filter(Boolean).join(' · ')}</p></header>
      <div className="tr-request-body">{item.body.split(/\r?\n/).filter(line => line.trim()).map((line, index) => <p key={index}>{line}</p>)}</div>
      {item.routed && <p className="tr-routed" data-rec="routed" role="status"><Check aria-hidden /> Routed to {item.routed.queue} · {item.routed.priority}{' '}
        <button type="button" className="tr-open" data-source="crm" data-action="open-case" onClick={() => item.routed && openCase(item.routed.caseId)}>Open Case {item.routed.caseNumber}</button>
        {routedAfter != null && <span>{routedAfter} min from {message} to route</span>}</p>}
    </section>

    <section className="tr-card" data-rec="triage" data-triage={state} data-settled={settled} data-source={source === 'model' ? 'model' : 'rules'} aria-busy={state === 'reading'}>
      <h2>Agentforce triage</h2>
      {state === 'idle' && <><p className="tr-reading">Agentforce hasn't read this request yet.</p>
        <button type="button" className="primary" data-action="read" onClick={() => setReading(true)}>Read with Agentforce</button></>}
      {state === 'reading' && <ol className="tr-steps" role="status" aria-label="Agentforce is reading">
        {steps.map(([text, from, busy]) => { const at = busy ? 'active' : 'done';
          return <li key={text} data-step={at}><span className="tr-step-dot" aria-hidden="true">{at === 'done' ? <Check size={12} /> : null}</span>
            <span>{text}{at === 'active' ? '…' : ''}</span><small>{from}</small></li>; })}</ol>}
      {state === 'error' && (outside
        ? <p role="alert">This request isn't linked to a client in your book.</p>
        : <p role="alert">Agentforce couldn't load the history it needs. <button type="button" className="text-button" onClick={history.retry}>Retry</button></p>)}
      {triage && <>
        <p className="tr-caption">{source === 'model' ? `Agentforce · read from the ${message}` : 'Agentforce triage rules · model unavailable'}</p>
        <div data-field="assessment" data-level={triage.urgency}>
          <div className="tr-assess"><span><Tag size={14} aria-hidden="true" />Intent</span><strong>{triage.intent}</strong></div>
          <div className="tr-assess"><span><ShieldAlert size={14} aria-hidden="true" />Urgency</span><strong>{triage.urgency === 'High' ? 'Urgent · High' : 'Medium'}</strong></div>
          {triage.summary && <p>{triage.summary}</p>}
          {triage.urgencyWhy.length > 0 && <ul>{triage.urgencyWhy.map(why => <li key={why}>{why}</li>)}</ul>}</div>
        <div data-field="route" className="tr-next"><span className="tr-next-icon" aria-hidden="true"><Route size={18} /></span>
          <div><small>Suggested route</small><strong>Send to {triage.route.queueLabel} · {triage.route.priority} priority</strong>
          <p>{[triage.route.recordTypeLabel ?? triage.route.typeLabel, triage.route.reason, `${triage.steps.length} banker steps`].join(' · ')}{triage.route.linkCase && ` · links Case ${triage.route.linkCase.number}`}</p></div></div>
        <ul data-field="reasons" aria-label="Reasons">{triage.reasons.map(r => <li key={r.label} data-reason={r.label} data-source={sourceKind(r.source)}>
          <span className="tr-ctx-icon" aria-hidden="true">{reasonIcon(r)}</span>
          <div className="tr-ctx-body"><strong>{r.label}</strong> <span>{r.detail}</span> <SourceMark source={`${r.source} · ${date(r.date)}`} kind={sourceKind(r.source)} /></div></li>)}</ul>
        {!item.routed && <button type="button" className="primary" data-action="route" onClick={() => setReviewing(true)}>Review route</button>}
      </>}
    </section>
    </div>

    <section className="tr-context" data-rec="context" aria-label="Connected context">
      <h2>Connected context</h2>
      <ul className="tr-facts">
        <ContextRow id="profile" kind="crm" icon={<UserRound size={16} />} title="Client"><RowState source={client}>{profile => <>
          <span>{profile.name}</span>
          <span className="tr-chips">{profile.segment && <em className="tr-tier"><Star size={12} aria-hidden="true" />{profile.segment} client</em>}
            {profile.category && <em className="tr-chip-tag">{profile.category}</em>}
            <em className="tr-chip-tag">{profile.owner ? `${profile.owner}'s book` : 'Your book'}</em></span>
          <SourceMark source="Salesforce profile" /></>}</RowState></ContextRow>
        {item.kind === 'email'
          ? <ContextRow id="email" kind="dc" icon={<AtSign size={16} />} title="Sender"><RowState source={onFile}>{known => <>
            <span>{item.fromAddress || 'No address'} · {known ? 'matches the email on file' : 'not on file'}</span>
            <SourceMark source="Data 360 · contact points" /></>}</RowState></ContextRow>
          : <ContextRow id="email" kind="crm" icon={<ChannelIcon size={16} />} title="Sender">
            <span>{channelName} request{item.caseNumber ? ` · Case ${item.caseNumber}` : ''} · waiting in the General queue</span>
            <SourceMark source={`Salesforce Case · ${channelName}`} /></ContextRow>}
      </ul>
      {triage
        ? <ul className="tr-facts" data-rec="evidence" aria-label="What Agentforce checked">
          {triage.cards.map(card => <ContextRow key={card.id} id={card.id} kind={card.kind} match={card.highlight} icon={CARD_ICON[card.id]} title={card.title}>
            <span className="tr-in"><span className="tr-headline">{card.headline}</span>
              {card.lines.length > 0 && <ul className="tr-lines">{card.lines.map(line => <li key={line}>{line}</li>)}</ul>}
              <SourceMark source={card.source} kind={card.kind} /></span></ContextRow>)}</ul>
        : <p className="tr-pending" data-rec="evidence-pending">{reading
          ? intent ? `Checking ${plan.length + 1} sources for the ${intent.toLowerCase()}…` : 'Agentforce is deciding what to check…'
          : 'When Agentforce reads the request, it picks the data it needs and shows each source here.'}</p>}
    </section>
    {reviewing && triage && <RouteReview item={item} triage={triage} ownerId={ownerId} ownerName={client.data?.owner || 'You'} arrivedAfter={ago(minutesBetween(item.arrivedAt, iso))}
      clientName={client.data?.name ?? item.clientName} close={() => setReviewing(false)} refreshInbox={refreshInbox} openCase={openCase} />}
  </div>;
}

type WriteStatus = 'proposed' | 'writing' | 'written' | 'failed';
const writeText: Record<WriteStatus, string> = { proposed: 'Draft', writing: 'Writing to Salesforce…', written: 'Written', failed: 'Not written' };
function WritePill({ status }: { status: WriteStatus }) {
  return <span className="tr-write-pill" data-status={status}>{status === 'written' && <CheckCircle2 size={13} aria-hidden="true" />}{writeText[status]}</span>;
}

function RouteReview({ item, triage, ownerId, ownerName, clientName, arrivedAfter, close, refreshInbox, openCase }: {
  item: InboxItem; triage: TriageResult; ownerId: string; ownerName: string; clientName: string; arrivedAfter: string;
  close: () => void; refreshInbox: () => void; openCase: (id: string) => void;
}) {
  const [queue, setQueue] = useState<QueueName>(triage.route.queue);
  const [priority, setPriority] = useState<RoutePriority>(triage.route.priority);
  const [status, setStatus] = useState<WriteStatus>('proposed');
  const [caseId, setCaseId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const locked = useRef(false);
  const final = withOverrides(triage, queue, priority);
  const today = localIsoDate();
  const input = buildRouteInput(final, item, ownerId, today, requestId);
  const busy = status === 'writing';
  const done = status === 'written';
  async function send() {
    if (locked.current) return;
    locked.current = true;
    setStatus('writing');
    setError(null);
    try {
      setCaseId(await routeWrite(input));
      setStatus('written');
    } catch (failure) {
      setStatus('failed');
      setError(failure instanceof Error ? failure.message : 'Routing failed.');
    } finally {
      locked.current = false;
    }
  }
  // Refresh the inbox only once the modal closes, so the written state stays on screen.
  const finish = () => { close(); if (done) refreshInbox(); };
  const linked = final.route.linkCase;
  const footer = done ? <>
    <span className="tr-review-done" role="status">{item.kind === 'email' ? 'The case and its tasks are in Salesforce' : 'The case is routed and its tasks are in Salesforce'}</span>
    <button type="button" className="secondary" onClick={finish}>Done</button>
    {caseId && <button type="button" className="primary" data-action="open-case" onClick={() => { close(); refreshInbox(); openCase(caseId); }}>{item.kind === 'email' ? 'Open the new case' : 'Open the case'}</button>}
  </> : <>
    <span className="tr-review-note">Nothing is written until you submit.</span>
    <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
    <button type="button" data-action="submit" className="primary" disabled={busy}
      onClick={() => void send()}>{busy ? 'Writing…' : `Route to ${final.route.queueLabel}`}</button>
  </>;
  return <Modal open onClose={busy ? () => undefined : finish} title="Review route" subtitle={`${clientName} · ${done ? 'routed' : 'nothing is written until you submit'}`}
    icon={<Route size={18} aria-hidden="true" />} tone="accent" wide footer={footer}>
    <div className="tr-review">
      <ul className="tr-review-items">
        <li className="tr-review-item" data-item="case" data-status={status}>
          <header><span className="tr-review-icon" aria-hidden="true"><LifeBuoy size={18} /></span>
            <span className="tr-review-heading"><span className="tr-review-kind">{item.kind === 'email' ? 'New case' : `Case ${item.caseNumber} moves`} · {final.route.queueLabel} queue</span><strong>{input.subject}</strong></span>
            <span className="tr-review-pills"><span className="tr-review-pill" data-level={priority}>{priority} priority</span><WritePill status={status} /></span></header>
          <div className="tr-review-meta">
            <span className="tr-meta-chip"><Tag size={13} aria-hidden="true" />{final.route.typeLabel}{final.route.reason && ` · ${final.route.reason}`}</span>
            <span className="tr-meta-chip"><Route size={13} aria-hidden="true" />Queue {final.route.queueLabel}</span>
            <span className="tr-meta-chip"><Mail size={13} aria-hidden="true" />{item.kind === 'email' ? 'Email' : item.channel === 'chat' ? 'Chat' : 'Text'} from {item.fromName || clientName} · {arrivedAfter}</span>
            {linked && <span className="tr-meta-chip"><Link2 size={13} aria-hidden="true" />Links Case {linked.number} · open in {linked.owner}</span>}
          </div>
          <SourceMark source={`Salesforce Case · record type ${final.route.recordTypeLabel ?? 'Service case'} · Type ${final.route.caseType}`} kind="crm" />
        </li>
        <li className="tr-review-item" data-item="task" data-status={status}>
          <header><span className="tr-review-icon" aria-hidden="true"><ListChecks size={18} /></span>
            <span className="tr-review-heading"><span className="tr-review-kind">{input.steps.length} banker tasks on the case</span><strong>{ownerName} owns the plan</strong></span>
            <span className="tr-review-pills"><WritePill status={status} /></span></header>
          <ol className="tr-plan" aria-label="Route plan">{input.steps.map((step, index) => <li key={step.subject} data-priority={step.priority}>
            <span className="tr-plan-n" aria-hidden="true">{index + 1}</span><span className="tr-plan-text">{step.subject}</span>
            <span className="tr-plan-due"><CalendarClock size={12} aria-hidden="true" />{step.dueDate === today ? 'Today' : date(step.dueDate)}{step.priority === 'High' ? ' · High' : ''}</span></li>)}</ol>
        </li>
      </ul>
      {!done && <div className="tr-review-controls"><label>Priority <select value={priority} disabled={busy} onChange={event => setPriority(priorityChoices.find(p => p === event.target.value) ?? priority)}>
        {priorityChoices.map(p => <option key={p} value={p}>{p}</option>)}</select></label>
      <label>Queue <select value={queue} disabled={busy} onChange={event => setQueue(queueChoices.find(q => q === event.target.value) ?? queue)}>
        {queueChoices.map(q => <option key={q} value={q}>{QUEUE_LABELS[q]}</option>)}</select></label></div>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Modal>;
}
