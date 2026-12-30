/**
 * Pure functions for the RTDG2 multi-source timeline.
 *
 * Parses the RTDG2 data graph response which contains:
 * - ssot__ProductBrowseEngagement__dlm arrays nested under Individual links
 * - Boosted_Offer_Ranking_Eligibility__cio / Offer_Ranked_Eligibility__cio
 * - Top-level profile fields (Last_Web_Category_Interest__c, etc.)
 */

import { SOURCE_CONFIG } from './sourceConfig';

/**
 * Decodes the 5 HTML entities that Data Cloud's wrapped-blob shape produces.
 */
function decodeEntities(html) {
    if (!html) return '';
    return String(html)
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g,  '<')
        .replace(/&gt;/g,  '>')
        .replace(/&amp;/g, '&');
}

export function parseDataGraphResponse(rawResponse) {
    if (!rawResponse || rawResponse === '[]') return [];

    let parsed;
    try {
        parsed = JSON.parse(rawResponse);
    } catch (e) {
        console.error('parseDataGraphResponse: invalid JSON', e);
        return [];
    }

    let graphData = null;
    if (parsed?.data?.[0]?.json_blob__c) {
        try {
            graphData = JSON.parse(decodeEntities(parsed.data[0].json_blob__c));
        } catch (e) {
            console.error('parseDataGraphResponse: failed to parse inner blob', e);
            return [];
        }
    } else {
        graphData = parsed;
    }

    if (!graphData) return [];

    const collected = [];

    // Walk the entire response tree looking for ssot__ProductBrowseEngagement__dlm arrays
    const visit = (node) => {
        if (!node || typeof node !== 'object') return;

        // RTDG2 structure: engagements are in ssot__ProductBrowseEngagement__dlm
        if (Array.isArray(node.ssot__ProductBrowseEngagement__dlm)) {
            for (const e of node.ssot__ProductBrowseEngagement__dlm) {
                collected.push(mapProductBrowseEngagement(e, node));
            }
        }

        for (const child of Object.values(node)) {
            if (Array.isArray(child)) {
                child.forEach(visit);
            } else if (child && typeof child === 'object') {
                visit(child);
            }
        }
    };
    visit(graphData);

    // Dedupe by id
    const byId = new Map();
    for (const evt of collected) {
        if (evt.id) byId.set(evt.id, evt);
    }
    return [...byId.values()].sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
}

/**
 * Maps a single ssot__ProductBrowseEngagement__dlm record to a timeline event.
 * parentIndividual is the parent ssot__Individual__dlm node, used to get
 * context like Last_Web_Category_Interest__c / Last_Web_Product_Interest__c.
 */
function mapProductBrowseEngagement(e, parentIndividual) {
    const action = e.ssot__EngagementChannelActionId__c || '';
    const productId = e.ssot__ProductId__c || '';
    const category = e.ssot__ProductCategoryName__c || '';

    // Build title from the action and product
    let title = action;
    if (productId && action !== 'Viewed Homepage' && action !== 'Viewed Dashboard') {
        title = `${action} — ${productId}`;
    }

    // Subtitle from category or action type
    let subtitle = 'Web Engagement';
    let icon = SOURCE_CONFIG.web.defaultIcon;

    if (action === 'Viewed Homepage') {
        subtitle = 'Homepage Visit';
        icon = 'standard:home';
    } else if (action === 'Viewed Dashboard') {
        subtitle = 'Dashboard Visit';
        icon = 'standard:dashboard';
    } else if (action === 'Viewed Product Detail') {
        subtitle = category || 'Product Viewed';
        icon = 'standard:product_item';
    } else if (action === 'Product Interest Captured') {
        subtitle = category || 'Interest Captured';
        icon = 'standard:lead';
    } else if (action === 'Page Viewed') {
        subtitle = 'Page View';
        icon = 'custom:custom68';
    } else if (action.includes('Application')) {
        subtitle = 'Application';
        icon = 'standard:document';
    } else if (action.includes('Contact')) {
        subtitle = 'Contact Request';
        icon = 'custom:custom105';
    }

    const details = [];
    if (action) details.push({ label: 'Action', value: action });
    if (productId) details.push({ label: 'Product', value: productId });
    if (category) details.push({ label: 'Category', value: category });
    if (e.ssot__EngagementChannelTypeId__c) {
        details.push({ label: 'Channel Type', value: e.ssot__EngagementChannelTypeId__c });
    }
    if (e.ssot__IndividualId__c) {
        details.push({ label: 'Individual ID', value: e.ssot__IndividualId__c });
    }
    // Add parent context if available
    if (parentIndividual?.Last_Web_Product_Interest__c) {
        details.push({ label: 'Latest Product Interest', value: parentIndividual.Last_Web_Product_Interest__c });
    }
    if (parentIndividual?.Last_Web_Category_Interest__c) {
        details.push({ label: 'Latest Category Interest', value: parentIndividual.Last_Web_Category_Interest__c });
    }

    return {
        id: e.ssot__Id__c,
        source: 'web',
        sourceLabel: SOURCE_CONFIG.web.label,
        iconName: icon,
        iconColor: SOURCE_CONFIG.web.color,
        occurredAt: e.ssot__EngagementDateTm__c,
        title,
        subtitle,
        recordUrl: null,
        details: details.filter(d => d.value !== null && d.value !== undefined)
    };
}

