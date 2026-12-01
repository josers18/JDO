import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  ToastProvider,
  useToast,
  Button,
  Sparkline,
  ScoreRing,
  RightNowCard,
  PriorityQueueRow,
  PriorityQueueCard,
  buildPriorityQueue,
  RecommendationCard,
  TaskModal,
  ScheduleModal,
  ScheduleTable,
  ScheduleDetailModal,
  CustomerGoalModal,
  type CustomerGoalItem,
  LifeEventModal,
  type LifeEventItem,
  LIFE_EVENT_TYPE_OPTIONS,
  LeadModal,
  type LeadItem,
  type ExplorerFilter,
  tagSchedule,
  useHomeView,
  useReveal,
  RevealFooter,
  CaseModal,
  EmailModal,
  PrepModal,
  QuickViewModal,
  WhyModal,
  DetailModal,
  type DetailModalData,
  DataExplorerModal,
  CrossSellWhitespaceLive,
  Pill,
  WorkspacePanel,
  useWorkspaceSelection,
  selectionToProfile,
  type ClientProfile,
  type WorkspaceSelection,
  type ClientSelection,
  type PanelSignal,
  type PanelTimelineEntry,
  type WorkspaceBrief,
  type WorkspacePanelHandlers,
  Icon,
  type IconKey,
  type RingTone,
  formatValue,
  crmWrite,
  AiResultModal,
  DraftFollowupsModal,
  useSpeech,
  generateText,
  loadCenterConfig,
  DEFAULT_CONFIG,
  type CrmWriteInput,
  type DraftRow,
  type AiGenerateResult,
  type AiActionKey,
  type CommandCenterConfig,
  DataFreshnessMeter,
  propertyHazards,
  PERSISTENT_MONTHS,
  needsHardshipCheckIn,
  HARDSHIP_CHECK_IN,
  hardshipCheckInDue,
  hardshipCheckInReason,
  hardshipCheckInPriority,
  DonutChart,
  LEAN_LABEL,
  PROPENSITY_READY,
  needsRetentionCall,
  browsingReason,
  browsingAction,
  isBrowsingNow,
  needsBrowsingFollowUp,
  isWebEngagementStale,
  webEngagementAgeDays,
  browsingFollowUpDue,
  DEPOSIT_RETENTION,
  retentionCallDue,
  retentionCallReason,
  retentionCallPriority,
  RETENTION_FLOW_USD,
  mortgageLeadTag,
  mortgageLeadLoan,
  mortgageLeadAction,
  mortgageLeadReason,
  mortgageLeadDue,
  mortgageLeadPriority,
} from '@shared';
import { useHomeData } from './homeDataContext';
import type { CallItem, CaseItem, CustomerGoal, PipelineItem, LeadReferral, LifeEventSignal, AlertSignal, Recommendation, ScheduleItem, ActivityItem, PipelineMovement, BankerGoal } from './homeTypes';
import { fetchCustomer360, fetchCustomer360Detail } from '../personas/customer/customerData';
import type { Customer360, Customer360Detail, AiSignal } from '../personas/customer/customerTypes';
import { AGENTFORCE_FLOWS } from '../personas/customer/agentforceFlows';
import { modeFor } from '../data/dataSource';
import { APP_PERSONA } from '../shell/appChrome';

/** Default account for the full Customer 360 when a selection carries no id
 *  (e.g. a demo pinned household with no backing Account). Mirrors the fallback
 *  Customer360Page uses for a missing route param, so navigation always lands. */
const DEFAULT_ACCOUNT_ID = '001am00000qvjsAAAQ';

/* ── Modal state ──────────────────────────────────────────────────── */
type ModalKind = 'task' | 'schedule' | 'case' | 'email' | 'prep' | 'quickview' | 'why' | 'airesult' | 'drafts';
type ModalState =
  | { type: 'none' }
  | { type: ModalKind; name: string; id?: string; subject?: string; toAddress?: string; dueDate?: string; comments?: string; priority?: 'High' | 'Normal' | 'Low' };

const KIND_TO_ACTION: Record<Recommendation['kind'], CrmWriteInput['action']> = {
  task: 'task',
  email: 'email',
  call: 'event',
  case: 'case',
};

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * HOME — the banker's relationship command center. Composes the redesigned
 * sections (daily brief, priority queue, recommended actions, life events,
 * pipeline, leads, portfolio pulse) over the same HomeDashboard view model,
 * with modals that perform real CRM writes. Wrapped in a ToastProvider so any
 * child (including the write modals) can raise a toast.
 */
/**
 * Home page mode — set by the route, NOT the user. It groups the ~10 sections
 * into three at-a-glance pages so a 13" laptop fold isn't a wall of stacked
 * cards:
 *   • today  (/)       — brief → vitals → priority queue + recommended actions
 *   • growth (/growth) — cross-sell white-space → pipeline → leads & referrals
 *   • health (/health) — risk alerts → life events → portfolio pulse → metrics
 * The Current/Cockpit `view` is orthogonal (it decides arrangement); `mode`
 * decides which sections show.
 */
export type HomeMode = 'today' | 'growth' | 'health';

export default function HomePage({ mode = 'today' }: { mode?: HomeMode }) {
  return (
    <ToastProvider>
      <HomeContent mode={mode} />
    </ToastProvider>
  );
}

