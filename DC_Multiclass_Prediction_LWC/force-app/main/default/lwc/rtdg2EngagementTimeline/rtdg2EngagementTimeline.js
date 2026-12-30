import { LightningElement, api } from 'lwc';
import getWebEngagementData from '@salesforce/apex/RTDG2WebEngagementController.getWebEngagementData';
import getCrmTimelineEvents from '@salesforce/apex/CrmTimelineController.getCrmTimelineEvents';
import getMemories from '@salesforce/apex/AgentMemoryTimelineController.getMemories';
import { parseDataGraphResponse, mergeAndSort, groupByDay, toMemoryEntry } from './timelineMappers';
import { SOURCE_CONFIG, SOURCE_ORDER } from './sourceConfig';

const LOOKBACK_OPTIONS = [
    { label: '30 days',  value: '30'  },
    { label: '60 days',  value: '60'  },
    { label: '90 days',  value: '90'  },
    { label: '180 days', value: '180' },
    { label: '365 days', value: '365' }
];
const LOOKBACK_VALUES = LOOKBACK_OPTIONS.map(o => parseInt(o.value, 10));

// Memories collapse to this many notes until "Show all" is clicked.
const MEMORIES_COLLAPSED = 3;

export default class Rtdg2EngagementTimeline extends LightningElement {
    @api recordId;

    @api dcDataGraphName = 'RTDG2';
    @api cardTitle = 'Real Time Engagements';
    @api cardTitleLink = '';
    @api feedHeight = 600;
    @api autoSize = false;
    @api showCases = false;
    @api showTasks = false;
    @api showEvents = false;
    @api showVoiceCalls = false;
    @api lookbackDays = 90;
    // Inverted because LWC forbids a Boolean @api that defaults to true (LWC1503); the Memories section is on unless hidden.
    @api hideMemories = false;

    _currentLookback = null;

    webEvents = [];
    crmEvents = [];

    memoryNotes = [];
    memoriesStatus = null;
    showAllMemories = false;

    loadingWeb = false;
    loadingCrm = false;
    loadingMemories = false;
    webError = null;
    crmError = null;

    activeSourceFilters = new Set();
    expandedIds = new Set();

    connectedCallback() {
        this.handleRefresh();
    }

    handleRefresh() {
        this.loadWebEngagements();
        this.loadCrmEvents();
        this.loadMemories();
    }

    handleLookbackChange(event) {
        const next = parseInt(event.detail.value, 10);
        if (Number.isNaN(next) || next === this.effectiveLookbackDays) return;
        this._currentLookback = next;
        this.webEvents = [];
        this.crmEvents = [];
        this.activeSourceFilters = new Set();
        // Memories aren't bounded by the lookback window, so they aren't reloaded here.
        this.loadWebEngagements();
        this.loadCrmEvents();
    }

    get lookbackOptions() {
        return LOOKBACK_OPTIONS;
    }

    get currentLookback() {
        const effective = this._currentLookback != null
            ? this._currentLookback
            : (LOOKBACK_VALUES.includes(this.lookbackDays) ? this.lookbackDays : 90);
        return String(effective);
    }

    get effectiveLookbackDays() {
        if (this._currentLookback != null) return this._currentLookback;
        return LOOKBACK_VALUES.includes(this.lookbackDays) ? this.lookbackDays : 90;
    }

    async loadWebEngagements() {
        this.loadingWeb = true;
        this.webError = null;
        try {
            // Use getWebEngagementData directly (hot path only) since RTDG2
            // has a different DMO structure than the cold-store backfill expects.
            const raw = await getWebEngagementData({
                accountId: this.recordId,
                dataGraphName: this.dcDataGraphName
            });
            this.webEvents = parseDataGraphResponse(raw);
            this.maybeAutoEnableChips();
        } catch (e) {
            console.error('Web engagements load failed:', e);
            this.webError = "Couldn't load web engagements.";
        } finally {
            this.loadingWeb = false;
        }
    }

    async loadCrmEvents() {
        const enabled = this.enabledCrmSources;
        if (enabled.length === 0) {
            this.crmEvents = [];
            return;
        }
        this.loadingCrm = true;
        this.crmError = null;
        try {
            const events = await getCrmTimelineEvents({
                recordId: this.recordId,
                enabledSources: enabled,
                lookbackDays: this.effectiveLookbackDays
            });
            this.crmEvents = events || [];
            this.maybeAutoEnableChips();
        } catch (e) {
            console.error('CRM events load failed:', e);
            this.crmError = "Couldn't load CRM activity.";
        } finally {
            this.loadingCrm = false;
        }
    }

    async loadMemories() {
        if (this.hideMemories) {
            this.memoriesStatus = null;
            return;
        }
        this.loadingMemories = true;
        try {
            const res = await getMemories({ recordId: this.recordId });
            this.memoryNotes = (res && res.notes) || [];
            this.memoriesStatus = res ? res.status : 'UNAVAILABLE';
        } catch (e) {
            console.error('Memories load failed:', e);
            this.memoryNotes = [];
            this.memoriesStatus = 'UNAVAILABLE';
        } finally {
            this.loadingMemories = false;
        }
    }

    handleToggleMemories() {
        this.showAllMemories = !this.showAllMemories;
    }