export function mergeAndSort(webEvents, crmEvents) {
    const all = [...(webEvents || []), ...(crmEvents || [])];
    const byId = new Map();
    for (const evt of all) {
        if (evt && evt.id) byId.set(evt.id, evt);
    }
    return [...byId.values()]
        .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt))
        .map(evt => ({
            ...evt,
            cssClass: `stream-card stream-card-${evt.source}`,
            leftRailStyle: `border-left-color: ${evt.iconColor};`,
            expanded: false
        }));
}

export function groupByDay(events, locale = 'en-US') {
    if (!events || events.length === 0) return [];

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const buckets = new Map();
    for (const evt of events) {
        const d = new Date(evt.occurredAt);
        if (Number.isNaN(d.getTime())) continue;
        const dayKey = d.toISOString().slice(0, 10);
        if (!buckets.has(dayKey)) {
            buckets.set(dayKey, { dayKey, dayLabel: formatDayLabel(d, today, yesterday, locale), events: [] });
        }
        buckets.get(dayKey).events.push(evt);
    }
    return [...buckets.values()];
}

function formatDayLabel(d, today, yesterday, locale) {
    const dayStart = new Date(d);
    dayStart.setHours(0, 0, 0, 0);

    if (dayStart.getTime() === today.getTime()) {
        return `Today \u00b7 ${d.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}`;
    }
    if (dayStart.getTime() === yesterday.getTime()) {
        return `Yesterday \u00b7 ${d.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}`;
    }
    return d.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
}

// "On 2026-12-28, it was noted that ..." is how the memory extractor opens most notes; that date is the day the
// customer spoke, so it replaces the saved date and the lead-in is dropped.
const MEMORY_LEAD_IN = /^\s*On (\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2}))?),?\s*(?:it was (?:noted|recorded|mentioned|reported) that\s+)?([\s\S]*)$/i;

function memoryDayLabel(day, locale) {
    // The extractor sometimes writes a full UTC timestamp ("2026-12-30T05:30:08.000Z"); show that instant as the viewer's local day.
    if (/^\d{4}-\d{2}-\d{2}T/.test(day || '')) {
        const at = new Date(day);
        if (!Number.isNaN(at.getTime())) {
            const sameYear = at.getFullYear() === new Date().getFullYear();
            return at.toLocaleDateString(locale, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
        }
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
    if (!m) return day || 'undated';
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    const sameYear = d.getUTCFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(locale, {
        month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC'
    });
}

/**
 * One memory note for the Memories section: { key, dateLabel, text }. day is YYYY-MM-DD or 'undated'.
 */
export function toMemoryEntry(note, index, locale = 'en-US') {
    let text = String(note.text || '').trim();
    let dateLabel = `Saved ${memoryDayLabel(note.day, locale)}`;
    const lead = MEMORY_LEAD_IN.exec(text);
    if (lead && lead[2]) {
        dateLabel = memoryDayLabel(lead[1], locale);
        text = lead[2];
    }
    return { key: `memory-${index}`, dateLabel, text: text.charAt(0).toUpperCase() + text.slice(1) };
}
