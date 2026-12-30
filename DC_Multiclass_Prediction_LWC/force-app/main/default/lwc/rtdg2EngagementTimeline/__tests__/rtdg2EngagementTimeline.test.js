import { createElement } from 'lwc';
import Rtdg2EngagementTimeline from 'c/rtdg2EngagementTimeline';
import getWebEngagementData from '@salesforce/apex/RTDG2WebEngagementController.getWebEngagementData';
import getCrmTimelineEvents from '@salesforce/apex/CrmTimelineController.getCrmTimelineEvents';
import getMemories from '@salesforce/apex/AgentMemoryTimelineController.getMemories';

jest.mock('@salesforce/apex/RTDG2WebEngagementController.getWebEngagementData', () => {
    return { default: jest.fn() };
}, { virtual: true });

jest.mock('@salesforce/apex/CrmTimelineController.getCrmTimelineEvents', () => {
    return { default: jest.fn() };
}, { virtual: true });

jest.mock('@salesforce/apex/AgentMemoryTimelineController.getMemories', () => {
    return { default: jest.fn() };
}, { virtual: true });

describe('c-rtdg2-engagement-timeline Memories section', () => {
    const flush = () => Array.from({ length: 5 }).reduce((p) => p.then(() => {}), Promise.resolve());
    const notes = [
        { day: '2025-12-28', text: 'On 2025-12-27, it was noted that the customer accepted a job in Denver.' },
        { day: '2025-12-20', text: 'Prefers email.' },
        { day: '2025-12-10', text: 'Asked about a HELOC.' },
        { day: '2025-12-01', text: 'Older note.' }
    ];

    async function buildElement(props = {}) {
        const el = createElement('c-rtdg2-engagement-timeline', { is: Rtdg2EngagementTimeline });
        Object.assign(el, props);
        document.body.appendChild(el);
        await flush();
        return el;
    }

    beforeEach(() => {
        getWebEngagementData.mockResolvedValue('{}');
        getCrmTimelineEvents.mockResolvedValue([]);
    });

    afterEach(() => {
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
        getMemories.mockReset();
    });

    it('lists the newest three with their dates and collapses the rest behind Show all', async () => {
        getMemories.mockResolvedValue({ status: 'OK', count: 4, notes });
        const el = await buildElement({ recordId: '001000000000001AAA' });
        const items = el.shadowRoot.querySelectorAll('.memory-item');
        expect(items).toHaveLength(3);
        expect(items[0].querySelector('.memory-date').textContent).toBe('Dec 27, 2025');
        expect(items[0].querySelector('.memory-text').textContent).toBe('The customer accepted a job in Denver.');
        const toggle = el.shadowRoot.querySelector('.memories-toggle');
        expect(toggle.textContent).toBe('Show all 4');
        toggle.click();
        await flush();
        expect(el.shadowRoot.querySelectorAll('.memory-item')).toHaveLength(4);
    });

    it('drops a UTC timestamp the extractor put in the note', async () => {
        getMemories.mockResolvedValue({ status: 'OK', count: 1, notes: [
            { day: '2025-12-30', text: 'On 2025-12-30T12:00:00.000Z, the customer stated that they want to roll over their 401(k).' }
        ] });
        const el = await buildElement({ recordId: '001000000000001AAA' });
        expect(el.shadowRoot.querySelector('.memory-date').textContent).toBe('Dec 30, 2025');
        expect(el.shadowRoot.querySelector('.memory-text').textContent).toBe('The customer stated that they want to roll over their 401(k).');
    });

    it('says so when the customer has no memories', async () => {
        getMemories.mockResolvedValue({ status: 'EMPTY', count: 0, notes: [] });
        const el = await buildElement({ recordId: '001000000000001AAA' });
        expect(el.shadowRoot.querySelector('.memories-note').textContent).toContain('No memories');
    });

    it('shows a retry when Agent Memory is unavailable, and retrying reloads', async () => {
        getMemories.mockResolvedValue({ status: 'UNAVAILABLE', count: 0, notes: [] });
        const el = await buildElement({ recordId: '001000000000001AAA' });
        const retry = el.shadowRoot.querySelector('.memories .slds-alert_warning button');
        expect(retry).not.toBeNull();
        getMemories.mockResolvedValue({ status: 'OK', count: 1, notes: [notes[1]] });
        retry.click();
        await flush();
        expect(el.shadowRoot.querySelectorAll('.memory-item')).toHaveLength(1);
    });

    it('treats a failed call as unavailable', async () => {
        getMemories.mockRejectedValue(new Error('boom'));
        const el = await buildElement({ recordId: '001000000000001AAA' });
        expect(el.shadowRoot.querySelector('.memories .slds-alert_warning')).not.toBeNull();
    });

    it('is hidden for a Contact (INVALID_INPUT) and when hideMemories is set', async () => {
        getMemories.mockResolvedValue({ status: 'INVALID_INPUT', count: 0, notes: [] });
        const contact = await buildElement({ recordId: '003000000000001AAA' });
        expect(contact.shadowRoot.querySelector('.memories')).toBeNull();

        getMemories.mockClear();
        const hidden = await buildElement({ recordId: '001000000000001AAA', hideMemories: true });
        expect(hidden.shadowRoot.querySelector('.memories')).toBeNull();
        expect(getMemories).not.toHaveBeenCalled();
    });
});