function HomeContent({ mode }: { mode: HomeMode }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  // Live HomeDashboard from the shared HomeData context (one fetch shared with
  // HomeLayout's CommandRail). `refetch` keeps current data on screen and is
  // wired to every write modal's onSaved so an edit re-pulls the book.
  const { data, loading, refetch } = useHomeData();
  const [modal, setModal] = useState<ModalState>({ type: 'none' });
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const speech = useSpeech();
  const [aiModal, setAiModal] = useState<{
    open: boolean;
    title: string;
    task: 'queue_rationale' | 'pipeline_summary';
    prompt: string;
    context: string;
    fallback: string;
  } | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  // Which supporting-band module is drilled into (its "View all →" was clicked).
  // Null = no explorer open. One <DataExplorerModal> renders per key below.
  const [explorer, setExplorer] = useState<'activity' | 'pipelineMovement' | 'atRisk' | 'cases' | 'customerGoals' | 'agenda' | 'opportunities' | 'leads' | 'goals' | 'lifeEvents' | null>(null);
  const [detailItem, setDetailItem] = useState<ScheduleItem | null>(null);
  // Editable customer-goal (FinancialGoal) popup. Set by a Customer Goals row
  // click; the <CustomerGoalModal> at the page root writes back via crmWrite.
  const [goalItem, setGoalItem] = useState<CustomerGoalItem | null>(null);
  // Create/editable life-event (PersonLifeEvent) popup. Set by a Life Events row
  // click or the "+ New" button; the <LifeEventModal> writes back via crmWrite.
  const [lifeEventItem, setLifeEventItem] = useState<LifeEventItem | null>(null);
  // Create/editable lead (Lead) popup. Set by a Leads & Referrals row click or
  // the "+ New" button; the <LeadModal> at the page root writes back via crmWrite.
  const [leadItem, setLeadItem] = useState<LeadItem | null>(null);
  // Read-only detail popup for non-CRM-editable list rows (pipeline
  // opportunities, life events, alerts). Structured content lives in the
  // slot, so one <DetailModal> at the page root serves every list.
  const [detailView, setDetailView] = useState<DetailModalData | null>(null);

  // Right context panel selection for the cockpit workspace. Clicking any
  // center row (client / task / opportunity / meeting) sets this; the panel
  // renders the matching state, and `{ kind: 'none' }` shows the default brief.
  const [selection, setSelection] = useState<WorkspaceSelection>({ kind: 'none' });
  // Account id currently being enriched (phase 2 fetch in flight) — drives a
  // subtle "enriching…" affordance on the panel until the live 360 lands.
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  // Client profile driving the profile-bearing modals (QuickView / Prep). Built
  // instant-then-enrich exactly like the side panel: phase 1 from in-memory
  // dashboard data, phase 2 merged from the live Customer 360. Without this the
  // modals render their CSAT / Value / Open-cases tiles as bare '—'.
  const [modalProfile, setModalProfile] = useState<ClientProfile | undefined>(undefined);
  // Bridge to the left sidebar's pinned-accounts block (lives in the layout,
  // outside this component). A pin click bumps `pinnedRequest`; we resolve it
  // into a full client selection below.
  const { pinnedRequest, navRequest } = useWorkspaceSelection();

  // Home layout mode. "current" = the classic stacked sections; "cockpit" = a
  // compact, column-dense grid. The selection lives in the app chrome (top-bar
  // segmented control) and is shared down through HomeViewProvider — see
  // HomeLayout — persisted per-persona in sessionStorage there.
  const { view } = useHomeView();

  // Org-level command-center config (model per AI action + generation params).
  // Cached module-side; failures degrade to DEFAULT_CONFIG so an AI action is
  // never blocked by a config hiccup.
  const [config, setConfig] = useState<CommandCenterConfig>(DEFAULT_CONFIG);
  useEffect(() => {
    let alive = true;
    loadCenterConfig(APP_PERSONA).then(cfg => {
      if (alive) setConfig(cfg);
    });
    return () => {
      alive = false;
    };
  }, []);

  // A pinned-account click in the sidebar selects that client into the right
  // panel. We resolve the name against the book here (the page owns the data)
  // and build the compact-360 payload. Keyed on the request nonce so clicking
  // the same account twice re-fires. Runs before the loading guard as a hook.
  useEffect(() => {
    if (!pinnedRequest || !data) return;
    const call = data.callList.find(c => c.clientName === pinnedRequest.name);
    setSelection(buildClientSelection(pinnedRequest.name, pinnedRequest.id ?? call?.clientId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinnedRequest?.nonce, data]);

  // A CommandRail click on a cockpit section with no on-page anchor (schedule /
  // pipeline / events / leads / alerts) arrives here as a nav request. Map the
  // rail's section id to the drill-in explorer that now holds that content, so
  // the nav still lands somewhere. Anchored sections (brief / kpis / queue /
  // actions / pulse) never raise a request — the rail scrolls to them directly.
  useEffect(() => {
    if (!navRequest) return;
    const target = NAV_TO_EXPLORER[navRequest.id];
    if (target) setExplorer(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRequest?.nonce]);

  // ── Two-phase Client-360 enrichment ──────────────────────────────
  // Phase 1 (buildClientSelection) renders instantly from in-memory dashboard
  // data on click. Phase 2 here fetches the live Customer360 + Customer360Detail
  // for the selected account and merges the rich fields (health / tier / value /
  // AI recap / signals / timeline / NBA) into the selection. Keyed on the client
  // id; the last-enriched id is tracked so re-selecting the same client doesn't
  // refetch. Race-guarded: a stale response (id changed, or unmount) is dropped,
  // and a failed fetch keeps the Phase-1 card (no toast).
  const enrichedIdRef = useRef<string | null>(null);
  const selClientId = selection.kind === 'client' ? selection.id : undefined;
  useEffect(() => {
    if (selection.kind !== 'client' || !selClientId) {
      enrichedIdRef.current = null;
      return;
    }
    if (enrichedIdRef.current === selClientId) return; // already enriched this id
    enrichedIdRef.current = selClientId;
    const id = selClientId;
    let cancelled = false;
    setEnrichingId(id);
    Promise.all([fetchCustomer360(id), fetchCustomer360Detail(id)])
      .then(([c360, detail]) => {
        if (cancelled || !c360) return;
        setSelection(prev => {
          // Only merge if the selection is still the same client we fetched for.
          if (prev.kind !== 'client' || prev.id !== id) return prev;
          return mergeEnrichment(prev, c360, detail);
        });
      })
      .catch(() => {
        /* graceful degrade — keep the Phase-1 card, no toast */
      })
      .finally(() => {
        if (!cancelled) setEnrichingId(prev => (prev === id ? null : prev));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selClientId, selection.kind]);

  // ── Profile-bearing modals (QuickView 360 / Prep sheet) instant-then-enrich.
  //    A profile modal opens knowing only the client name/id; without a profile
  //    its stat tiles render as bare '—'. Mirror the side panel: build the
  //    Phase-1 profile instantly from in-memory data, then merge the live
  //    Customer 360 (+ detail) — the same fetch the panel uses. Keyed on the
  //    open modal's client id; race-guarded and graceful-degrading. Reset to
  //    undefined when no profile modal is open so a stale profile never leaks
  //    into the next client's modal.
  const profileModalId =
    modal.type === 'quickview' || modal.type === 'prep' ? modal.id : undefined;
  const profileModalName =
    modal.type === 'quickview' || modal.type === 'prep' ? modal.name : undefined;
  useEffect(() => {
    if (!profileModalName || !data) {
      setModalProfile(undefined);
      return;
    }
    // Phase 1 — instant profile from the in-memory book (reuses the panel's
    // client-selection builder, then maps it onto the modal's ClientProfile).
    const phase1 = buildClientSelection(profileModalName, profileModalId);
    setModalProfile(phase1.kind === 'client' ? selectionToProfile(phase1) : undefined);
    if (!profileModalId) return;
    // Phase 2 — enrich from the live Customer 360, merged the same way the panel
    // merges, then re-mapped onto the modal profile.
    let cancelled = false;
    Promise.all([fetchCustomer360(profileModalId), fetchCustomer360Detail(profileModalId)])
      .then(([c360, detail]) => {
        if (cancelled || !c360 || phase1.kind !== 'client') return;
        setModalProfile(selectionToProfile(mergeEnrichment(phase1, c360, detail)));
      })
      .catch(() => {
        /* graceful degrade — keep the Phase-1 profile, no toast */
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileModalId, profileModalName, data]);

  // Merge the configured model + params into an AI request for a given action.
  const withConfig = (
    action: AiActionKey,
    input: { task: AiActionKey; prompt: string; context: string }
  ) => ({
    ...input,
    modelName: config.models[action] || undefined,
    temperature: config.params.temperature,
    maxTokens: config.params.maxTokens,
  });

  const callByName = useMemo(() => {
    const map = new Map<string, CallItem>();
    (data?.callList ?? []).forEach(c => map.set(c.clientName, c));
    return map;
  }, [data]);

  // Blended, dated priority queue (Request C): the signature risk feed
  // (`callList`) merged with opportunity- and overdue-task-derived items, each
  // carrying a signal-native `dueDate`. Decouples due date from severity so the
  // "Due date" sort interleaves severities instead of clustering them. Only the
  // PriorityQueueCard reads this; callList stays intact for the rest of the page.
  const queueItems = useMemo(
    () =>
      buildPriorityQueue({
        primary: [...(data?.callList ?? []), ...(data?.transactionSignals ?? [])],
        opportunities: data?.pipeline ?? [],
        tasks: (data?.schedule ?? []).filter(it => it.bucket === 'overdue' || it.kind === 'task'),
      }) as CallItem[],
    [data],
  );

  // Progressive reveal for the long lists — hooks must run before the loading
  // guard, so they read the data optionally and settle once it lands. The queue
  // and recommended-actions reveals also serve a layout goal: capping the two
  // tall cockpit columns near the height of the shorter schedule column keeps
  // the 3-up grid from stranding a large void under the short cell. Nothing is
  // hidden — every capped row is one "Show more" click away.
  const pipelineReveal = useReveal(data?.pipeline ?? [], 6);
  const leadsReveal = useReveal(data?.leads ?? [], 6);
  const visibleRecs = useMemo(
    () => (data?.recommendations ?? []).filter(r => !dismissed.has(r.id)),
    [data, dismissed],
  );
  const recsReveal = useReveal(visibleRecs, 3);
  // R6 web-engagement card: show stale rows on demand. Declared before the loading return (rules of hooks).
  const [showStaleWeb, setShowStaleWeb] = useState(false);

  if (loading || !data) {
    return <div className="animate-pulse p-8 text-muted">Loading your book…</div>;
  }

  const open = (type: ModalKind, name: string, id?: string, subject?: string, toAddress?: string) => setModal({ type, name, id, subject, toAddress });
  const close = () => setModal({ type: 'none' });
  const flowFor = (id?: string) => (modeFor('agentforce') === 'real' && id ? AGENTFORCE_FLOWS.account : undefined);
  // Open the full Customer 360 route. Some selections (e.g. a pinned household
  // with no real Account backing it) carry no id; rather than dead-end on a
  // toast that reads as a broken button, fall back to the persona's default
  // account — the same id Customer360Page itself defaults to when the route
  // param is absent, so the 360 always opens.
  const openFull = (id?: string) => {
    navigate(`/client/${id ?? DEFAULT_ACCOUNT_ID}`);
  };

  // ── Right context panel: build a selection payload for each entity kind.
  //    The panel is presentational; these builders turn a clicked row into the
  //    render-ready shape the panel expects.
  //
  // PHASE 1 of the two-phase 360: built PURELY from in-memory dashboard data so
  // it renders the instant a row/pin is clicked. The rich fields (health / tier
  // / relationship value / AI recap / signals / timeline / NBA) are left
  // undefined here and merged by the phase-2 enrichment effect once the live
  // Customer360 lands. Fields with no in-memory source render '—' or are omitted.
  function buildClientSelection(name: string, id?: string): WorkspaceSelection {
    // May be invoked from the pinnedRequest effect (which runs before the
    // loading guard), so re-narrow the book optionally rather than assuming it.
    const call = data?.callList.find(c => c.clientName === name);
    const opps = data?.pipeline.filter(o => o.clientName === name) ?? [];
    const events = data?.lifeEvents.filter(e => e.clientName === name) ?? [];
    const openCases = data?.cases.filter(cs => cs.clientName === name) ?? [];
    const signals = [
      ...events.map(e => ({ label: e.event, sub: e.opportunity, meta: e.when })),
      ...opps.map(o => ({ label: o.name, sub: `${o.stage} · ${Math.round(o.propensity * 100)}%`, meta: formatValue(o.amount, 'currencyCompact') })),
    ].slice(0, 5);
    return {
      kind: 'client',
      id: id ?? call?.clientId,
      name,
      subtitle: call?.segment ?? 'Client',
      priorityLabel: call?.severity === 'high' ? 'High Priority' : undefined,
      relationshipValue: call && call.relationshipValue ? formatValue(call.relationshipValue, 'currencyCompact') : undefined,
      facts: [
        { label: 'CSAT', value: '—' },
        { label: 'Value', value: call ? formatValue(call.relationshipValue, 'currencyCompact') : '—' },
        { label: 'Open cases', value: openCases.length ? String(openCases.length) : '—' },
      ],
      summary: call?.reason ?? 'AI relationship summary generates on open from CRM, Data Cloud signals, and recent activity.',
      signals,
      nba: call ? [call.action] : [],
    };
  }

  const selectClientPanel = (name: string, id?: string) => setSelection(buildClientSelection(name, id));

  const selectTaskPanel = (item: ScheduleItem) => {
    const call = item.clientName ? data.callList.find(c => c.clientName === item.clientName) : undefined;
    setSelection({
      kind: 'task',
      title: item.title,
      client: item.clientName,
      clientId: item.whatId ?? call?.clientId,
      facts: [
        { label: 'Type', value: item.kind[0].toUpperCase() + item.kind.slice(1) },
        { label: 'Due', value: item.time || '—', tone: item.bucket === 'overdue' ? 'risk' : undefined },
        { label: 'Priority', value: item.priority ?? (call?.severity === 'high' ? 'High' : 'Normal'), tone: (item.priority === 'High' || call?.severity === 'high') ? 'warn' : undefined },
      ],
      reason: call?.reason ?? item.description ?? 'Scheduled item on your book — no additional signal attached.',
      steps: call ? [call.action, `Log the outcome against ${item.clientName}.`] : ['Review the record.', 'Log the outcome.'],
    });
  };

  const selectOpportunityPanel = (o: PipelineItem) => {
    const call = data.callList.find(c => c.clientName === o.clientName);
    const events = data.lifeEvents.filter(e => e.clientName === o.clientName);
    const hot = o.propensity >= 0.7;
    setSelection({
      kind: 'opportunity',
      title: o.name,
      client: o.clientName,
      clientId: call?.clientId,
      facts: [
        { label: 'Amount', value: formatValue(o.amount, 'currencyCompact') },
        { label: 'Propensity', value: `${Math.round(o.propensity * 100)}%`, tone: hot ? 'ok' : 'warn' },
        { label: 'Stage', value: o.stage || '—' },
      ],
      signals: [
        { label: 'Close date', sub: o.closeDate || 'Not set', meta: hot ? 'On track' : 'Watch' },
        ...events.map(e => ({ label: e.event, sub: e.opportunity, meta: e.when })),
      ].slice(0, 5),
      risks: hot ? undefined : `Propensity is ${Math.round(o.propensity * 100)}% — below the 70% confidence line. This deal is at risk of aging out without a next touch.`,
      nextAction: call?.action ?? `Advance ${o.clientName} from ${o.stage}: confirm the next milestone and set a firm date.`,
    });
  };

  const selectMeetingPanel = (item: ScheduleItem) => {
    const call = item.clientName ? data.callList.find(c => c.clientName === item.clientName) : undefined;
    setSelection({
      kind: 'meeting',
      title: item.title,
      client: item.clientName,
      clientId: item.whatId ?? call?.clientId,
      facts: [
        { label: 'Time', value: item.time || '—' },
        { label: 'Type', value: item.kind[0].toUpperCase() + item.kind.slice(1) },
        { label: 'Client', value: item.clientName ?? 'Internal' },
      ],
      agenda: call ? [call.action] : ['Review relationship status', 'Confirm next steps'],
      talkingPoints: call ? [call.reason] : ['Open with the client’s most recent signal.'],
      questions: [
        'What has changed since we last spoke?',
        call ? `How can we help with ${call.action.toLowerCase()}?` : 'What are your priorities this quarter?',
      ],
    });
  };

  // ── Read-only detail popups for list rows. Each builds a structured
  //    DetailModalData and drops it into the detailView slot; the single
  //    <DetailModal> at the page root renders it.
  const showPipelineDetail = (p: PipelineItem) => {
    setDetailView({
      title: p.name || 'Opportunity',
      subtitle: p.clientName,
      icon: <Icon name="pipeline" size={17} />,
      tone: 'accent',
      facts: [
        { label: 'Amount', value: formatValue(p.amount, 'currencyCompact') },
        { label: 'Propensity', value: `${Math.round(p.propensity * 100)}%` },
        { label: 'Stage', value: p.stage || '—' },
      ],
      sectionTitle: 'Opportunity',
      fields: [
        { label: 'Client', value: p.clientName },
        { label: 'Opportunity', value: p.name },
        { label: 'Stage', value: p.stage },
        { label: 'Close Date', value: p.closeDate || '—' },
      ],
      actions: [{ label: 'View client →', variant: 'accent', onClick: () => { setDetailView(null); open('quickview', p.clientName); } }],
    });
  };

  const showActivityDetail = (a: ActivityItem) => {
    setDetailView({
      title: a.title,
      subtitle: `${a.clientName} · ${a.when}`,
      icon: <Icon name={a.icon} size={17} />,
      tone: a.tone === 'risk' ? 'accent' : 'ai',
      sectionTitle: 'Activity',
      fields: [
        { label: 'Client', value: a.clientName },
        { label: 'Activity', value: a.title },
        { label: 'When', value: a.when },
        { label: 'Channel', value: a.icon[0].toUpperCase() + a.icon.slice(1) },
      ],
      actions: (a.clientId || a.clientName)
        ? [{ label: 'Open client 360 →', variant: 'accent', onClick: () => { setDetailView(null); setExplorer(null); if (a.clientId) openFull(a.clientId); else open('quickview', a.clientName); } }]
        : [],
    });
  };

  const showClientDetail = (c: CallItem) => {
    const h = healthFor(c);
    setDetailView({
      title: c.clientName,
      subtitle: c.segment,
      icon: <Icon name="alerts" size={17} />,
      tone: 'accent',
      facts: [
        { label: 'Health', value: `${h}` },
        { label: 'Severity', value: c.severity[0].toUpperCase() + c.severity.slice(1) },
        { label: 'Relationship', value: formatValue(c.relationshipValue, 'currencyCompact') },
      ],
      note: c.reason,
      sectionTitle: 'Client',
      fields: [
        { label: 'Client', value: c.clientName },
        { label: 'Segment', value: c.segment },
        { label: 'Driver', value: c.reason },
        { label: 'Recommended action', value: c.action },
        { label: 'Source', value: c.source },
      ],
      actions: [{ label: 'Open client 360 →', variant: 'accent', onClick: () => { setDetailView(null); setExplorer(null); openFull(c.clientId); } }],
    });
  };

  const showPipelineMovementDetail = (m: PipelineMovement) => {
    // Trend/delta come from the stage's weekly Data 360 history;
    // a stage without history shows the value only.
    const up = (m.deltaPct ?? 0) >= 0;
    const pct = m.deltaPct == null ? null : Math.abs(Math.round(m.deltaPct * 100));
    setDetailView({
      title: m.label,
      subtitle: 'Pipeline movement · week over week',
      icon: <Icon name="metrics" size={17} />,
      tone: 'accent',
      facts: [
        { label: 'Value', value: formatValue(m.amount, 'currencyCompact') },
        ...(pct == null ? [] : [{ label: 'Change', value: <span className={up ? 'text-ok' : 'text-risk'}>{up ? '↑' : '↓'} {pct}%</span> }]),
        ...(m.trend ? [{ label: 'Trend', value: <Sparkline points={m.trend} width={80} height={24} stroke={up ? 'var(--wp-pos)' : 'var(--wp-neg)'} /> }] : []),
      ],
      note: pct == null
        ? `${m.label} pipeline is at ${formatValue(m.amount, 'currencyCompact')} across open opportunities. There's no weekly Data 360 history for this stage yet.`
        : `${m.label} pipeline ${up ? 'grew' : 'declined'} ${pct}% week over week, now at ${formatValue(m.amount, 'currencyCompact')}.`,
      sectionTitle: 'Product line',
      fields: [
        { label: 'Product line', value: m.label },
        { label: 'Current value', value: formatValue(m.amount, 'currencyCompact') },
        { label: 'WoW change', value: pct == null ? '—' : `${up ? '+' : '−'}${pct}%` },
      ],
    });
  };

  // Open a life event. Live PersonLifeEvent rows (recordId present) open the
  // editable modal so the banker can revise the event; a seeded row without a
  // recordId falls back to the read-only signal detail with a Client-360 jump.
  const showLifeEventDetail = (e: LifeEventSignal) => {
    if (e.recordId) {
      setLifeEventItem({
        recordId: e.recordId,
        name: e.event,
        eventType: e.eventType,
        eventDate: e.eventDate,
        clientName: e.clientName || undefined,
        contactId: e.contactId,
      });
      return;
    }
    setDetailView({
      title: e.event,
      subtitle: `${e.clientName} · ${e.when}`,
      icon: <span>{e.icon}</span>,
      tone: 'accent',
      sectionTitle: 'Signal',
      fields: [
        { label: 'Client', value: e.clientName },
        { label: 'Event', value: e.event },
        { label: 'When', value: e.when },
        { label: 'Opportunity', value: e.opportunity },
      ],
      actions: [{ label: 'Open client 360 →', variant: 'accent', onClick: () => { setDetailView(null); openFull(e.clientId); } }],
    });
  };

  // Open the life-event modal in CREATE mode — a blank template with
  // `create: true`. The modal shows a Contact lookup ("select the customer", the
  // event's only person link) plus the event fields, then inserts via crmWrite;
  // onSaved refetches so the new event appears on the Life Events panel.
  const showNewLifeEvent = () => {
    setLifeEventItem({ create: true, name: '' });
  };

  const showAlertDetail = (a: AlertSignal) => {
    setDetailView({
      title: a.title,
      subtitle: a.when,
      icon: <Icon name="alerts" size={17} />,
      tone: a.tone === 'risk' ? 'accent' : 'ai',
      facts: [
        { label: 'Severity', value: a.severity },
        { label: 'When', value: a.when },
      ],
      note: a.detail,
      actions: [{ label: 'View client →', variant: 'accent', onClick: () => { setDetailView(null); open('quickview', clientFromAlert(a.title)); } }],
    });
  };

  // Open a lead/referral in the editable modal. A real Lead (recordId present)
  // opens editable; a mock row falls back to the read-only detail popup so the
  // demo data still renders something sensible. The modal writes LastName /
  // FirstName / Company / Status / LeadSource / Email / AnnualRevenue back
  // through crmWrite; onSaved refetches so the card reflects the edit.
  const showLead = (l: LeadReferral) => {
    // S4 warm intro — not a Lead yet, so open create mode with the prospect prefilled.
    if (l.intro) {
      setLeadItem({ create: true, firstName: l.intro.firstName, lastName: l.intro.lastName, company: l.intro.company, leadSource: 'Referral', status: 'New' });
      return;
    }
    if (!l.recordId) { showLeadDetail(l); return; }
    setLeadItem({
      recordId: l.recordId,
      firstName: l.firstName,
      // Fall back to the compound Name when the query returned no LastName.
      lastName: l.lastName || l.name || undefined,
      company: l.company,
      status: l.status || undefined,
      leadSource: l.source && l.source !== '—' ? l.source : undefined,
      email: l.email || undefined,
      annualRevenue: l.value || undefined,
    });
  };

  // Open the lead modal in CREATE mode — a blank template with `create: true`.
  // The modal captures name + company (the two required fields) plus status,
  // source, email and est. value, then inserts via crmWrite; onSaved refetches
  // so the new lead appears on the Leads & Referrals card.
  const showNewLead = () => {
    setLeadItem({ create: true });
  };

  // Read-only fallback for mock lead rows (no recordId → nothing to edit).
  const showLeadDetail = (l: LeadReferral) => {
    setDetailView({
      title: l.name,
      subtitle: l.source,
      icon: <Icon name="leads" size={17} />,
      tone: 'ai',
      facts: [
        { label: 'Status', value: l.status },
        { label: 'Est. value', value: formatValue(l.value, 'currencyCompact') },
        { label: 'Source', value: l.source },
      ],
      sectionTitle: 'Lead',
      fields: [
        { label: 'Name', value: l.name },
        { label: 'Source', value: l.source },
        { label: 'Status', value: l.status },
        { label: 'Email', value: l.email || '—' },
      ],
      actions: l.email
        ? [{ label: 'Email lead →', variant: 'accent', onClick: () => { setDetailView(null); setExplorer(null); open('email', l.name, undefined, undefined, l.email); } }]
        : [],
    });
  };

  const showGoalDetail = (g: BankerGoal) => {
    const pct = g.target > 0 ? Math.round((g.current / g.target) * 100) : 0;
    setDetailView({
      title: g.name,
      subtitle: 'Goal attainment',
      icon: <Icon name="metrics" size={17} />,
      tone: 'accent',
      facts: [
        { label: 'Current', value: formatValue(g.current, g.format) },
        { label: 'Target', value: formatValue(g.target, g.format) },
        { label: 'Attainment', value: `${pct}%` },
      ],
      note: `${g.name} is at ${pct}% of target (${formatValue(g.current, g.format)} of ${formatValue(g.target, g.format)}).`,
      sectionTitle: 'Goal',
      fields: [
        { label: 'Goal', value: g.name },
        { label: 'Current', value: formatValue(g.current, g.format) },
        { label: 'Target', value: formatValue(g.target, g.format) },
        { label: 'Attainment', value: `${pct}%` },
      ],
    });
  };

  // Open an upcoming CUSTOMER goal (FinancialGoal) in the editable modal —
  // distinct from the banker-quota goal above. The modal writes Name / Status /
  // Priority / Type / TargetDate / amounts back through crmWrite; onSaved
  // refetches the dashboard so the card reflects the edit.
  const showCustomerGoalDetail = (g: CustomerGoal) => {
    setGoalItem({
      recordId: g.recordId,
      name: g.name,
      clientName: g.clientName || undefined,
      planName: g.planName,
      status: g.status || undefined,
      priority: g.priority,
      type: g.type,
      description: g.description,
      targetDate: g.targetDate || undefined,
      target: g.target,
      current: g.current,
    });
  };

  // Open the goal modal in CREATE mode — a blank template with `create: true`.
  // The modal shows a FinancialPlan lookup ("select the customer", the goal's
  // only account link) plus the goal fields, then inserts via crmWrite; onSaved
  // refetches so the new goal appears on the plan-linked card.
  const showNewGoal = () => {
    setGoalItem({ create: true, name: '' });
  };

  // The classic "Who to act on today" list reads the same blended queue as the cockpit
  // card (Who-to-Call + AML, Gong, stress, offers, opps, overdue tasks), not callList alone.
  const today = queueItems.filter(c => c.tier === 'today');
  const week = queueItems.filter(c => c.tier === 'week');
  const watch = queueItems.filter(c => (c.tier ?? 'watch') === 'watch');

  // Life-event explorer filter chips: "All" + one per EventType present in the
  // data (canonical order from LIFE_EVENT_TYPE_OPTIONS; unknown types appended).
  // Only types that actually appear get a chip, so the toolbar stays tight.
  const lifeEventTypesPresent = (() => {
    const seen = new Set(data.lifeEvents.map(e => e.eventType || e.event).filter(Boolean));
    const ordered = LIFE_EVENT_TYPE_OPTIONS.filter(t => seen.has(t));
    const extras = [...seen].filter(t => !LIFE_EVENT_TYPE_OPTIONS.includes(t)).sort();
    return [...ordered, ...extras];
  })();
  const lifeEventFilters: ExplorerFilter<LifeEventSignal>[] = [
    { key: 'all', label: 'All' },
    ...lifeEventTypesPresent.map(t => ({
      key: t,
      label: t,
      test: (e: LifeEventSignal) => (e.eventType || e.event) === t,
    })),
  ];
  // 1-based rank across the whole ranked queue (queueItems is priority-ordered), so
  // each grouped row can show its global position and the #1 item gets emphasis.
  const rankOf = (c: CallItem) => queueItems.indexOf(c) + 1;

  // ── Relationship-health helpers (shared by the supporting band, the At-Risk
  //    explorer, AND the right-panel "Top risks & opportunities" ring). Defined
  //    here (above workspaceBrief) so the brief can read them eagerly — a `const`
  //    arrow is not hoisted, so a later definition would throw a TDZ error.
  const healthFor = (c: CallItem) => {
    // High severity → low score; medium → mid; low → higher. Nudge by rank so
    // rows differ. Clamped to a plausible 40..82 "needs attention" band.
    const base = c.severity === 'high' ? 60 : c.severity === 'medium' ? 68 : 78;
    return Math.max(40, Math.min(82, base - (rankOf(c) - 1) * 3));
  };
  // Week-over-week health drop shown as a red "↓ N" beside the score (mockup).
  // Derived deterministically from severity + rank — no CallItem field yet.
  const healthDropFor = (c: CallItem) => {
    const base = c.severity === 'high' ? 8 : c.severity === 'medium' ? 5 : 6;
    return base + (rankOf(c) % 3);
  };
  // Health score → ScoreRing tone (matches the band's At-Risk card thresholds).
  const healthTone = (h: number): RingTone => (h < 55 ? 'risk' : h < 70 ? 'warn' : 'ok');

  const approveRec = async (rec: Recommendation) => {
    // Email has no unattended path: CrmWriteRest requires a recipient address
    // and a Recommendation carries none, so a blind send always 400s. Route to
    // the EmailModal (same as Edit) where the banker enters the recipient and
    // sends — the card is dismissed there on a successful send, not here.
    if (rec.kind === 'email') {
      open('email', rec.clientName, rec.clientId, rec.title);
      return;
    }
    try {
      await crmWrite({
        action: KIND_TO_ACTION[rec.kind],
        subject: rec.title,
        description: rec.body,
        whatId: rec.clientId || undefined,
        accountId: rec.kind === 'case' ? rec.clientId || undefined : undefined,
      });
      // Dismiss only AFTER the write lands, so a failed write leaves the card
      // in place to retry rather than silently vanishing.
      setDismissed(s => new Set(s).add(rec.id));
      toast('Executed', `${rec.clientName} · ${rec.objectLabel}`);
    } catch (e) {
      toast('Could not execute', e instanceof Error ? e.message : 'CRM write failed');
    }
  };

  const editRec = (rec: Recommendation) => {
    const kind: ModalKind = rec.kind === 'call' ? 'schedule' : rec.kind;
    open(kind, rec.clientName, rec.clientId, rec.title);
  };

  const pipelineNarrative = () => {
    const pipe = data.kpis.find(k => k.key === 'pipeline');
    const opps = data.kpis.find(k => k.key === 'openOpps');
    const pipeStr = pipe ? formatValue(pipe.value, pipe.format) : '—';
    const oppStr = opps ? formatValue(opps.value, opps.format) : '—';
    return `Your book holds ${pipeStr} open pipeline across ${oppStr} opportunities. Recent client touchpoints are running light — schedule outreach to keep relationships warm and move stalled deals this quarter.`;
  };

  // ── Generative-chip helpers ──────────────────────────────────
  const speakOrToast = (text: string) => {
    if (!speech.supported) {
      toast('Not supported', 'This browser has no speech synthesis');
      return;
    }
    speech.toggle(text);
  };

  const queueContext = () =>
    queueItems
      .map(c => `${c.clientName} · ${c.tier ?? 'watch'} · ${Math.round((c.score ?? 0) * 100)}% · ${c.reason}`)
      .join('\n');

  const queueFallback = () => {
    const top = queueItems.slice(0, 4);
    const lines = top.map(
      (c, i) => `${i + 1}. ${c.clientName} — ${c.reason} (priority ${Math.round((c.score ?? 0) * 100)}%).`,
    );
    return `Your queue is ranked by AI priority score, blending relationship value, urgency, and recent signals.\n\n${lines.join('\n')}\n\nHighest-scoring clients surface first so your earliest hours go to the accounts most likely to move today.`;
  };

  const stalledContext = () =>
    data.pipeline
      .filter(p => p.propensity < 0.7)
      .map(p => `${p.clientName} · ${p.name} · ${p.stage} · ${Math.round(p.propensity * 100)}% · $${p.amount}`)
      .join('\n');

  const stalledFallback = () => {
    const stalled = data.pipeline.filter(p => p.propensity < 0.7).sort((a, b) => b.amount - a.amount).slice(0, 4);
    if (!stalled.length) return 'No stalled deals — every open opportunity is above a 70% propensity to close.';
    const lines = stalled.map(
      p => `• ${p.clientName} — ${p.name} (${p.stage}), ${formatValue(p.amount, 'currencyCompact')} at ${Math.round(p.propensity * 100)}% propensity.`,
    );
    return `${pipelineNarrative()}\n\nLargest at-risk deals:\n${lines.join('\n')}\n\nEach has slipped below a 70% close propensity — prioritize a next touch to keep them from aging out.`;
  };

  const draftRows = (): DraftRow[] =>
    [...today, ...week].map(c => ({
      clientId: c.clientId,
      clientName: c.clientName,
      subject: `Follow up: ${c.clientName}`,
      body: `Reach out to ${c.clientName} — ${c.reason}. Suggested next step: ${c.action}.`,
    }));

  const draftsContext = () => draftRows().map(d => `${d.clientName}: ${d.body}`).join('\n');

  const openAi = (task: 'queue_rationale' | 'pipeline_summary', title: string, prompt: string, context: string, fallback: string) =>
    setAiModal({ open: true, title, task, prompt, context, fallback });

  // ── Row-click routing. In the cockpit view every center row drives the
  //    right context panel; in the classic stacked view it opens the existing
  //    modal/popup. Keeping both behaviors behind these helpers lets the body
  //    fragments below stay single-sourced across the two layouts.
  // KPI / pulse click routing. In the cockpit the detail boxes are gone, so a
  // KPI card (or the pulse inlay) opens the matching drill-in explorer; in the
  // classic stacked view it smooth-scrolls to the full-page section as before.
  const kpiClick = (key: string) => {
    if (view === 'cockpit') {
      const target = KPI_EXPLORER[key];
      if (target) { setExplorer(target); return; }
    }
    scrollToId(KPI_TARGET[key] ?? 'pipeline');
  };

  const onScheduleOpen = (item: ScheduleItem) => {
    if (view === 'cockpit') {
      if (item.kind === 'meeting' || item.kind === 'call') selectMeetingPanel(item);
      else selectTaskPanel(item);
      return;
    }
    setDetailItem(item);
  };

  // Intercept the queue row's "open quick view" in cockpit mode → select the
  // client into the panel instead of opening the modal. The action-rail buttons
  // (why/prep/call/email/task) still flow through `open` as normal.
  const queueOpen = (type: ModalKind, name: string, id?: string, subject?: string, toAddress?: string) => {
    if (view === 'cockpit' && type === 'quickview') {
      selectClientPanel(name, id);
      return;
    }
    open(type, name, id, subject, toAddress);
  };

  // Quick-prompt routing for the panel's default-state "Ask Agentforce" chips.
  const askPrompt = (key: string) => {
    if (key === 'overnight') {
      openAi('queue_rationale', 'What changed overnight',
        'Summarize what changed across this book overnight in 3-4 sentences: new signals, emerging risks, and fresh opportunities.',
        queueContext(), queueFallback());
    } else if (key === 'prep') {
      openAi('pipeline_summary', 'Meetings needing prep',
        'Which of today’s meetings and deals need the most preparation, and what should I focus on for each? 3-4 sentences.',
        stalledContext(), stalledFallback());
    } else {
      openAi('queue_rationale', 'Which accounts need attention',
        'Which accounts need attention today and why? List the top 3-4 with the single most important reason for each.',
        queueContext(), queueFallback());
    }
  };

  const panelHandlers: WorkspacePanelHandlers = {
    onClear: () => setSelection({ kind: 'none' }),
    onOpenClient: id => openFull(id),
    onPrep: (name, id) => open('prep', name, id),
    onSchedule: (name, id, subject) => open('schedule', name, id, subject ?? 'Call'),
    onTask: (name, id, subject) => open('task', name, id, subject),
    onEmail: (name, id) => open('email', name, id),
    onAsk: askPrompt,
    onAgenda: id => {
      const item = data.schedule.find(s => s.id === id);
      if (item) onScheduleOpen(item);
    },
    // "+ Add" beside the agenda header — open the matching create modal, keyed
    // off the banker (no client preselected). Same entry points as the classic
    // view's "+ Task" / "+ Meeting" schedule controls.
    onNewTask: () => open('task', data.bankerName),
    onNewSchedule: () => open('schedule', data.bankerName, undefined, 'Meeting'),
    // "View all →" beside the panel's Life events section — open the explorer.
    onViewLifeEvents: () => setExplorer('lifeEvents'),
    // "+ New" beside the panel's Life events section — open the create modal.
    onNewLifeEvent: showNewLifeEvent,
    // "View all →" beside Top risks & opportunities — open the at-risk explorer
    // (same target as the Priority Queue card's "View all →").
    onViewAtRisk: () => setExplorer('atRisk'),
    onSoft: (title, message) => toast(title, message),
  };

  // Default-state payload for the right panel — AI brief + pulse + agenda +
  // top focus + quick prompts. Rebuilt each render from the live dashboard.
  const workspaceBrief: WorkspaceBrief = {
    greeting: `Today · ${data.dateLabel}`,
    headline: data.aiBriefHeadline,
    narrative: data.aiBrief,
    confidencePct: data.confidencePct,
    pulse: [
      { label: 'Wins · 30d', value: '$0' },
      { label: 'Activity · 7d', value: String(data.schedule.length) },
    ],
    agenda: data.schedule.map(s => ({ id: s.id, time: s.time, title: s.title, kind: s.kind, client: s.clientName })),
    // Top risks & opportunities — each row leads with the client's health
    // ScoreRing (same as the bottom-band At-Risk Clients card), a one-line
    // reason (the "why it's here"), and a click that selects the client into
    // this same panel's 360 view.
    focus: data.callList.slice(0, 4).map(c => {
      const h = healthFor(c);
      return {
        label: c.clientName,
        sub: c.reason,
        ring: { value: h, tone: healthTone(h) },
        // Same readout as the bottom-band At-Risk Clients card: the score
        // number + red week-over-week drop, both derived in healthFor/healthDropFor.
        health: { score: h, drop: healthDropFor(c) },
        tone: c.severity === 'high' ? 'risk' : c.severity === 'medium' ? 'warn' : 'accent',
        onClick: () => selectClientPanel(c.clientName, c.clientId),
      } as const;
    }),
    // Life events → planning opportunities, so they surface even though the
    // cockpit's Life events detail box is gone. Click opens the client 360.
    lifeEvents: data.lifeEvents.slice(0, 4).map(e => {
      // Per-event-type icon + color, matching the bottom-band Life events card
      // (job change / graduation / new child / home purchase / retirement / marriage).
      const st = lifeEventStyle(e.event);
      return {
        label: `${e.clientName} · ${e.event}`,
        sub: e.opportunity,
        meta: e.when,
        icon: st.icon,
        iconChip: st.chip,
        tone: 'ai',
        onClick: () => selectClientPanel(e.clientName, e.clientId),
      } as const;
    }),
    prompts: [
      { key: 'overnight', label: 'What changed overnight?' },
      { key: 'attention', label: 'Which accounts need attention?' },
      { key: 'prep', label: 'What meetings need prep?' },
    ],
  };

  /* ── Section bodies (defined once, arranged differently per view) ──
     Each body is the section's content WITHOUT its heading, so the two
     layout branches below can wrap it in either a full-width <SectionHead>
     block (current) or a compact column card (cockpit) without duplicating
     any markup. */

  const kpiGrid = (
    <div className="@container/kpis">
    <div className="grid grid-cols-2 gap-3.5 @[560px]/kpis:grid-cols-3 @[900px]/kpis:grid-cols-5">
      {data.kpis.map(k => (
        <KpiCard
          key={k.key}
          label={k.label}
          value={formatValue(k.value, k.format)}
          note={k.note}
          trend={k.trend}
          risk={RISK_KPIS.has(k.key)}
          onClick={() => kpiClick(k.key)}
        />
      ))}
    </div>
    </div>
  );

  // Health-page variant: all KPIs on ONE line as a compact vitals strip. Steps
  // up to a 6th column at xl so the 6-KPI set doesn't orphan Active Goals onto a
  // second row (grid-cols-5 wraps the 6th). Falls back to 5/3/2 on narrower
  // content regions so it never overflows.
  // The strip holds six cards, so it swaps Opportunities (a growth number, and
  // already the Pipeline card's note) for the S1 Gong call-tone count. Picked by
  // key like the vitals; falls back to the full set when a key is missing.
  const HEALTH_KEYS = ['pipeline', 'leads', 'openCases', 'atRisk', 'callTone', 'goals'];
  const healthKpis = HEALTH_KEYS.map(key => data.kpis.find(k => k.key === key)).filter(Boolean) as typeof data.kpis;
  const kpiGridWide = (
    <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
      {(healthKpis.length === HEALTH_KEYS.length ? healthKpis : data.kpis).map(k => (
        <KpiCard
          key={k.key}
          label={k.label}
          value={formatValue(k.value, k.format)}
          note={k.note}
          trend={k.trend}
          risk={RISK_KPIS.has(k.key)}
          onClick={() => kpiClick(k.key)}
        />
      ))}
    </div>
  );

  // Growth-page variant: the book's upside in one row: pipeline, opportunities,
  // leads, the S3 offer model's modeled uplift and R1 CoreLogic home equity. Picked by key like the others.
  const GROWTH_KEYS = ['pipeline', 'openOpps', 'leads', 'uplift', 'homeEquity'];
  const growthKpis = GROWTH_KEYS.map(key => data.kpis.find(k => k.key === key)).filter(Boolean) as typeof data.kpis;
  const kpiGridGrowth = (
    <div className="@container/gkpis">
    <div className="grid grid-cols-2 gap-3.5 @[560px]/gkpis:grid-cols-3 @[900px]/gkpis:grid-cols-5">
      {growthKpis.map(k => (
        <KpiCard
          key={k.key}
          label={k.label}
          value={formatValue(k.value, k.format)}
          note={k.note}
          trend={k.trend}
          onClick={() => kpiClick(k.key)}
        />
      ))}
    </div>
    </div>
  );

  // Cockpit vitals: the four headline metrics as sparkline cards (mockup order:
  // Pipeline · Leads & referrals · At-Risk · Active Goals). Chosen from data.kpis
  // by key so it survives a KPI-set change; falls back to the first four.
  // Pipeline & Opportunities are consolidated into one card here (the pipeline
  // card carries the open-opportunity count in its note), freeing a slot for the
  // Leads & referrals vital. `openOpps` still lives in data.kpis for the classic
  // 5-KPI grid and pipelineNarrative().
  // Net Flow (weekly Snowflake transactions) holds a vital slot.
  const VITAL_KEYS = ['pipeline', 'leads', 'atRisk', 'netFlow'];
  const vitalKpis = VITAL_KEYS.map(key => data.kpis.find(k => k.key === key)).filter(Boolean) as typeof data.kpis;
  const kpiGridVitals = (
    <div className="@container/vitals">
    <div className="grid grid-cols-2 gap-3.5 @[640px]/vitals:grid-cols-4">
      {(vitalKpis.length ? vitalKpis : data.kpis.slice(0, 4)).map(k => (
        <VitalCard
          key={k.key}
          label={k.label}
          value={formatValue(k.value, k.format)}
          note={k.note}
          deltaPct={k.deltaPct}
          trend={k.trend}
          risk={RISK_KPIS.has(k.key)}
          onClick={() => kpiClick(k.key)}
        />
      ))}
    </div>
    </div>
  );

  const scheduleControls = (
    <>
      <Button size="sm" variant="ghost" onClick={() => open('task', data.bankerName)}>+ Task</Button>
      <Button size="sm" variant="ghost" onClick={() => open('schedule', data.bankerName, undefined, 'Meeting')}>+ Meeting</Button>
    </>
  );
  const scheduleBody = <ScheduleTable items={tagSchedule(data.schedule)} onOpen={onScheduleOpen} />;

  const queueControls = <AskChip onClick={() => setDraftsOpen(true)}>Draft all follow-ups</AskChip>;
  const queueBody = (
    <>
      <QueueGroup label="Today" count={today.length} tier="Critical" tierClass="text-risk">
        {today.map(c => (
          <QRow key={c.id} item={c} rank={rankOf(c)} onOpen={queueOpen} />
        ))}
      </QueueGroup>
      {week.length > 0 && (
        <QueueGroup
          label="This week"
          count={week.length}
          tier="Important"
          tierClass="text-warn"
          action={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => week[0] && open('prep', week[0].clientName, week[0].clientId)}
            >
              Prep all {week.length}
            </Button>
          }
        >
          {week.map(c => (
            <QRow key={c.id} item={c} rank={rankOf(c)} onOpen={queueOpen} />
          ))}
        </QueueGroup>
      )}
      {watch.length > 0 && (
        <QueueGroup label="Watch" count={watch.length} tier="Lower urgency" tierClass="text-muted">
          {watch.map(c => (
            <QRow key={c.id} item={c} rank={rankOf(c)} onOpen={queueOpen} />
          ))}
        </QueueGroup>
      )}
    </>
  );

  const actionsControls = (
    <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{visibleRecs.length} pending</span>
  );
  // `capped` trims the card list to the reveal window and appends a footer — used
  // in the cockpit column to hold its height; the classic view passes all cards.
  // `withHeader` folds the section title INTO the top of the box as its first
  // row (same header-inside-box chrome as PriorityQueueCard) so the cockpit reads
  // as one continuous panel instead of a header card floating above the list.
  const buildActionsBody = (capped: boolean, withHeader = false) => {
    const recs = capped ? recsReveal.visible : visibleRecs;
    if (!visibleRecs.length) {
      return <p className="rounded-card border border-line bg-surface p-6 text-[13px] text-muted">All recommendations handled. Nice work.</p>;
    }
    // One bordered box: an optional header row, flat cards stacked with `divide-y`
    // rules between them, and the reveal footer as the final divided row (replaces
    // the old separate-card-per-action look).
    return (
      // Own the scroll anchor only when standing alone (cockpit). In the classic
      // view an outer <section id="actions"> wraps this, so don't duplicate the id.
      <div id={withHeader ? 'actions' : undefined} className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {withHeader && (
          <div className="border-b border-line px-5 pb-3.5 pt-4">
            <div className="flex items-end gap-2.5">
              <div className="min-w-0">
                <div className="truncate font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint">Agentforce · pre-drafted</div>
                <h2 className="mt-0.5 font-display text-[19px] font-semibold tracking-tight">Recommended Actions</h2>
              </div>
              <div className="ml-auto flex flex-none items-center gap-2">{actionsControls}</div>
            </div>
          </div>
        )}
        {/* line-strong, not line: in light mode --wp-border is near-white (a
            raised-edge highlight for cards on the gray page) and vanishes as an
            INTERNAL divider on the white box. line-strong is the visible hairline. */}
        <div className="divide-y divide-line-strong">
          {recs.map(rec => (
            <RecommendationCard
              key={rec.id}
              rec={rec}
              flat
              onOpenClient={() => open('quickview', rec.clientName, rec.clientId)}
              onDismiss={() => {
                setDismissed(s => new Set(s).add(rec.id));
                toast('Dismissed', 'Recommendation removed — model will learn from this');
              }}
              onEdit={() => editRec(rec)}
              onApprove={() => void approveRec(rec)}
            />
          ))}
        </div>
        {capped && <RevealFooter reveal={recsReveal} noun="actions" />}
      </div>
    );
  };
  const actionsBody = buildActionsBody(false);

  const lifeEventsBody = (
    <SectionPanel
      icon="lifeEvent"
      label="Life events across your book"
      right={
        <button
          type="button"
          onClick={showNewLifeEvent}
          className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted transition hover:border-accent-border hover:text-fg"
        >
          + New
        </button>
      }
    >
      {data.lifeEvents.map(e => (
        <LifeRow key={e.id} event={e} onClick={() => (view === 'cockpit' ? selectClientPanel(e.clientName, e.clientId) : showLifeEventDetail(e))} />
      ))}
    </SectionPanel>
  );

  const alertsBody = (
    <SectionPanel icon="alerts" label="Alerts & signals" right={<LinkBtn>{data.alerts.length} open</LinkBtn>}>
      {data.alerts.map(a => (
        <AlertRow key={a.id} alert={a} onClick={() => (view === 'cockpit' ? selectClientPanel(clientFromAlert(a.title)) : showAlertDetail(a))} />
      ))}
    </SectionPanel>
  );

  const pipelineControls = (
    <AskChip
      onClick={() =>
        openAi(
          'pipeline_summary',
          'Stalled deals',
          'Summarize the largest stalled deals below in 3-4 sentences and suggest the single next move for each.',
          stalledContext(),
          stalledFallback(),
        )
      }
    >
      Summarize stalled deals
    </AskChip>
  );
  const pipelineBody = (
    <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <table className="w-full table-fixed text-[13px]">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[30%]" />
          <col className="w-[18%]" />
          <col className="w-[16%]" />
          <col className="w-[12%]" />
        </colgroup>
        <thead>
          <tr>
            <Th>Client</Th>
            <Th>Opportunity</Th>
            <Th>Stage</Th>
            <Th>Propensity</Th>
            <Th align="right">Amount</Th>
          </tr>
        </thead>
        <tbody>
          {pipelineReveal.visible.map(p => (
            <PipeRow key={p.id} item={p} onClick={() => (view === 'cockpit' ? selectOpportunityPanel(p) : showPipelineDetail(p))} />
          ))}
        </tbody>
      </table>
      <RevealFooter reveal={pipelineReveal} noun="deals" />
    </div>
  );

  const leadsBody = (
    <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <table className="w-full table-fixed text-[13px]">
        <colgroup>
          <col className="w-[34%]" />
          <col className="w-[28%]" />
          <col className="w-[22%]" />
          <col className="w-[16%]" />
        </colgroup>
        <thead>
          <tr>
            <Th>Name</Th>
            <Th>Source</Th>
            <Th>Status</Th>
            <Th align="right">Value</Th>
          </tr>
        </thead>
        <tbody>
          {leadsReveal.visible.map(l => (
            <LeadRow key={l.id} lead={l} onClick={() => (l.intro ? showLead(l) : open('email', l.name, undefined, undefined, l.email))} />
          ))}
        </tbody>
      </table>
      <RevealFooter reveal={leadsReveal} noun="leads" />
    </div>
  );

  const pulseBody = (
    <SectionPanel
      icon="pulse"
      label="Portfolio pulse"
      right={
        <button
          type="button"
          onClick={() => speakOrToast(pipelineNarrative())}
          className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted transition hover:text-fg"
        >
          {speech.speaking ? '❚❚ Stop' : '▷ Listen'}
        </button>
      }
      padded
    >
      <p className="mb-4 max-w-[80ch] text-[14.5px] leading-relaxed text-fg">{pipelineNarrative()}</p>
      <div className="grid grid-cols-2 gap-3.5">
        <PulseCard label="Wins · 30d" value="$0" note="No closes logged in the last 30 days." />
        <PulseCard label="Activity · 7d" value={String(data.schedule.length)} note="Low volume — schedule touchpoints." />
      </div>
    </SectionPanel>
  );

  // Slim full-width variant for the cockpit vitals row — narrative on the left,
  // the two pulse stats inline on the right, so it reads as a single strip
  // under the KPI cards instead of a tall side panel.
  const pulseStrip = (
    <div className="rounded-card border border-line bg-surface px-5 py-3.5 shadow-card">
      {/* Label as a header row on top so the narrative + metrics get the full
          container width on a single line below it (fewer wraps, less height).
          The header is a button in the cockpit → opens the Pipeline Movement
          explorer (the pulse's drill-in), matching the KPI-card behavior. */}
      <button
        type="button"
        onClick={() => setExplorer('pipelineMovement')}
        className="flex items-center gap-2 text-left transition hover:opacity-80"
      >
        <Icon name="pulse" size={14} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">Portfolio pulse</b>
        <span className="font-mono text-[10.5px] text-accent">View all →</span>
      </button>
      <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <p className="min-w-[240px] flex-1 text-[13px] leading-snug text-muted">{pipelineNarrative()}</p>
        <div className="flex flex-none items-center gap-5">
          <PulseStat label="Wins · 30d" value="$0" />
          <span className="h-8 w-px bg-line" />
          <PulseStat label="Activity · 7d" value={String(data.schedule.length)} />
          <button
            type="button"
            onClick={() => speakOrToast(pipelineNarrative())}
            className="ml-1 font-mono text-[11px] uppercase tracking-[0.06em] text-muted transition hover:text-fg"
          >
            {speech.speaking ? '❚❚ Stop' : '▷ Listen'}
          </button>
        </div>
      </div>
    </div>
  );

  // R2 — CoreLogic flood / wildfire exposure across the book (Health tab).
  const risk = data.propertyRisk;
  const propertyRiskCard = risk && risk.homes > 0 && (
    <div className="rounded-card border border-line bg-surface px-5 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="alerts" size={14} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">Property risk exposure</b>
        <span className="font-mono text-[10.5px] text-faint">CoreLogic · latest quarter{risk.scope === 'org' ? ' · org-wide' : ''}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <p className="min-w-[240px] flex-1 text-[13px] leading-snug text-muted">
          {risk.homes.toLocaleString('en-US')} client homes sit in a high-risk flood zone or score 70+ on wildfire:{' '}
          {formatValue(risk.homeValue, 'currencyCompact')} of property carrying {formatValue(risk.mortgage, 'currencyCompact')} of mortgage.
          An insurance review / proactive check-in list, not a credit flag.
        </p>
        <div className="flex flex-none items-center gap-5">
          <PulseStat label="Flood zone" value={risk.flood.toLocaleString('en-US')} />
          <span className="h-8 w-px bg-line" />
          <PulseStat label="Wildfire 70+" value={risk.wildfire.toLocaleString('en-US')} />
          <span className="h-8 w-px bg-line" />
          <PulseStat label="Both" value={risk.both.toLocaleString('en-US')} tone="warn" />
        </div>
      </div>
      {risk.rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {risk.rows.map(h => (
            <li key={h.accountId}>
              <button
                type="button"
                onClick={() => open('quickview', h.clientName ?? 'Client', h.accountId)}
                className="flex w-full items-center gap-3 py-2 text-left transition hover:opacity-80"
              >
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{h.clientName}</span>
                <span className={`font-mono text-[11px] ${h.floodZone && h.wildfire >= 70 ? 'text-risk' : 'text-warn'}`}>{propertyHazards(h)}</span>
                <span className="w-[150px] flex-none text-right font-mono text-[11px] text-muted">
                  {formatValue(h.value, 'currencyCompact')} {h.propertyType.toLowerCase() || 'home'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  // R6 — recognized clients on product pages, the book's latest week of activity (Growth tab).
  const web = data.webEngagement;
  const webStale = !!web && isWebEngagementStale(web);
  const webDay = (ts: string) => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const webEngagementCard = web && web.rows.length > 0 && (
    <div className="rounded-card border border-line bg-surface px-5 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="pulse" size={14} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">Browsing product pages</b>
        <span className="font-mono text-[10.5px] text-faint">
          Website · recognized visitors · 7 days to {new Date(web.windowEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}{web.scope === 'org' ? ' · org-wide' : ''}
        </span>
      </div>
      {webStale ? (
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-[13px] leading-snug text-muted">
            <b className="font-semibold text-fg">No recent identified visits.</b> The last product view tied to a client was{' '}
            {webDay(web.windowEnd)}, {webEngagementAgeDays(web).toLocaleString('en-US')} days ago. Anonymous visitors can't be matched to the book.
          </p>
          <button
            type="button"
            onClick={() => setShowStaleWeb(v => !v)}
            aria-expanded={showStaleWeb}
            className="flex-none font-mono text-[11px] text-accent transition hover:underline"
          >
            {showStaleWeb ? 'Hide' : 'Show'} the week to {webDay(web.windowEnd)}
          </button>
        </div>
      ) : (
        <p className="mt-2 text-[13px] leading-snug text-muted">
          {web.clients.toLocaleString('en-US')} household{web.clients === 1 ? '' : 's'} viewed product pages {web.views.toLocaleString('en-US')} times. Repeat views of one product
          are a buying signal — follow up while it's fresh.
        </p>
      )}
      {(!webStale || showStaleWeb) && (
      <ul className="mt-3 divide-y divide-line border-t border-line">
        {web.rows.map(r => (
          <li key={r.accountId} className="flex items-center gap-3">
            {/* The name opens the quick view; the rest of the row opens the prefilled
                follow-up Task on Follow-up rows (quick view otherwise). */}
            <button
              type="button"
              onClick={() => open('quickview', r.clientName ?? 'Client', r.accountId)}
              className="min-w-0 truncate py-2 text-left text-[13px] font-semibold text-fg transition hover:underline"
            >
              {r.clientName}
            </button>
            {r.householdAccounts > 1 && (
              <span
                className="flex-none font-mono text-[10.5px] text-faint"
                title="One device resolves to several of this book's accounts in the same household"
              >
                household · {r.householdAccounts} accounts
              </span>
            )}
            <button
              type="button"
              onClick={() => needsBrowsingFollowUp(r)
                ? setModal({ type: 'task', name: r.clientName ?? 'Client', id: r.accountId, subject: browsingAction(r), dueDate: browsingFollowUpDue(), comments: browsingReason(r), priority: isBrowsingNow(r) ? 'High' : 'Normal' })
                : open('quickview', r.clientName ?? 'Client', r.accountId)}
              title={needsBrowsingFollowUp(r) ? 'Create a product follow-up task' : undefined}
              className="flex flex-1 items-center justify-end gap-3 py-2 text-left transition hover:opacity-80"
            >
              {needsBrowsingFollowUp(r) && (
                <span className="flex-none rounded-full bg-accent-bg px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-accent">
                  {isBrowsingNow(r) ? 'Now' : 'Follow up'}
                </span>
              )}
              <span className="min-w-0 truncate font-mono text-[11px] text-muted">
                {r.products.slice(0, 2).map(p => `${p.product} ×${p.views}`).join(' · ')}
                {r.products.length > 2 ? ` · +${r.products.length - 2}` : ''}
              </span>
              <span className="w-[70px] flex-none text-right font-mono text-[11px] text-muted">
                {new Date(r.lastSeen).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      )}
    </div>
  );

  // R5 — checking + savings at other banks, and who's moving money there this month (Health tab).
  const attrition = data.depositAttrition;
  const depositAttritionCard = attrition && attrition.clients > 0 && (
    <div className="rounded-card border border-line bg-surface px-5 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="alerts" size={14} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">Deposits leaving to other banks</b>
        <span className="font-mono text-[10.5px] text-faint">Plaid held-away · latest month{attrition.scope === 'org' ? ' · org-wide' : ''}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <p className="min-w-[240px] flex-1 text-[13px] leading-snug text-muted">
          {attrition.clients.toLocaleString('en-US')} clients keep {formatValue(attrition.balance, 'currencyCompact')} in checking and savings elsewhere;{' '}
          {attrition.leaving.toLocaleString('en-US')} moved more money there this month ({formatValue(attrition.outflow, 'currencyCompact')}).{' '}
          {attrition.retention.toLocaleString('en-US')} are sending {formatValue(RETENTION_FLOW_USD, 'currencyCompact')}+ a month — a rate-match / consolidation call.
        </p>
        <div className="flex flex-none items-center gap-5">
          <PulseStat label="Held away" value={formatValue(attrition.balance, 'currencyCompact')} />
          <span className="h-8 w-px bg-line" />
          <PulseStat label="Leaving / mo" value={formatValue(attrition.outflow, 'currencyCompact')} tone="warn" />
          <span className="h-8 w-px bg-line" />
          <PulseStat label={`${formatValue(RETENTION_FLOW_USD, 'currencyCompact')}+ / mo`} value={attrition.retention.toLocaleString('en-US')} />
        </div>
      </div>
      {attrition.rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {attrition.rows.map(r => (
            <li key={r.accountId} className="flex items-center gap-3">
              {/* The name opens the quick view; the rest of the row opens the prefilled
                  retention Task on Retain rows (quick view otherwise). */}
              <button
                type="button"
                onClick={() => open('quickview', r.clientName ?? 'Client', r.accountId)}
                className="min-w-0 truncate py-2 text-left text-[13px] font-semibold text-fg transition hover:underline"
              >
                {r.clientName}
              </button>
              <button
                type="button"
                onClick={() => needsRetentionCall(r)
                  ? setModal({ type: 'task', name: r.clientName ?? 'Client', id: r.accountId, subject: DEPOSIT_RETENTION, dueDate: retentionCallDue(), comments: retentionCallReason(r), priority: retentionCallPriority(r) })
                  : open('quickview', r.clientName ?? 'Client', r.accountId)}
                title={needsRetentionCall(r) ? 'Create a deposit retention task' : undefined}
                className="flex flex-1 items-center justify-end gap-3 py-2 text-left transition hover:opacity-80"
              >
                {needsRetentionCall(r) && (
                  <span className="flex-none rounded-full bg-warn-bg px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-warn">
                    Retain
                  </span>
                )}
                <span className={`font-mono text-[11px] ${needsRetentionCall(r) ? 'text-warn' : 'text-muted'}`}>
                  +{formatValue(r.monthlyFlow, 'currencyCompact')}/mo
                </span>
                <span className="w-[170px] flex-none truncate text-right font-mono text-[11px] text-muted">
                  {r.institution} · {formatValue(r.balance, 'currencyCompact')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  // R3 — Claritas financial stress that has persisted, corroborated by overdraft fees (Health tab).
  const stress = data.financialStress;
  const financialStressCard = stress && stress.highNow > 0 && (
    <div className="rounded-card border border-line bg-surface px-5 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="alerts" size={14} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">Financial-stress watchlist</b>
        <span className="font-mono text-[10.5px] text-faint">Claritas · last 6 months + overdraft fees 30d{stress.scope === 'org' ? ' · org-wide' : ''}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <p className="min-w-[240px] flex-1 text-[13px] leading-snug text-muted">
          {stress.highNow.toLocaleString('en-US')} clients are flagged high-stress this month, but the monthly flag churns;{' '}
          {stress.persistent.toLocaleString('en-US')} have carried it {PERSISTENT_MONTHS}+ of the last 6 months.
          {stress.lifeStages[0] ? ` Most are ${stress.lifeStages[0].stage} (${stress.lifeStages[0].count.toLocaleString('en-US')}).` : ''}{' '}
          A hardship-support check-in list (relief options, fee waivers), not a collections flag.
        </p>
        <div className="flex flex-none items-center gap-5">
          <PulseStat label="High now" value={stress.highNow.toLocaleString('en-US')} />
          <span className="h-8 w-px bg-line" />
          <PulseStat label={`${PERSISTENT_MONTHS}+ months`} value={stress.persistent.toLocaleString('en-US')} tone="warn" />
          <span className="h-8 w-px bg-line" />
          <PulseStat label="+ Overdraft" value={stress.withFees.toLocaleString('en-US')} />
        </div>
      </div>
      {stress.rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {stress.rows.map(r => (
            <li key={r.accountId} className="flex items-center gap-3">
              {/* The name always opens the quick view; the rest of the row opens the
                  prefilled hardship Task on Check-in rows (quick view otherwise). */}
              <button
                type="button"
                onClick={() => open('quickview', r.clientName ?? 'Client', r.accountId)}
                className="min-w-0 truncate py-2 text-left text-[13px] font-semibold text-fg transition hover:underline"
              >
                {r.clientName}
              </button>
              <button
                type="button"
                onClick={() => needsHardshipCheckIn(r)
                  ? setModal({ type: 'task', name: r.clientName ?? 'Client', id: r.accountId, subject: HARDSHIP_CHECK_IN, dueDate: hardshipCheckInDue(), comments: hardshipCheckInReason(r), priority: hardshipCheckInPriority(r) })
                  : open('quickview', r.clientName ?? 'Client', r.accountId)}
                title={needsHardshipCheckIn(r) ? 'Create a hardship check-in task' : undefined}
                className="flex flex-1 items-center justify-end gap-3 py-2 text-left transition hover:opacity-80"
              >
                {needsHardshipCheckIn(r) && (
                  <span className="flex-none rounded-full bg-warn-bg px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-warn">
                    Check-in
                  </span>
                )}
                <span className={`font-mono text-[11px] ${needsHardshipCheckIn(r) ? 'text-warn' : 'text-muted'}`}>
                  High {r.monthsHigh}/6 mo{r.overdraftFees ? ` · ${r.overdraftFees} overdraft` : ''}
                </span>
                <span className="w-[150px] flex-none truncate text-right font-mono text-[11px] text-muted">{r.lifeStage}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  // R4 — Claritas life-stage mix: donut of the book by life stage, each stage's
  // mortgage / investment / wealth propensity and its strongest lean.
  const mix = data.lifeStageMix;
  const STAGE_COLORS = ['#0d9488', '#3b82f6', '#8b5cf6', '#f59e0b', '#10b981', '#f43f5e', '#64748b', '#0ea5e9'];
  const topStage = mix?.rows[0];
  const lifeStageCard = mix && mix.clients > 0 && (
    <div className="rounded-card border border-line bg-surface px-5 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="pipeline" size={14} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">Life-stage mix</b>
        <span className="font-mono text-[10.5px] text-faint">Claritas · latest month{mix.scope === 'org' ? ' · org-wide' : ''}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex-none">
          <DonutChart
            slices={mix.rows.map((r, i) => ({ label: r.stage, value: r.clients, color: STAGE_COLORS[i % STAGE_COLORS.length] }))}
            size={150}
            thickness={20}
            centerValue={formatValue(mix.clients, 'number')}
            centerLabel="Profiled"
            legend={false}
          />
        </div>
        <div className="min-w-[300px] flex-1">
          <div className="grid grid-cols-[minmax(0,1fr)_56px_56px_56px_76px] gap-x-2 border-b border-line pb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
            <span>Stage</span>
            <span className="text-right">Mortg.</span>
            <span className="text-right">Invest</span>
            <span className="text-right">Wealth</span>
            <span className="text-right">Lean</span>
          </div>
          <ul className="divide-y divide-line">
            {mix.rows.map((r, i) => (
              <li key={r.stage} className="grid grid-cols-[minmax(0,1fr)_56px_56px_56px_76px] items-center gap-x-2 py-1.5 font-mono text-[11px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: STAGE_COLORS[i % STAGE_COLORS.length] }} />
                  <span className="truncate font-sans text-[12.5px] font-semibold text-fg">{r.stage}</span>
                  <span className="flex-none text-muted">{r.clients.toLocaleString('en-US')}</span>
                </span>
                {(['mortgage', 'invest', 'wealth'] as const).map(k => (
                  <span key={k} className={`text-right ${r.lean === k ? 'font-semibold text-fg' : 'text-muted'}`}>{Math.round(r[k])}</span>
                ))}
                <span className="text-right text-accent">{LEAN_LABEL[r.lean]}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-none items-center gap-5 self-center">
          <PulseStat label={`Mortgage ${PROPENSITY_READY}+`} value={mix.mortgageReady.toLocaleString('en-US')} />
          <span className="h-8 w-px bg-line" />
          <PulseStat label={`Invest ${PROPENSITY_READY}+`} value={mix.investReady.toLocaleString('en-US')} />
        </div>
      </div>
      {topStage && (
        <p className="mt-2 text-[12.5px] leading-snug text-muted">
          Largest segment: <b className="text-fg">{topStage.stage}</b>, {topStage.clients.toLocaleString('en-US')} clients leaning{' '}
          {LEAN_LABEL[topStage.lean].toLowerCase()} ({Math.round(topStage[topStage.lean])}). Propensities are Claritas scores, 0–100 averages per stage.
        </p>
      )}
      {mix.mortgageLeads.length > 0 && (
        <>
          <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.08em] text-faint">
            Young Families · mortgage {PROPENSITY_READY}+ ·{' '}
            {mix.mortgageLeads.length} of {formatValue(mix.rows.find(s => s.stage === 'Young Families')?.mortgageReady ?? mix.mortgageLeads.length, 'number')}
            {' '}· in your queue
          </p>
          <ul className="mt-1 divide-y divide-line border-t border-line">
            {mix.mortgageLeads.map(r => (
              <li key={r.accountId} className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => open('quickview', r.clientName ?? 'Client', r.accountId)}
                  className="min-w-0 truncate py-2 text-left text-[13px] font-semibold text-fg transition hover:underline"
                >
                  {r.clientName}
                </button>
                <button
                  type="button"
                  title={mortgageLeadAction(r)}
                  onClick={() => setModal({
                    type: 'task',
                    name: r.clientName ?? 'Client',
                    id: r.accountId,
                    subject: mortgageLeadAction(r),
                    dueDate: mortgageLeadDue(),
                    comments: mortgageLeadReason(r),
                    priority: mortgageLeadPriority(r),
                  })}
                  className="flex flex-1 items-center justify-end gap-3 py-2 text-left transition hover:opacity-80"
                >
                  <span className="flex-none rounded-full bg-accent-bg px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-accent">
                    Lead
                  </span>
                  <span className="flex-none rounded-full bg-track px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                    {mortgageLeadTag(r)}
                  </span>
                  {mortgageLeadLoan(r) && (
                    <span className="flex-none font-mono text-[11px] text-fg">{mortgageLeadLoan(r)}</span>
                  )}
                  <span className="w-[90px] flex-none text-right font-mono text-[11px] text-muted">
                    Mortgage {Math.round(r.score)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  // ── Compact AI Daily Brief strip (cockpit only) ──
  // The mockup's brief is a single dense line — icon + "AI Daily Brief" +
  // "Updated" chip + one sentence + "View full insights →" — NOT the tall hero
  // headline. It opens with the personalized welcome greeting restored from the
  // classic hero, then the dense brief line below it.
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const showRightNow = !!data.rightNow && !dismissed.has('rightNow');
  const briefStrip = (
    <div className="@container/brief rounded-card border border-line bg-surface-glass px-6 py-5 shadow-card">
      {/* Two columns like the classic hero: greeting + AI brief on the left,
          the "Right Now · your first move" card embedded on the right. Drops to
          one column (card below) when there's no room. */}
      <div className={`grid gap-6 ${showRightNow ? '@[720px]/brief:grid-cols-[1fr_340px]' : ''}`}>
        {/* ---- Left: welcome greeting + dense AI brief line, with the Portfolio
             Pulse strip pinned to the bottom (mt-auto) so it fills the space the
             taller Right Now card opens up beside it. ---- */}
        <div className="flex min-w-0 flex-col">
          <h1 className="font-display text-[26px] font-semibold leading-[1.1] tracking-tight">
            {greeting}{data.bankerName ? `, ${data.bankerName}` : ''} — <span className="text-gradient-ai">{data.aiBriefHeadline}</span>.
          </h1>
          <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Icon name="sparkle" size={15} className="text-ai" />
            <b className="text-[14px] font-semibold">AI Daily Brief</b>
            <span className="rounded-full bg-track px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
              Updated {data.dateLabel}
            </span>
            <button
              type="button"
              onClick={() =>
                openAi(
                  'queue_rationale',
                  'Full insights',
                  "Give the banker a full morning briefing on this book in 4-6 sentences: the clients needing attention today, the emerging risks, and the opportunities worth acting on now.",
                  queueContext(),
                  queueFallback(),
                )
              }
              className="ml-auto inline-flex items-center gap-1 font-mono text-[11.5px] text-accent transition hover:opacity-80"
            >
              View full insights →
            </button>
          </div>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg">
            <b className="font-semibold">{data.aiBriefHeadline}.</b> {data.aiBrief}
          </p>
          <div id="pulse" className="mt-auto scroll-mt-[82px] pt-5">{pulseStrip}</div>
        </div>

        {/* ---- Right: the embedded Right Now · your first move card ---- */}
        {showRightNow && (
          <RightNowCard
            item={data.rightNow!}
            onPrep={() => open('prep', data.rightNow!.clientName, data.rightNow!.clientId)}
            onSchedule={() => open('schedule', data.rightNow!.clientName, data.rightNow!.clientId, data.rightNow!.taskSubject)}
            onSnooze={() => {
              setDismissed(s => new Set(s).add('rightNow'));
              toast('Snoozed', 'Right Now item hidden for this session');
            }}
            onQuickView={() => open('quickview', data.rightNow!.clientName, data.rightNow!.clientId)}
          />
        )}
      </div>
    </div>
  );

  // ── Cross-sell / Upsell white-space (Growth mode) ──
  // Live clients × products heat map: owned cells from FSC holdings, scores and
  // value from the Snowflake offer model, reasons from Plaid held-away. Acting
  // on a row creates a real Opportunity. Anchored at #whitespace for the rail.
  const whitespaceSection = <CrossSellWhitespaceLive persona="retail" />;

  // ── Full-width supporting band (cockpit only) ──
  // The five secondary modules from the mockup, in a single responsive row:
  // Customer Goals · Pipeline Movement · Open Cases · Today's Agenda ·
  // Top Opportunities. Each is a slim card with a "View all →" head and clickable
  // rows that drive the right context panel. (Life events moved to the right
  // context panel — its explorer opens from the panel's section link — so this
  // band now surfaces upcoming customer goals instead.)
  const supportingBand = (
    <div className="@container/band">
    <div className="grid grid-cols-1 gap-px overflow-hidden rounded-card border border-line-strong bg-line-strong shadow-card @[560px]/band:grid-cols-3 @[900px]/band:grid-cols-5">
      {/* Customer Goals — upcoming FinancialGoals across the book (soonest due
          first), each with an urgency-colored chip. Click opens the read-only
          goal detail; "View all →" opens the Customer Goals explorer. */}
      <BandCard
        title="Customer Goals"
        onViewAll={() => setExplorer('customerGoals')}
        headerAction={
          <button
            type="button"
            onClick={showNewGoal}
            className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted transition hover:border-accent-border hover:text-fg"
          >
            + New
          </button>
        }
      >
        {data.customerGoals.slice(0, 4).map(g => {
          const st = customerGoalStyle(g.daysUntil);
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => showCustomerGoalDetail(g)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-2.5 rounded-[9px] px-2 py-2.5 text-left transition hover:bg-surface-muted"
            >
              <span className={`mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-[8px] ${st.chip}`}>
                <Icon name="metrics" size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-fg">{g.name}</span>
                <span className="mt-0.5 block truncate text-[11px] text-faint">
                  {(g.clientName || g.planName) ? `${g.clientName || g.planName} · ` : ''}{customerGoalDueLabel(g.daysUntil)}
                </span>
              </span>
            </button>
          );
        })}
      </BandCard>

      {/* Pipeline Movement */}
      <BandCard title="Pipeline Movement" onViewAll={() => setExplorer('pipelineMovement')}>
        {data.pipelineMovement.slice(0, 4).map(m => {
          const up = (m.deltaPct ?? 0) >= 0;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setExplorer('pipelineMovement')}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-[9px] px-2 py-2.5 text-left transition hover:bg-surface-muted"
            >
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">{m.label}</span>
              <span className="flex-none text-right font-semibold text-[12.5px] text-fg">{formatValue(m.amount, 'currencyCompact')}</span>
              {m.deltaPct != null && (
                <span className={`flex-none font-mono text-[11px] ${up ? 'text-ok' : 'text-risk'}`}>
                  {up ? '↑' : '↓'} {Math.abs(Math.round(m.deltaPct * 100))}%
                </span>
              )}
              {m.trend && <Sparkline points={m.trend} width={44} height={20} stroke={up ? 'var(--wp-pos)' : 'var(--wp-neg)'} className="flex-none opacity-90" />}
            </button>
          );
        })}
      </BandCard>

      {/* Open Cases — at-risk clients moved to the right context panel, so this
          slot now surfaces open service cases: a leading priority chip, the
          subject, and "Account · N days open". Click opens the client 360. */}
      <BandCard title="Open Cases" onViewAll={() => setExplorer('cases')}>
        {data.cases.slice(0, 4).map(cs => {
          const st = casePriorityStyle(cs.priority);
          return (
            <button
              key={cs.id}
              type="button"
              onClick={() => selectClientPanel(cs.clientName || cs.subject, cs.clientId)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-[9px] px-2 py-2.5 text-left transition hover:bg-surface-muted"
            >
              <span className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] ${st.chip}`}>
                <Icon name="alerts" size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-fg">{cs.subject}</span>
                <span className="mt-0.5 block truncate text-[11px] text-faint">
                  {cs.clientName || 'Unassigned'} · {cs.ageDays}{cs.ageDays === 1 ? ' day' : ' days'} open
                </span>
              </span>
              <span className={`flex-none rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${st.chip}`}>
                {cs.priority || '—'}
              </span>
            </button>
          );
        })}
      </BandCard>

      {/* Leads & Referrals — inbound leads routed to the banker. Leading icon
          chip, name, "company/source · status", and est. value. "+ New" opens
          the create modal; a row opens the editable Lead modal; "View all →"
          opens the Leads explorer. */}
      <BandCard
        title="Leads & Referrals"
        onViewAll={() => setExplorer('leads')}
        headerIcon={<Icon name="leads" size={14} />}
        headerAction={
          <button
            type="button"
            onClick={showNewLead}
            className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted transition hover:border-accent-border hover:text-fg"
          >
            + New
          </button>
        }
      >
        {data.leads.slice(0, 4).map(l => {
          const st = leadStatusStyle(l.status);
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => showLead(l)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-[9px] px-2 py-2.5 text-left transition hover:bg-surface-muted"
            >
              <span className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] ${st.chip}`}>
                <Icon name="leads" size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-fg">{l.name}</span>
                <span className="mt-0.5 block truncate text-[11px] text-faint">
                  {(l.company || l.source) ? `${l.company || l.source} · ` : ''}{l.status}
                </span>
              </span>
              {l.value > 0 && (
                <span className="flex-none text-right font-semibold text-[12px] text-fg">{formatValue(l.value, 'currencyCompact')}</span>
              )}
            </button>
          );
        })}
      </BandCard>

      {/* Top Opportunities — leading colored icon chip, "client – opp name",
          value + probability, and a Hot/Warm/Cool heat pill. */}
      <BandCard title="Top Opportunities" onViewAll={() => setExplorer('opportunities')}>
        {data.pipeline.slice(0, 4).map(p => {
          const heat = p.propensity >= 0.7 ? 'Hot' : p.propensity >= 0.45 ? 'Warm' : 'Cool';
          const heatClass = p.propensity >= 0.7 ? 'bg-risk-bg text-risk' : p.propensity >= 0.45 ? 'bg-warn-bg text-warn' : 'bg-accent-bg text-accent';
          const chipClass = p.propensity >= 0.7 ? 'bg-ok-bg text-ok' : p.propensity >= 0.45 ? 'bg-warn-bg text-warn' : 'bg-accent-bg text-accent';
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => selectOpportunityPanel(p)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-[9px] px-2 py-2.5 text-left transition hover:bg-surface-muted"
            >
              <span className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] ${chipClass}`}>
                <Icon name="pipeline" size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-fg">{p.clientName} – {p.name}</span>
                <span className="mt-0.5 block truncate text-[11px] text-faint">{formatValue(p.amount, 'currencyCompact')} · {Math.round(p.propensity * 100)}% probability</span>
              </span>
              <span className={`flex-none rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${heatClass}`}>{heat}</span>
            </button>
          );
        })}
      </BandCard>
    </div>
    </div>
  );

  // ── The big hero daily brief (classic view, Today mode only) ──
  // The cockpit uses a compact briefStrip inside its left column so the context
  // panel aligns to the top; Growth/Health lead with their own section instead.
  const heroBrief = (
    <section id="brief" className="scroll-mt-[82px]">
      <div className="@container/brief relative overflow-hidden rounded-[22px] border border-line bg-surface-glass px-7 py-5 shadow-card">
        <div className="grid gap-7 @[820px]/brief:grid-cols-[1fr_380px]">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-faint">
              <Icon name="sparkle" size={13} className="text-ai" /> Today · AI daily brief
            </div>
            <h1 className="mb-2.5 mt-2 font-display text-[30px] font-semibold leading-[1.1] tracking-tight">
              {greeting}{data.bankerName ? `, ${data.bankerName}` : ''} — <span className="text-gradient-ai">{data.aiBriefHeadline}</span>.
            </h1>
            <p className="mb-4 max-w-[64ch] text-[14.5px] leading-relaxed text-fg">{data.aiBrief}</p>
            <div className="flex flex-wrap items-center gap-4">
              <DataFreshnessMeter freshness={data.dataFreshness} />
              <button
                type="button"
                onClick={() => speakOrToast(`${data.aiBriefHeadline}. ${data.aiBrief}`)}
                className="inline-flex items-center gap-2 rounded-full border border-line-strong px-3.5 py-2 text-[12.5px] text-muted transition hover:border-accent-border hover:text-fg"
              >
                {speech.speaking ? '❚❚ Stop' : '▷ Listen to brief'}
              </button>
              <AskChip
                onClick={() =>
                  openAi(
                    'queue_rationale',
                    'Why this order',
                    "Explain in 3-4 sentences why these clients are ranked in this order for a banker's day. Reference the priority scores.",
                    queueContext(),
                    queueFallback(),
                  )
                }
              >
                Ask why this order
              </AskChip>
            </div>
          </div>
          {data.rightNow && !dismissed.has('rightNow') && (
            <RightNowCard
              item={data.rightNow}
              onPrep={() => open('prep', data.rightNow!.clientName, data.rightNow!.clientId)}
              onSchedule={() => open('schedule', data.rightNow!.clientName, data.rightNow!.clientId, data.rightNow!.taskSubject)}
              onSnooze={() => {
                setDismissed(s => new Set(s).add('rightNow'));
                toast('Snoozed', 'Right Now item hidden for this session');
              }}
              onQuickView={() => open('quickview', data.rightNow!.clientName, data.rightNow!.clientId)}
            />
          )}
        </div>
      </div>
    </section>
  );

  // ── Per-mode section content (shared by both views) ──
  // Each mode surfaces a coherent, laptop-fold-sized slice of the ~10 sections.
  // The builders (briefStrip, kpiGridVitals, pipelineBody, …) are reused as-is;
  // only WHICH sections render, and their arrangement, changes.
  const todayCockpitLeft = (
    <>
      <section id="brief" className="scroll-mt-[82px]">{briefStrip}</section>
      <section id="kpis" className="mt-4 scroll-mt-[82px]">{kpiGridVitals}</section>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
        <section id="queue" className="min-w-0 scroll-mt-[82px]">
          <PriorityQueueCard
            items={queueItems}
            controls={queueControls}
            onOpen={c => queueOpen('quickview', c.clientName, c.clientId)}
            onViewAll={() => setExplorer('atRisk')}
          />
        </section>
        {buildActionsBody(true, true)}
      </div>
    </>
  );

  const growthLeft = (
    <>
      <section id="kpis" className="scroll-mt-[82px]">
        <SectionHead eyebrow="Book-wide · offer model" title="Growth metrics" />
        {kpiGridGrowth}
      </section>
      <section id="whitespace" className="mt-8 scroll-mt-[82px]">{whitespaceSection}</section>
      {lifeStageCard && <section id="lifeStages" className="mt-8 scroll-mt-[82px]">{lifeStageCard}</section>}
      {webEngagementCard && <section id="webEngagement" className="mt-4 scroll-mt-[82px]">{webEngagementCard}</section>}
      <section id="pipeline" className="mt-8 scroll-mt-[82px]">
        <SectionHead eyebrow="Open opportunities · sorted by value" title="Pipeline">
          {pipelineControls}
        </SectionHead>
        {pipelineBody}
      </section>
      <section id="leads" className="mt-8 scroll-mt-[82px]">
        <SectionHead eyebrow="Inbound · routed to you" title="Leads & referrals" />
        {leadsBody}
      </section>
    </>
  );

  const healthLeft = (
    <>
      {/* Lead with the glanceable vitals: KPI cards + slim pulse strip share the
          top of the column, then the act-now detail (alerts → events) below. */}
      <section id="kpis" className="scroll-mt-[82px]">
        <SectionHead eyebrow="Book-wide" title="Key metrics" />
        {kpiGridWide}
      </section>
      <section id="pulse" className="mt-4 scroll-mt-[82px]">
        {pulseStrip}
      </section>
      {propertyRiskCard && (
        <section id="propertyRisk" className="mt-4 scroll-mt-[82px]">
          {propertyRiskCard}
        </section>
      )}
      {financialStressCard && (
        <section id="financialStress" className="mt-4 scroll-mt-[82px]">
          {financialStressCard}
        </section>
      )}
      {depositAttritionCard && (
        <section id="depositAttrition" className="mt-4 scroll-mt-[82px]">
          {depositAttritionCard}
        </section>
      )}
      <section id="alerts" className="mt-8 scroll-mt-[82px]">
        <SectionHead eyebrow="At-risk relationships · act now" title="Risk alerts" />
        {alertsBody}
      </section>
      <section id="events" className="mt-8 scroll-mt-[82px]">
        <SectionHead eyebrow="Data Cloud signals → opportunities" title="Life events & live signals" />
        {lifeEventsBody}
      </section>
    </>
  );

  const cockpitLeft = mode === 'growth' ? growthLeft : mode === 'health' ? healthLeft : todayCockpitLeft;

  return (
    <div className="pb-24">
      {/* Hero brief — classic Today only. Cockpit embeds a compact briefStrip in
          its left column; Growth/Health lead with their own first section. */}
      {view !== 'cockpit' && mode === 'today' && heroBrief}

      {view === 'cockpit' ? (
        /* ==================== COCKPIT WORKSPACE ====================
           Master-detail command center: mode-specific content in the left
           column, a sticky Client-360 context panel on the right (shared across
           modes so clicking any client/opp/lead row drives it). The supporting
           band shows on Today only — Growth/Health carry their own detail
           sections in the left column instead of the 5-module glance band. */
        <>
          <div className="@container/cockpit">
          <div className="grid items-start gap-4 @[1180px]/cockpit:grid-cols-[minmax(0,1fr)_clamp(320px,26vw,384px)]">
            {/* ---- LEFT: the primary workflow (per mode) ---- */}
            <div className="wp-stagger min-w-0">{cockpitLeft}</div>

            {/* ---- RIGHT: the dynamic context panel (sticky) ---- */}
            <div className="sticky top-[92px] min-w-0">
              {/* Subtle phase-2 affordance: while the selected client's live 360
                  is loading, a small pill floats over the panel. It vanishes the
                  moment the rich fields land (or if the fetch fails). */}
              <div className="relative">
                {selection.kind === 'client' && enrichingId && selection.id === enrichingId && (
                  <span className="absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-ai-border bg-ai-bg px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ai">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ai" />
                    Enriching…
                  </span>
                )}
                <WorkspacePanel selection={selection} brief={workspaceBrief} handlers={panelHandlers} />
              </div>
            </div>
          </div>
          </div>

          {/* ---- Full-width supporting band (Today only) ---- */}
          {mode === 'today' && <div className="mt-4">{supportingBand}</div>}
        </>
      ) : (
        /* ==================== CURRENT VIEW (classic stacked) ==================== */
        <>
          {mode === 'today' && (
            <>
              {/* ---------- KPI PULSE ---------- */}
              <section id="kpis" className="mt-8 scroll-mt-[82px]">
                {kpiGrid}
              </section>

              {/* ---------- TASKS & SCHEDULE ---------- */}
              <section id="schedule" className="mt-8 scroll-mt-[82px]">
                <SectionHead eyebrow="Your tasks & meetings · book-wide" title="Tasks & schedule">
                  {scheduleControls}
                </SectionHead>
                {scheduleBody}
              </section>

              {/* ---------- PRIORITY QUEUE ---------- */}
              <section id="queue" className="scroll-mt-[82px]">
                <SectionHead eyebrow="Ranked · click to open 360" title="Who to act on today">
                  {queueControls}
                </SectionHead>
                {queueBody}
              </section>

              {/* ---------- RECOMMENDED ACTIONS ---------- */}
              <section id="actions" className="scroll-mt-[82px]">
                <SectionHead eyebrow="Agentforce · pre-drafted · you approve" title="Recommended actions">
                  {actionsControls}
                </SectionHead>
                {actionsBody}
              </section>
            </>
          )}

          {mode === 'growth' && (
            <>
              {/* ---------- CROSS-SELL WHITE-SPACE ---------- */}
              <section id="whitespace" className="mt-8 scroll-mt-[82px]">
                {whitespaceSection}
              </section>

              {/* ---------- LIFE-STAGE MIX ---------- */}
              {lifeStageCard && <section id="lifeStages" className="mt-8 scroll-mt-[82px]">{lifeStageCard}</section>}
      {webEngagementCard && <section id="webEngagement" className="mt-4 scroll-mt-[82px]">{webEngagementCard}</section>}

              {/* ---------- PIPELINE ---------- */}
              <section id="pipeline" className="mt-8 scroll-mt-[82px]">
                <SectionHead eyebrow="Open opportunities · sorted by value" title="Pipeline">
                  {pipelineControls}
                </SectionHead>
                {pipelineBody}
              </section>

              {/* ---------- LEADS + PORTFOLIO PULSE ---------- */}
              <section id="leads" className="mt-8 scroll-mt-[82px]">
                <SectionHead eyebrow="Inbound · routed to you" title="Leads & referrals" />
                <div className="@container/leads">
                <div className="grid items-start gap-4 @[820px]/leads:grid-cols-[1.35fr_1fr]">
                  <div className="min-w-0">{leadsBody}</div>
                  <div id="pulse" className="min-w-0 scroll-mt-[82px]">{pulseBody}</div>
                </div>
                </div>
              </section>
            </>
          )}

          {mode === 'health' && (
            <>
              {/* ---------- VITALS HEADER: KEY METRICS + PULSE ----------
                  Both glanceable summaries lead the page as a compact top band:
                  the 5 KPI cards on one line, then the slim single-line pulse
                  strip (narrative + stats) directly beneath — so "how's the book
                  doing" answers at a glance before the act-now detail lists. */}
              <section id="kpis" className="scroll-mt-[82px]">
                <SectionHead eyebrow="Book-wide" title="Key metrics" />
                {kpiGridWide}
              </section>
              <section id="pulse" className="mt-4 scroll-mt-[82px]">
                {pulseStrip}
              </section>

              {/* ---------- LIFE EVENTS + ALERTS (the act-now detail) ---------- */}
              <section id="events" className="mt-8 scroll-mt-[82px]">
                <SectionHead eyebrow="Data Cloud signals → opportunities" title="Life events & live signals" />
                <div className="@container/events">
                <div className="grid gap-4 @[820px]/events:grid-cols-[1.35fr_1fr]">
                  <div className="min-w-0">{lifeEventsBody}</div>
                  <div id="alerts" className="min-w-0 scroll-mt-[82px]">{alertsBody}</div>
                </div>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* ---------- MODALS ---------- */}
      {modal.type === 'task' && (
        <TaskModal open onClose={close} clientName={modal.name} clientId={modal.id} subjectDefault={modal.subject} dueDateDefault={modal.dueDate} commentsDefault={modal.comments} priorityDefault={modal.priority} onSaved={refetch} />
      )}
      {modal.type === 'schedule' && (
        <ScheduleModal open onClose={close} clientName={modal.name} clientId={modal.id} subjectDefault={modal.subject ?? 'Call'} onSaved={refetch} />
      )}

      {/* ---- Supporting-band drill-in explorers (one per "View all →") ---- */}
      <DataExplorerModal<ActivityItem>
        open={explorer === 'activity'}
        onClose={() => setExplorer(null)}
        title="Recent Activity"
        subtitle="All account activity across your book"
        icon={<Icon name="pulse" size={17} />}
        rows={data.activity}
        searchPlaceholder="Search activity, clients…"
        searchText={a => `${a.title} ${a.clientName} ${a.tone}`}
        rowKey={a => a.id}
        onRowClick={a => showActivityDetail(a)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'risk', label: 'Risk', test: a => a.tone === 'risk' },
          { key: 'opportunity', label: 'Opportunity', test: a => a.tone === 'opportunity' },
          { key: 'positive', label: 'Positive', test: a => a.tone === 'positive' },
        ]}
        columns={[
          { key: 'act', label: 'Activity', render: a => (
            <span className="flex items-center gap-2.5">
              <span className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] ${ACTIVITY_CHIP[a.tone]}`}><Icon name={a.icon} size={13} /></span>
              <span className="font-medium text-fg">{a.title}</span>
            </span>
          ) },
          { key: 'client', label: 'Client', render: a => a.clientName, hideBelow: 'sm' },
          { key: 'when', label: 'When', align: 'right', render: a => <span className="font-mono text-[11px] text-faint">{a.when}</span> },
        ]}
        footNote="Source · Data Cloud"
      />

      <DataExplorerModal<PipelineMovement>
        open={explorer === 'pipelineMovement'}
        onClose={() => setExplorer(null)}
        title="Pipeline Movement"
        subtitle="Week-over-week change by product line"
        icon={<Icon name="metrics" size={17} />}
        rows={data.pipelineMovement}
        searchPlaceholder="Search product lines…"
        searchText={m => m.label}
        rowKey={m => m.id}
        onRowClick={m => showPipelineMovementDetail(m)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'up', label: 'Gaining', test: m => m.deltaPct != null && m.deltaPct >= 0 },
          { key: 'down', label: 'Declining', test: m => m.deltaPct != null && m.deltaPct < 0 },
        ]}
        columns={[
          { key: 'label', label: 'Product line', render: m => <span className="font-medium text-fg">{m.label}</span> },
          { key: 'amount', label: 'Value', align: 'right', render: m => <span className="font-semibold">{formatValue(m.amount, 'currencyCompact')}</span> },
          { key: 'delta', label: 'Change', align: 'right', render: m => m.deltaPct == null ? <span className="text-faint">—</span> : (
            <span className={`font-mono ${m.deltaPct >= 0 ? 'text-ok' : 'text-risk'}`}>{m.deltaPct >= 0 ? '↑' : '↓'} {Math.abs(Math.round(m.deltaPct * 100))}%</span>
          ) },
          { key: 'trend', label: 'Trend', align: 'right', hideBelow: 'sm', render: m => m.trend ? (
            <Sparkline points={m.trend} width={70} height={22} stroke={(m.deltaPct ?? 0) >= 0 ? 'var(--wp-pos)' : 'var(--wp-neg)'} className="ml-auto" />
          ) : <span className="text-faint">—</span> },
        ]}
        footNote="Source · CRM pipeline"
      />

      <DataExplorerModal<CallItem>
        open={explorer === 'atRisk'}
        onClose={() => setExplorer(null)}
        title="At-Risk Clients"
        subtitle="Health scores and attention drivers"
        icon={<Icon name="alerts" size={17} />}
        rows={data.callList}
        searchPlaceholder="Search clients, reasons…"
        searchText={c => `${c.clientName} ${c.segment} ${c.reason} ${c.severity}`}
        rowKey={c => c.id}
        onRowClick={c => showClientDetail(c)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'high', label: 'High', test: c => c.severity === 'high' },
          { key: 'medium', label: 'Medium', test: c => c.severity === 'medium' },
          { key: 'low', label: 'Low', test: c => c.severity === 'low' },
        ]}
        columns={[
          { key: 'health', label: 'Health', render: c => { const h = healthFor(c); return <ScoreRing value={h} tone={h < 55 ? 'risk' : h < 70 ? 'warn' : 'ok'} size={34} />; }, className: 'w-[70px]' },
          { key: 'client', label: 'Client', render: c => (
            <span className="min-w-0"><span className="block font-semibold text-fg">{c.clientName}</span><span className="block text-[11px] text-faint">{c.segment}</span></span>
          ) },
          { key: 'reason', label: 'Driver', render: c => <span className="text-muted">{c.reason}</span>, hideBelow: 'md' },
          { key: 'sev', label: 'Severity', align: 'right', render: c => (
            <Pill tone={c.severity === 'high' ? 'risk' : c.severity === 'medium' ? 'warn' : 'neutral'}>{c.severity}</Pill>
          ) },
        ]}
        footNote="Source · blended CSAT + Gong + Claritas stress + offer model"
      />

      <DataExplorerModal<CaseItem>
        open={explorer === 'cases'}
        onClose={() => setExplorer(null)}
        title="Open Cases"
        subtitle="Open service cases across your book"
        icon={<Icon name="alerts" size={17} />}
        rows={data.cases}
        searchPlaceholder="Search cases, clients…"
        searchText={cs => `${cs.caseNumber} ${cs.subject} ${cs.clientName} ${cs.priority} ${cs.status}`}
        rowKey={cs => cs.id}
        onRowClick={cs => cs.clientId ? openFull(cs.clientId) : open('quickview', cs.clientName || cs.subject)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'high', label: 'High', test: cs => cs.priority.toLowerCase() === 'high' },
          { key: 'medium', label: 'Medium', test: cs => cs.priority.toLowerCase() === 'medium' },
          { key: 'low', label: 'Low', test: cs => !['high', 'medium'].includes(cs.priority.toLowerCase()) },
        ]}
        columns={[
          { key: 'case', label: 'Case', render: cs => (
            <span className="min-w-0"><span className="block font-semibold text-fg">{cs.subject}</span><span className="block font-mono text-[11px] text-faint">#{cs.caseNumber}</span></span>
          ) },
          { key: 'client', label: 'Client', render: cs => <span className="text-muted">{cs.clientName || 'Unassigned'}</span>, hideBelow: 'md' },
          { key: 'age', label: 'Age', align: 'right', hideBelow: 'sm', render: cs => <span className="font-mono text-[11px] text-muted">{cs.ageDays}d</span> },
          { key: 'status', label: 'Status', align: 'right', hideBelow: 'sm', render: cs => <Pill tone="neutral">{cs.status || '—'}</Pill> },
          { key: 'priority', label: 'Priority', align: 'right', render: cs => (
            <Pill tone={casePriorityStyle(cs.priority).tone}>{cs.priority || '—'}</Pill>
          ) },
        ]}
        footNote="Source · CRM cases"
      />

      <DataExplorerModal<ScheduleItem>
        open={explorer === 'agenda'}
        onClose={() => setExplorer(null)}
        title="Calendar & Agenda"
        subtitle="Tasks and meetings across your book"
        icon={<Icon name="event" size={17} />}
        rows={tagSchedule(data.schedule)}
        searchPlaceholder="Search tasks, meetings…"
        searchText={s => `${s.title} ${s.clientName ?? ''} ${s.kind} ${s.bucket ?? ''}`}
        rowKey={(s, i) => s.id ?? String(i)}
        onRowClick={s => setDetailItem(s)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'overdue', label: 'Overdue', test: s => s.bucket === 'overdue' },
          { key: 'today', label: 'Today', test: s => s.bucket === 'today' },
          { key: 'upcoming', label: 'Upcoming', test: s => s.bucket === 'upcoming' },
        ]}
        columns={[
          { key: 'when', label: 'When', render: s => <span className="font-mono text-[11px] text-muted">{s.time === 'done' ? '✓' : s.time}</span>, className: 'w-[110px]' },
          { key: 'title', label: 'Item', render: s => (
            <span className="min-w-0"><span className="block font-semibold text-fg">{s.title}</span>{s.clientName && <span className="block text-[11px] text-faint">{s.clientName}</span>}</span>
          ) },
          { key: 'kind', label: 'Type', align: 'right', hideBelow: 'sm', render: s => <Pill tone="accent">{s.kind}</Pill> },
          { key: 'bucket', label: 'Status', align: 'right', render: s => (
            <Pill tone={s.bucket === 'overdue' ? 'risk' : s.bucket === 'today' ? 'accent' : 'neutral'}>{s.bucket ?? 'upcoming'}</Pill>
          ) },
        ]}
        footNote="Source · CRM tasks & events"
      />

      <DataExplorerModal<PipelineItem>
        open={explorer === 'opportunities'}
        onClose={() => setExplorer(null)}
        title="Top Opportunities"
        subtitle="Open pipeline by value and propensity"
        icon={<Icon name="pipeline" size={17} />}
        rows={data.pipeline}
        searchPlaceholder="Search opportunities, clients…"
        searchText={p => `${p.clientName} ${p.name} ${p.stage}`}
        rowKey={p => p.id}
        onRowClick={p => showPipelineDetail(p)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'hot', label: 'Hot', test: p => p.propensity >= 0.7 },
          { key: 'warm', label: 'Warm', test: p => p.propensity >= 0.45 && p.propensity < 0.7 },
          { key: 'cool', label: 'Cool', test: p => p.propensity < 0.45 },
        ]}
        columns={[
          { key: 'client', label: 'Client', render: p => <span className="font-semibold text-fg">{p.clientName}</span> },
          { key: 'opp', label: 'Opportunity', render: p => <span className="text-muted">{p.name}</span>, hideBelow: 'sm' },
          { key: 'stage', label: 'Stage', render: p => <Pill tone="neutral">{p.stage || '—'}</Pill>, hideBelow: 'md' },
          { key: 'prop', label: 'Propensity', align: 'right', render: p => (
            <Pill tone={p.propensity >= 0.7 ? 'ok' : p.propensity >= 0.45 ? 'warn' : 'accent'}>{Math.round(p.propensity * 100)}%</Pill>
          ) },
          { key: 'amount', label: 'Amount', align: 'right', render: p => <span className="font-semibold">{formatValue(p.amount, 'currencyCompact')}</span> },
        ]}
        footNote="Source · CRM pipeline"
      />

      <DataExplorerModal<LeadReferral>
        open={explorer === 'leads'}
        onClose={() => setExplorer(null)}
        title="Leads & Referrals"
        subtitle="Inbound leads routed to you"
        icon={<Icon name="leads" size={17} />}
        rows={data.leads}
        searchPlaceholder="Search leads, sources…"
        searchText={l => `${l.name} ${l.source} ${l.status}`}
        rowKey={l => l.id}
        onRowClick={l => showLead(l)}
        headerAction={
          <button
            type="button"
            onClick={showNewLead}
            className="flex items-center gap-1 rounded-full border border-accent-border bg-accent px-3 py-1.5 text-[11.5px] font-medium text-white transition hover:opacity-90"
          >
            + New lead
          </button>
        }
        filters={[
          { key: 'all', label: 'All' },
          { key: 'new', label: 'New', test: l => l.status === 'New' },
          { key: 'working', label: 'Working', test: l => l.status === 'Working' },
          { key: 'qualified', label: 'Qualified', test: l => l.status === 'Qualified' },
        ]}
        columns={[
          { key: 'name', label: 'Name', render: l => <span className="font-semibold text-fg">{l.name}</span> },
          { key: 'source', label: 'Source', render: l => <span className="text-muted">{l.source}</span>, hideBelow: 'sm' },
          { key: 'status', label: 'Status', render: l => (
            <Pill tone={l.status === 'Qualified' ? 'ok' : l.status === 'Working' ? 'warn' : l.status === 'Unqualified' ? 'neutral' : 'accent'}>{l.status}</Pill>
          ) },
          { key: 'value', label: 'Value', align: 'right', render: l => <span className="font-semibold">{formatValue(l.value, 'currencyCompact')}</span> },
        ]}
        footNote="Source · CRM leads"
      />

      <DataExplorerModal<BankerGoal>
        open={explorer === 'goals'}
        onClose={() => setExplorer(null)}
        title="Active Goals"
        subtitle="Your quota and attainment"
        icon={<Icon name="metrics" size={17} />}
        rows={data.bankerGoals}
        searchPlaceholder="Search goals…"
        searchText={g => g.name}
        rowKey={g => g.id}
        onRowClick={g => showGoalDetail(g)}
        filters={[
          { key: 'all', label: 'All' },
          { key: 'onTrack', label: 'On track', test: g => g.target > 0 && g.current / g.target >= 0.7 },
          { key: 'behind', label: 'Behind', test: g => g.target > 0 && g.current / g.target < 0.7 },
        ]}
        columns={[
          { key: 'name', label: 'Goal', render: g => <span className="font-semibold text-fg">{g.name}</span> },
          { key: 'current', label: 'Current', align: 'right', render: g => <span className="text-muted">{formatValue(g.current, g.format)}</span>, hideBelow: 'sm' },
          { key: 'target', label: 'Target', align: 'right', render: g => <span className="text-muted">{formatValue(g.target, g.format)}</span>, hideBelow: 'sm' },
          { key: 'pct', label: 'Attainment', align: 'right', render: g => {
            const pct = g.target > 0 ? Math.round((g.current / g.target) * 100) : 0;
            return <Pill tone={pct >= 70 ? 'ok' : pct >= 40 ? 'warn' : 'accent'}>{pct}%</Pill>;
          } },
        ]}
        footNote="Source · CRM goals"
      />

      <DataExplorerModal<CustomerGoal>
        open={explorer === 'customerGoals'}
        onClose={() => setExplorer(null)}
        title="Customer Goals"
        subtitle="Upcoming client financial goals"
        icon={<Icon name="metrics" size={17} />}
        rows={data.customerGoals}
        searchPlaceholder="Search goals, clients…"
        searchText={g => `${g.name} ${g.clientName} ${g.planName ?? ''} ${g.status}`}
        rowKey={g => g.id}
        onRowClick={g => showCustomerGoalDetail(g)}
        headerAction={
          <button
            type="button"
            onClick={showNewGoal}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-[11.5px] font-medium text-white transition hover:opacity-90"
          >
            + New goal
          </button>
        }
        filters={[
          { key: 'all', label: 'All' },
          { key: 'soon', label: 'Due ≤ 90d', test: g => g.daysUntil != null && g.daysUntil >= 0 && g.daysUntil <= 90 },
          { key: 'inProgress', label: 'In progress', test: g => g.status.trim().toUpperCase() === 'IN_PROGRESS' },
          { key: 'notStarted', label: 'Not started', test: g => g.status.trim().toUpperCase() === 'NOT_STARTED' },
        ]}
        columns={[
          { key: 'name', label: 'Goal', render: g => (
            <span className="flex items-center gap-2.5">
              <span className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] ${customerGoalStyle(g.daysUntil).chip}`}>
                <Icon name="metrics" size={13} />
              </span>
              <span className="font-semibold text-fg">{g.name}</span>
            </span>
          ) },
          { key: 'client', label: 'Client / Plan', render: g => <span className="text-muted">{g.clientName || g.planName || '—'}</span>, hideBelow: 'sm' },
          { key: 'status', label: 'Status', render: g => <span className="text-muted">{prettyGoalStatus(g.status)}</span>, hideBelow: 'md' },
          { key: 'progress', label: 'Progress', align: 'right', render: g => {
            const pct = g.target > 0 ? Math.round((g.current / g.target) * 100) : 0;
            return <span className="text-muted">{formatValue(g.current, 'currencyCompact')} / {formatValue(g.target, 'currencyCompact')} ({pct}%)</span>;
          }, hideBelow: 'md' },
          { key: 'due', label: 'Due', align: 'right', render: g => (
            <Pill tone={customerGoalStyle(g.daysUntil).tone === 'neutral' ? 'accent' : customerGoalStyle(g.daysUntil).tone}>{customerGoalDueLabel(g.daysUntil)}</Pill>
          ) },
        ]}
        footNote="Source · CRM FinancialGoal (plan-linked, target date ≥ today)"
      />

      <DataExplorerModal<LifeEventSignal>
        open={explorer === 'lifeEvents'}
        onClose={() => setExplorer(null)}
        title="Life Events"
        subtitle="Customer milestones → planning opportunities"
        icon={<Icon name="lifeEvent" size={17} />}
        rows={data.lifeEvents}
        searchPlaceholder="Search clients, events…"
        searchText={e => `${e.clientName} ${e.event} ${e.opportunity}`}
        rowKey={e => e.id}
        onRowClick={e => showLifeEventDetail(e)}
        filters={lifeEventFilters}
        headerAction={
          <button
            type="button"
            onClick={showNewLifeEvent}
            className="flex items-center gap-1 rounded-full border border-accent-border bg-accent px-3 py-1.5 text-[11.5px] font-medium text-white transition hover:opacity-90"
          >
            + New life event
          </button>
        }
        columns={[
          { key: 'event', label: 'Event', render: e => (
            <span className="flex items-center gap-2.5">
              <span className="grid h-7 w-7 flex-none place-items-center rounded-[8px] bg-warn-bg text-[15px]">{e.icon}</span>
              <span className="font-semibold text-fg">{e.event}</span>
            </span>
          ) },
          { key: 'client', label: 'Client', render: e => <span className="text-muted">{e.clientName}</span>, hideBelow: 'sm' },
          { key: 'opp', label: 'Opportunity', render: e => <span className="text-muted">{e.opportunity}</span>, hideBelow: 'md' },
          { key: 'when', label: 'When', align: 'right', render: e => <span className="font-mono text-[11px] text-faint">{e.when}</span> },
        ]}
        footNote="Source · CRM PersonLifeEvent (most recent across your book)"
      />

      {/* Row-detail popups render AFTER the explorers so they stack on top of
          the open list (both use the z-[100] Modal; later-in-DOM wins). Closing
          the detail returns the user to the list behind it. */}
      <ScheduleDetailModal
        open={detailItem !== null}
        onClose={() => setDetailItem(null)}
        item={detailItem}
        onSaved={refetch}
      />
      <CustomerGoalModal
        open={goalItem !== null}
        onClose={() => setGoalItem(null)}
        goal={goalItem}
        onSaved={refetch}
      />
      <LifeEventModal
        open={lifeEventItem !== null}
        onClose={() => setLifeEventItem(null)}
        event={lifeEventItem}
        onSaved={refetch}
      />
      <LeadModal
        open={leadItem !== null}
        onClose={() => setLeadItem(null)}
        lead={leadItem}
        onSaved={refetch}
      />
      <DetailModal data={detailView} onClose={() => setDetailView(null)} />

      {modal.type === 'case' && (
        <CaseModal open onClose={close} clientName={modal.name} clientId={modal.id} subjectDefault={modal.subject} />
      )}
      {modal.type === 'email' && (
        <EmailModal open onClose={close} clientName={modal.name} clientId={modal.id} toAddress={modal.toAddress} promptFlow={flowFor(modal.id)} />
      )}
      {modal.type === 'prep' && (
        <PrepModal
          open
          onClose={close}
          clientName={modal.name}
          clientId={modal.id}
          profile={modalProfile}
          promptFlow={flowFor(modal.id)}
          onSchedule={() => open('schedule', modal.name, modal.id, 'Call')}
          onMakeTask={n => open('task', modal.name, modal.id, n)}
        />
      )}
      {modal.type === 'quickview' && (
        <QuickViewModal
          open
          onClose={close}
          clientName={modal.name}
          clientId={modal.id}
          profile={modalProfile}
          promptFlow={flowFor(modal.id)}
          onPrep={() => open('prep', modal.name, modal.id)}
          onSchedule={() => open('schedule', modal.name, modal.id, 'Call')}
          onTask={() => open('task', modal.name, modal.id)}
          onEmail={() => open('email', modal.name, modal.id)}
          onOpenFull={() => openFull(modal.id)}
        />
      )}
      {modal.type === 'why' && (
        <WhyModal
          open
          onClose={close}
          clientName={modal.name}
          reason={callByName.get(modal.name)?.reason ?? ''}
          scorePct={Math.round((callByName.get(modal.name)?.score ?? 0.8) * 100)}
          source={callByName.get(modal.name)?.source ?? 'SALESFORCE_CRM'}
          onPrep={() => open('prep', modal.name, modal.id)}
        />
      )}
      {aiModal?.open && (
        <AiResultModal
          open
          onClose={() => setAiModal(null)}
          title={aiModal.title}
          generate={(): Promise<AiGenerateResult> =>
            generateText(
              withConfig(aiModal.task, { task: aiModal.task, prompt: aiModal.prompt, context: aiModal.context })
            )
          }
          fallbackText={aiModal.fallback}
        />
      )}
      {draftsOpen && (
        <DraftFollowupsModal
          open
          onClose={() => setDraftsOpen(false)}
          drafts={draftRows()}
          enrich={(): Promise<AiGenerateResult> =>
            generateText(
              withConfig('followups', {
                task: 'followups',
                prompt:
                  'Rewrite each follow-up below as one concise, warm sentence. Return one line per client, in the same order, no numbering.',
                context: draftsContext(),
              })
            )
          }
        />
      )}
    </div>
  );
}

/* ── KPI → scroll-target section (classic view) ──────────────────── */
/** KPIs styled as risk metrics (red accent). */
const RISK_KPIS = new Set(['atRisk', 'callTone']);

const KPI_TARGET: Record<string, string> = {
  pipeline: 'pipeline',
  openOpps: 'pipeline',
  leads: 'leads',
  openCases: 'events',
  goals: 'pulse',
  atRisk: 'events',
  callTone: 'alerts',
  uplift: 'actions',
  homeEquity: 'queue',
};

/* ── KPI → drill-in explorer (cockpit view) ──────────────────────── */
type ExplorerKey = 'activity' | 'pipelineMovement' | 'atRisk' | 'agenda' | 'opportunities' | 'leads' | 'goals' | 'lifeEvents';
const KPI_EXPLORER: Record<string, ExplorerKey> = {
  pipeline: 'opportunities',
  openOpps: 'opportunities',
  leads: 'leads',
  goals: 'goals',
  atRisk: 'atRisk',
  callTone: 'atRisk',
  openCases: 'atRisk',
  homeEquity: 'atRisk',
};

/* ── CommandRail section id → drill-in explorer (cockpit view) ─────
   The anchor-less cockpit sections map to the modal that now holds their
   content. Sections that still have an on-page anchor (brief / kpis / queue /
   actions / pulse) never reach here — the rail scrolls to them directly. */
const NAV_TO_EXPLORER: Record<string, ExplorerKey> = {
  schedule: 'agenda',
  pipeline: 'opportunities',
  events: 'lifeEvents',
  alerts: 'atRisk',
  leads: 'leads',
};

/* ── Small local presentational helpers ──────────────────────────── */
function AskChip({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2 rounded-full border border-ai-border px-3.5 py-2 text-[12.5px] text-ai transition hover:bg-ai-bg"
    >
      <span>✦</span>
      {children}
    </button>
  );
}

function LinkBtn({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{children}</span>;
}

function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-4 mt-11 flex items-end gap-3.5">
      <div>
        <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-faint">{eyebrow}</div>
        <h2 className="mt-0.5 font-display text-[25px] font-semibold tracking-tight">{title}</h2>
      </div>
      {children && <div className="ml-auto flex items-center gap-2.5">{children}</div>}
    </div>
  );
}


function KpiCard({ label, value, note, risk, trend, onClick }: { label: string; value: string; note?: string; risk?: boolean; trend?: number[]; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex flex-col overflow-hidden rounded-[16px] border border-line bg-surface p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-accent-border"
    >
      <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-[3px] ${risk ? 'bg-risk' : 'bg-accent'}`} />
      <span className="mb-2 block font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{label}</span>
      <div className={`font-display text-[29px] font-semibold leading-none tracking-tight ${risk ? 'text-risk' : ''}`}>{value}</div>
      {note && <div className="mt-1.5 font-mono text-[11px] text-muted">{note}</div>}
      {/* real history only, all computed in Data 360: DC snapshots and CRM DMOs */}
      {trend && (
        <div className="mt-auto flex-none pt-2.5">
          <Sparkline points={trend} width={96} height={22} stroke={risk ? 'var(--wp-neg)' : 'var(--wp-accent)'} className="opacity-90" />
        </div>
      )}
    </button>
  );
}

/**
 * Cockpit vitals card — matches the mockup: label, big value, a sub-note, a
 * signed delta row (green up / red down; red arrow for a risk metric even when
 * the count rose), and a sparkline pinned to the card's foot. Trend/delta come
 * from the KPI view model; both are optional so a bare metric still renders.
 */
function VitalCard({
  label,
  value,
  note,
  deltaPct,
  trend,
  risk,
  onClick,
}: {
  label: string;
  value: string;
  note?: string;
  deltaPct?: number;
  trend?: number[];
  risk?: boolean;
  onClick: () => void;
}) {
  const up = (deltaPct ?? 0) >= 0;
  // For a risk metric a rise is bad, so tint the delta red regardless of sign.
  const deltaClass = risk ? 'text-risk' : up ? 'text-ok' : 'text-risk';
  const stroke = risk ? 'var(--wp-neg)' : 'var(--wp-accent)';
  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex flex-col overflow-hidden rounded-[16px] border border-line bg-surface p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-accent-border"
    >
      <span className={`mb-2 block font-mono text-[10.5px] uppercase tracking-[0.14em] ${risk ? 'text-risk' : 'text-faint'}`}>{label}</span>
      <div className={`font-display text-[27px] font-semibold leading-none tracking-tight ${risk ? 'text-risk' : 'text-fg'}`}>{value}</div>
      {note && <div className="mt-1.5 text-[11.5px] text-muted">{note}</div>}
      <div className="mt-2.5 flex items-end justify-between gap-2">
        {deltaPct != null ? (
          <span className={`inline-flex items-center gap-1 font-mono text-[11px] ${deltaClass}`}>
            {up ? '▲' : '▼'} {Math.abs(Math.round(deltaPct * 1000) / 10)}% <span className="text-faint">vs last</span>
          </span>
        ) : <span />}
        {trend && trend.length > 0 && (
          <Sparkline points={trend} width={68} height={26} stroke={stroke} fill className="flex-none opacity-90" />
        )}
      </div>
    </button>
  );
}

function QueueGroup({
  label,
  count,
  tier,
  tierClass,
  action,
  children,
}: {
  label: string;
  count: number;
  tier: string;
  tierClass: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mb-3.5 overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center gap-3 border-b border-line bg-surface-muted px-5 py-3.5">
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">{label}</b>
        <span className="grid h-5 w-5 place-items-center rounded-full bg-track font-mono text-[11px] text-muted">{count}</span>
        <span className={`ml-auto font-mono text-[10.5px] uppercase tracking-[0.14em] ${tierClass}`}>{tier}</span>
        {action}
      </div>
      {children}
    </div>
  );
}

function QRow({ item, rank, onOpen }: { item: CallItem; rank?: number; onOpen: (t: ModalKind, name: string, id?: string, subject?: string) => void }) {
  return (
    <PriorityQueueRow
      item={item}
      rank={rank}
      onOpenQuickView={() => onOpen('quickview', item.clientName, item.clientId)}
      onWhy={() => onOpen('why', item.clientName, item.clientId)}
      onPrep={() => onOpen('prep', item.clientName, item.clientId)}
      onCall={() => onOpen('schedule', item.clientName, item.clientId, 'Call')}
      onEmail={() => onOpen('email', item.clientName, item.clientId)}
      onTask={() => onOpen('task', item.clientName, item.clientId)}
    />
  );
}

function SectionPanel({
  icon,
  label,
  right,
  padded,
  children,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  right?: ReactNode;
  padded?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
        <Icon name={icon} size={15} className="text-muted" />
        <b className="font-mono text-[11px] uppercase tracking-[0.14em]">{label}</b>
        {right && <span className="ml-auto">{right}</span>}
      </div>
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </div>
  );
}

function LifeRow({ event, onClick }: { event: LifeEventSignal; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3.5 border-b border-line px-5 py-3.5 text-left transition last:border-b-0 hover:bg-surface-muted"
    >
      <span className="grid h-[38px] w-[38px] flex-none place-items-center rounded-[11px] bg-warn-bg text-[16px]">{event.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold">{event.clientName}</span>
        <span className="mt-0.5 block text-[12.5px] text-muted">{event.opportunity}</span>
      </span>
      <span className="flex-none text-right">
        <span className="block font-mono text-[11px] text-muted">{event.when}</span>
        <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-faint">{event.event}</span>
      </span>
    </button>
  );
}

function AlertRow({ alert, onClick }: { alert: AlertSignal; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-3 border-b border-line px-5 py-3.5 text-left transition last:border-b-0 hover:bg-surface-muted"
    >
      <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-risk" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold">{alert.title}</span>
        <span className="mt-0.5 block text-[12px] text-faint">{alert.detail}</span>
      </span>
      <span className="ml-auto flex-none font-mono text-[10px] uppercase text-faint">{alert.when}</span>
    </button>
  );
}

function Th({ children, align = 'left' }: { children: ReactNode; align?: 'left' | 'right' }) {
  return (
    <th
      className={`border-b border-line px-5 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-faint ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      {children}
    </th>
  );
}

function PipeRow({ item, onClick }: { item: PipelineItem; onClick: () => void }) {
  const hot = item.propensity >= 0.7;
  return (
    <tr onClick={onClick} className="cursor-pointer border-b border-line transition last:border-b-0 hover:bg-surface-muted">
      <td className="truncate px-5 py-3 font-semibold text-fg" title={item.clientName}>{item.clientName}</td>
      <td className="truncate px-5 py-3 text-muted" title={item.name}>{item.name}</td>
      <td className="px-5 py-3">
        <span className={`inline-block max-w-full truncate rounded-[6px] px-2.5 py-1 align-middle font-mono text-[10.5px] ${hot ? 'bg-accent-bg text-accent' : 'bg-track text-muted'}`} title={item.stage}>
          {item.stage}
        </span>
      </td>
      <td className="px-5 py-3">
        <span className="inline-flex items-center gap-2 text-muted">
          <span className="h-[5px] w-[46px] flex-none overflow-hidden rounded-full bg-track">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round(item.propensity * 100)}%` }} />
          </span>
          {Math.round(item.propensity * 100)}%
        </span>
      </td>
      <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-fg">{formatValue(item.amount, 'currencyCompact')}</td>
    </tr>
  );
}

const LEAD_STATUS: Record<string, string> = {
  New: 'bg-ai-bg text-ai',
  Working: 'bg-warn-bg text-warn',
  Unqualified: 'bg-track text-faint',
  Qualified: 'bg-accent-bg text-accent',
};

function LeadRow({ lead, onClick }: { lead: LeadReferral; onClick: () => void }) {
  return (
    <tr onClick={onClick} className="cursor-pointer border-b border-line transition last:border-b-0 hover:bg-surface-muted">
      <td className="truncate px-5 py-3 font-semibold text-fg" title={lead.name}>{lead.name}</td>
      <td className="truncate px-5 py-3 text-muted" title={lead.source}>{lead.source}</td>
      <td className="px-5 py-3">
        <span className={`inline-block max-w-full truncate rounded-full px-2.5 py-1 align-middle font-mono text-[10px] uppercase tracking-[0.06em] ${LEAD_STATUS[lead.status] ?? 'bg-track text-muted'}`} title={lead.status}>
          {lead.status}
        </span>
      </td>
      <td className="whitespace-nowrap px-5 py-3 text-right text-fg">{formatValue(lead.value, 'currencyCompact')}</td>
    </tr>
  );
}

/** Compact label-over-value stat for the slim Portfolio-pulse strip. */
function PulseStat({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div className="flex-none text-right">
      <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-faint">{label}</span>
      <span className={`font-display text-[22px] font-semibold leading-tight ${tone === 'warn' ? 'text-warn' : 'text-fg'}`}>{value}</span>
    </div>
  );
}

function PulseCard({ label, value, note, tone }: { label: string; value: string; note: string; tone?: 'warn' }) {
  return (
    <div className="rounded-[16px] border border-line bg-surface p-5">
      <span className="mb-2 block font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{label}</span>
      <div className={`font-display text-[30px] font-semibold ${tone === 'warn' ? 'text-warn' : ''}`}>{value}</div>
      <div className="mt-2 text-[12.5px] text-muted">{note}</div>
    </div>
  );
}

/** Tone → chip color for the Recent Activity glyphs in the supporting band. */
const ACTIVITY_CHIP: Record<'positive' | 'opportunity' | 'risk' | 'neutral', string> = {
  positive: 'bg-ok-bg text-ok',
  opportunity: 'bg-accent-bg text-accent',
  risk: 'bg-risk-bg text-risk',
  neutral: 'bg-track text-muted',
};

/**
 * Life-event type → a dedicated Lucide glyph + a tinted chip color, so each
 * event reads at a glance in the supporting band's Life events card (crisp icon
 * per type rather than a single amber emoji chip). Keyed on the lowercased
 * `event` label; falls back to the generic life-event glyph for anything new.
 */
const LIFE_EVENT_STYLE: Record<string, { icon: IconKey; chip: string }> = {
  'job change': { icon: 'jobChange', chip: 'bg-accent-bg text-accent' },
  graduation: { icon: 'graduation', chip: 'bg-ai-bg text-ai' },
  'new child': { icon: 'newChild', chip: 'bg-ok-bg text-ok' },
  'home purchase': { icon: 'homePurchase', chip: 'bg-warn-bg text-warn' },
  retirement: { icon: 'retirement', chip: 'bg-ok-bg text-ok' },
  marriage: { icon: 'marriage', chip: 'bg-risk-bg text-risk' },
};
const lifeEventStyle = (event: string) =>
  LIFE_EVENT_STYLE[event.trim().toLowerCase()] ?? { icon: 'lifeEvent' as IconKey, chip: 'bg-accent-bg text-accent' };

/** Case.Priority → chip classes + Pill tone. High = red, Medium = amber,
 *  everything else (Low / unset) = neutral. Keyed on the lowercased value so
 *  org variants like "high" / "High" both resolve. */
const CASE_PRIORITY_STYLE: Record<string, { chip: string; tone: 'risk' | 'warn' | 'neutral' }> = {
  high: { chip: 'bg-risk-bg text-risk', tone: 'risk' },
  medium: { chip: 'bg-warn-bg text-warn', tone: 'warn' },
  low: { chip: 'bg-surface-muted text-muted', tone: 'neutral' },
};
const casePriorityStyle = (priority: string) =>
  CASE_PRIORITY_STYLE[priority.trim().toLowerCase()] ?? { chip: 'bg-surface-muted text-muted', tone: 'neutral' as const };

/** FinancialGoal.Status (UPPER_SNAKE org value) → a readable label. */
function prettyGoalStatus(status: string): string {
  if (!status) return '—';
  return status
    .toLowerCase()
    .split('_')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Days-until-target → a short due label. Negative = overdue, 0 = today. */
function customerGoalDueLabel(daysUntil: number | null): string {
  if (daysUntil == null) return 'No date';
  if (daysUntil < 0) return `${Math.abs(daysUntil)}d overdue`;
  if (daysUntil === 0) return 'Due today';
  if (daysUntil < 45) return `Due in ${daysUntil}d`;
  const months = Math.round(daysUntil / 30);
  return `Due in ~${months}mo`;
}

/** Urgency chip tone for an upcoming customer goal, by proximity of its due
 *  date: ≤30d = warn (amber), ≤90d = accent, further out = neutral. Overdue
 *  reads as risk (red). */
function customerGoalStyle(daysUntil: number | null): { chip: string; tone: 'risk' | 'warn' | 'accent' | 'neutral' } {
  if (daysUntil == null) return { chip: 'bg-surface-muted text-muted', tone: 'neutral' };
  if (daysUntil < 0) return { chip: 'bg-risk-bg text-risk', tone: 'risk' };
  if (daysUntil <= 30) return { chip: 'bg-warn-bg text-warn', tone: 'warn' };
  if (daysUntil <= 90) return { chip: 'bg-accent-bg text-accent', tone: 'accent' };
  return { chip: 'bg-surface-muted text-muted', tone: 'neutral' };
}

/** Lead.Status → chip tone for the Leads & Referrals card. Qualified reads as
 *  positive (green), Working as in-progress (amber), Unqualified as muted, and
 *  everything else (New / Nurturing / …) as accent. */
function leadStatusStyle(status: string): { chip: string } {
  const s = (status || '').trim().toLowerCase();
  if (s === 'qualified' || s === 'converted') return { chip: 'bg-ok-bg text-ok' };
  if (s.startsWith('working') || s === 'contacted') return { chip: 'bg-warn-bg text-warn' };
  if (s === 'unqualified' || s === 'rejected') return { chip: 'bg-surface-muted text-muted' };
  return { chip: 'bg-accent-bg text-accent' };
}

/**
 * A single column of the full-width supporting band — a titled card with a
 * "View all →" link and divided rows. The band renders five of these side by
 * side (2-up on md, 5-up on xl); the outer grid's `gap-px` on a `bg-line`
 * background draws the hairline separators between columns.
 */
function BandCard({
  title, onViewAll, children, headerIcon, headerAction, footer, divided = true,
}: {
  title: string;
  onViewAll: () => void;
  children: ReactNode;
  /** Optional glyph rendered to the right of the "View all →" link (e.g. a calendar). */
  headerIcon?: ReactNode;
  /** Optional action control (e.g. a "+ New" button) rendered left of "View all →". */
  headerAction?: ReactNode;
  /** Optional footer row below the rows (e.g. "View full calendar →"). */
  footer?: ReactNode;
  /** Hairline dividers between rows. Off for the timeline-rail columns. */
  divided?: boolean;
}) {
  return (
    <section className="flex min-w-0 flex-col bg-surface px-4 py-4">
      <div className="mb-1 flex items-center gap-2">
        <b className="truncate text-[12.5px] font-semibold">{title}</b>
        {headerAction && <span className="ml-auto flex-none">{headerAction}</span>}
        <button type="button" onClick={onViewAll} className={`${headerAction ? '' : 'ml-auto '}flex-none font-mono text-[10.5px] text-accent transition hover:opacity-80`}>
          View all →
        </button>
        {headerIcon && <span className="flex-none text-faint">{headerIcon}</span>}
      </div>
      <div className={divided ? 'divide-y divide-line' : ''}>{children}</div>
      {footer && <div className="mt-auto pt-3">{footer}</div>}
    </section>
  );
}

/** "Low CSAT — Cooper Household" → "Cooper Household". */
function clientFromAlert(title: string): string {
  const idx = title.indexOf('— ');
  return idx >= 0 ? title.slice(idx + 2) : title;
}

/* ── Phase-2 enrichment: live Customer360 → ClientSelection rich fields ──
   Merges the live 360 (and its detail) into a Phase-1 ClientSelection, filling
   only the rich fields the compact card can't derive from the dashboard alone:
   health score/label, tier, relationship value, AI recap, tinted signals,
   timeline, and next best actions. Fields with no live source (healthDeltaPts,
   valueDeltaPct, CSAT) are intentionally left as-is from Phase 1 — we never
   fabricate them. The Phase-1 `facts`/`signals`/`summary`/`nba` shells are
   preserved and overlaid, so the card degrades gracefully if a field is empty. */

/** 0..100 health score → a short label matching the ScoreRing bands. */
function healthLabelFor(score: number): string {
  if (score >= 80) return 'Excellent';
  if (score >= 70) return 'Good';
  if (score >= 55) return 'Fair';
  return 'Needs attention';
}

/** Customer360 AiSignal tone → PanelSignal tone (the panel's tighter palette). */
const SIGNAL_TONE: Record<AiSignal['tone'], PanelSignal['tone']> = {
  positive: 'ok',
  opportunity: 'neutral',
  risk: 'risk',
  neutral: 'neutral',
};

/** Customer360Detail timeline tone → PanelTimelineEntry tone. */
const TIMELINE_TONE: Record<'positive' | 'opportunity' | 'risk' | 'neutral', PanelTimelineEntry['tone']> = {
  positive: 'ok',
  opportunity: 'warn',
  risk: 'risk',
  neutral: 'neutral',
};

function mergeEnrichment(
  prev: ClientSelection,
  c360: Customer360,
  detail: Customer360Detail | null,
): ClientSelection {
  const signalRows: PanelSignal[] = c360.aiSignals.map(s => ({
    label: `${s.label}${s.value ? ` · ${s.value}` : ''}`,
    when: '',
    tone: SIGNAL_TONE[s.tone],
  }));
  const timeline: PanelTimelineEntry[] | undefined = detail?.timeline.length
    ? detail.timeline.map(t => ({
        when: t.when,
        title: t.title,
        detail: t.detail,
        tone: TIMELINE_TONE[t.tone ?? 'neutral'],
      }))
    : prev.timeline;
  const nba = c360.nextBestActions.length ? c360.nextBestActions.map(a => a.title) : prev.nba;
  const relationshipValue =
    c360.opportunitiesValue > 0 ? formatValue(c360.opportunitiesValue, 'currencyCompact') : prev.relationshipValue;

  return {
    ...prev,
    // Rich fields from the live 360 (fall back to the Phase-1 values).
    tier: c360.segment || prev.tier,
    healthScore: c360.healthScore || prev.healthScore,
    healthLabel: c360.healthScore ? healthLabelFor(c360.healthScore) : prev.healthLabel,
    relationshipValue,
    summary: c360.aiBrief || prev.summary,
    signalRows: signalRows.length ? signalRows : prev.signalRows,
    nba,
    nbaHeadline: c360.nextBestActions[0]?.title ?? prev.nbaHeadline,
    timeline,
    // Overlay the facts the live 360 can fill; Value now reflects live pipeline,
    // Open cases the live count. CSAT has no live scalar → keep the Phase-1 '—'.
    facts: prev.facts.map(f => {
      if (f.label === 'Value' && relationshipValue) return { ...f, value: relationshipValue };
      if (f.label === 'Open cases') return { ...f, value: String(c360.casesCount) };
      return f;
    }),
  };
}
