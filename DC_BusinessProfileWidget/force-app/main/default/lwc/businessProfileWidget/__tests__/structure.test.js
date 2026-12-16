import { createElement } from 'lwc';
import BusinessProfileWidget from 'c/businessProfileWidget';
import getProfileData from '@salesforce/apex/BusinessProfileWidgetController.getProfileData';

const mockNavigate = jest.fn();
jest.mock('lightning/navigation', () => {
    const Navigate = Symbol('Navigate');
    const NavigationMixin = Base => class extends Base {
        [Navigate](page) {
            mockNavigate(page);
        }
    };
    NavigationMixin.Navigate = Navigate;
    return { NavigationMixin };
});

jest.mock('@salesforce/apex/BusinessProfileWidgetController.getProfileData', () => ({
    default: jest.fn()
}), { virtual: true });

const subsidiary = { kind: 'account', accountId: '001000000000011AAA', name: 'Example Supply', sublabel: 'Subsidiary' };
const executive = { kind: 'contact', contactId: '003000000000012AAA', name: 'Taylor Example', title: 'President and CEO', acrRole: 'Employee' };
const person = { name: 'Jordan M Example', title: 'Senior Analyst', acrRole: 'Client', personAccountId: '001000000000003AAA', contactId: '003000000000003AAA' };

async function openStructure(data, showKeyContacts = true) {
    getProfileData.mockResolvedValue(JSON.stringify({ companyName: 'Example Manufacturing', ...data }));
    const el = createElement('c-business-profile-widget', { is: BusinessProfileWidget });
    el.recordId = '001000000000010AAA';
    el.showKeyContacts = showKeyContacts;
    document.body.appendChild(el);
    await Promise.resolve();
    await Promise.resolve();
    const root = el.shadowRoot;
    root.querySelector('[data-tab="structure"]').click();
    await Promise.resolve();
    return root;
}

afterEach(() => {
    document.body.replaceChildren();
    jest.clearAllMocks();
});

describe('Business Profile Structure', () => {
    it('keeps companies in the chart and lists the executive once with title and role', async () => {
        const root = await openStructure({ orgChartChildren: [subsidiary, executive], keyContacts: [person, executive] });
        expect(root.querySelectorAll('.wp-org-tier--children .wp-org-node')).toHaveLength(1);
        expect(root.querySelector('.wp-org-node--account').textContent).toContain('Subsidiary');
        expect(root.querySelectorAll('.wp-contact-card')).toHaveLength(2);
        expect(root.querySelector('.wp-contact-role').textContent).toBe('President and CEO · Employee');
        expect(root.querySelector('.wp-contact-badge').textContent).toBe('Executive');
        expect(root.querySelector('.wp-org-chart').getAttribute('role')).toBe('group');
    });

    it('navigates to the correct Salesforce record type for each person and company', async () => {
        const root = await openStructure({ orgChartChildren: [subsidiary], keyContacts: [person, executive] });
        for (const [id, type] of [[subsidiary.accountId, 'Account'], [executive.contactId, 'Contact'], [person.personAccountId, 'Account']]) {
            root.querySelector('button[data-id="' + id + '"]').click();
            expect(mockNavigate).toHaveBeenLastCalledWith({
                type: 'standard__recordPage',
                attributes: { recordId: id, objectApiName: type, actionName: 'view' }
            });
        }
    });

    it('retains the featured Contact when the separate contact list is hidden', async () => {
        const root = await openStructure({ orgChartChildren: [executive], keyContacts: [executive] }, false);
        expect(root.querySelector('.wp-org-node--contact button').dataset.id).toBe(executive.contactId);
        expect(root.querySelector('.wp-contact-list')).toBeNull();
    });

    it('avoids invented account, contact and referral data on an empty profile', async () => {
        const root = await openStructure({ subsidiaries: 0 });
        expect(root.querySelector('.wp-org-tier--children')).toBeNull();
        expect(root.textContent).not.toMatch(/Private wealth introductions|Commercial \+ treasury|RM coverage \+ executives/);
    });
});