    // Hidden on Contact pages (INVALID_INPUT: memories are keyed by the Account) and until the first answer arrives.
    get showMemoriesSection() {
        return !this.hideMemories && this.memoriesStatus !== null && this.memoriesStatus !== 'INVALID_INPUT';
    }

    get memoryEntries() {
        const all = this.memoryNotes.map((n, i) => toMemoryEntry(n, i));
        return this.showAllMemories ? all : all.slice(0, MEMORIES_COLLAPSED);
    }

    get memoriesHasNotes() { return this.memoriesStatus === 'OK' && this.memoryNotes.length > 0; }
    get memoriesIsEmpty() { return this.memoriesStatus === 'EMPTY'; }
    get memoriesUnavailable() { return this.memoriesStatus === 'UNAVAILABLE'; }
    get memoriesCountLabel() { return String(this.memoryNotes.length); }
    get hasMoreMemories() { return this.memoryNotes.length > MEMORIES_COLLAPSED; }
    get memoriesToggleLabel() {
        return this.showAllMemories ? 'Show fewer' : `Show all ${this.memoryNotes.length}`;
    }

    handleToggle(event) {
        const itemId = event.currentTarget.dataset.id;
        if (this.expandedIds.has(itemId)) {
            this.expandedIds.delete(itemId);
        } else {
            this.expandedIds.add(itemId);
        }
        this.expandedIds = new Set(this.expandedIds);
    }

    get feedStyle() {
        const cap = this.autoSize ? '90vh' : `${this.feedHeight}px`;
        return `max-height: ${cap}; overflow-y: auto;`;
    }

    get headerTitleIsLink() {
        return Boolean(this.cardTitleLink);
    }

    get enabledCrmSources() {
        const out = [];
        if (this.showCases)      out.push('case');
        if (this.showTasks)      out.push('task');
        if (this.showEvents)     out.push('event');
        if (this.showVoiceCalls) out.push('voice');
        return out;
    }

    get mergedEvents() {
        const merged = mergeAndSort(this.webEvents, this.crmEvents);
        return merged.map(evt => ({
            ...evt,
            isExpanded: this.expandedIds.has(evt.id)
        }));
    }

    get sourceCounts() {
        const counts = {};
        for (const evt of this.mergedEvents) {
            counts[evt.source] = (counts[evt.source] || 0) + 1;
        }
        return counts;
    }

    get availableChips() {
        const counts = this.sourceCounts;
        const chips = [];

        const total = this.mergedEvents.length;
        const allActive = SOURCE_ORDER.every(s =>
            counts[s] === undefined || this.activeSourceFilters.has(s)
        );
        chips.push({
            source: '__all__',
            label: 'All',
            count: total,
            cssClass: 'chip ' + (allActive ? 'chip-on' : ''),
            style: ''
        });

        for (const s of SOURCE_ORDER) {
            if (!counts[s]) continue;
            const cfg = SOURCE_CONFIG[s];
            chips.push({
                source: s,
                label: cfg.chipLabel,
                count: counts[s],
                cssClass: 'chip chip--colored ' + (this.activeSourceFilters.has(s) ? 'chip-on' : ''),
                style: `--chip-color: ${cfg.color};`
            });
        }
        return chips;
    }

    get groupedByDay() {
        const filtered = this.mergedEvents.filter(e =>
            this.activeSourceFilters.size === 0 || this.activeSourceFilters.has(e.source)
        );
        return groupByDay(filtered);
    }

    get hasAnyEvents() {
        return this.mergedEvents.length > 0;
    }

    get isCrmLoadingChip() {
        return this.loadingCrm && !this.loadingWeb;
    }

    get isInitialLoading() {
        return this.loadingWeb && this.webEvents.length === 0;
    }

    get isWebLoadedAndEmpty() {
        return !this.loadingWeb && !this.hasAnyEvents;
    }

    maybeAutoEnableChips() {
        if (this.mergedEvents.length === 0) return;

        const counts = this.sourceCounts;
        const availableSources = SOURCE_ORDER.filter(s => counts[s]);

        if (this.activeSourceFilters.size === 0) {
            this.activeSourceFilters = new Set(availableSources);
            return;
        }

        const updated = new Set(this.activeSourceFilters);
        let changed = false;
        for (const s of availableSources) {
            if (!updated.has(s)) {
                updated.add(s);
                changed = true;
            }
        }
        if (changed) {
            this.activeSourceFilters = updated;
        }
    }

    handleChipToggle(event) {
        const source = event.currentTarget.dataset.source;
        if (source === '__all__') {
            const counts = this.sourceCounts;
            const allActive = SOURCE_ORDER.every(s =>
                counts[s] === undefined || this.activeSourceFilters.has(s)
            );
            if (allActive) {
                this.activeSourceFilters = new Set();
            } else {
                this.activeSourceFilters = new Set(SOURCE_ORDER.filter(s => counts[s]));
            }
            return;
        }
        const next = new Set(this.activeSourceFilters);
        if (next.has(source)) next.delete(source);
        else next.add(source);
        this.activeSourceFilters = next;
    }

    handleRetryWeb()  { this.loadWebEngagements(); }
    handleRetryCrm()  { this.loadCrmEvents(); }
    handleRetryMemories() { this.loadMemories(); }
}