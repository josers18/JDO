@IsTest
private class AgentMemoryCardTest {

    private static final String YEAR = String.valueOf(Date.today().year());

    private static AgentMemoryRead.Result one(String savedDay, String content) {
        AgentMemoryRead.Result r = new AgentMemoryRead.Result();
        r.status = 'OK';
        r.count = 1;
        r.days = new List<String>{ savedDay };
        r.texts = new List<String>{ content };
        return r;
    }

    private static AgentMemoryRead.Result notes(String status, Integer n) {
        AgentMemoryRead.Result r = new AgentMemoryRead.Result();
        r.status = status;
        r.count = n;
        r.days = new List<String>();
        r.texts = new List<String>();
        for (Integer i = 0; i < n && i < 10; i++) {
            r.days.add(YEAR + '-12-' + (28 - i));
            r.texts.add('Note ' + i + '.');
        }
        return r;
    }

    @IsTest
    static void splitsOneNoteIntoTitledEntriesDatedByWhenTheCustomerSpoke() {
        String content = 'On ' + YEAR + '-12-28, it was noted that the customer has accepted a new job in Denver and is planning to move there in March. '
            + 'It was also recorded that the customer travels for work about twice a month, primarily to Chicago and Austin.';
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(one(YEAR + '-12-29', content), 'Amanda B Hernandez', 'West Shirleyburgh, VA');
        System.assert(c.hasNotes);
        System.assert(!c.showMessage);
        System.assert(c.hasPlace);
        System.assertEquals('1 note', c.countLabel);
        System.assertEquals('Moving to Denver', c.e1Title);
        System.assertEquals('home', c.e1Icon);
        System.assertEquals('Dec 28', c.e1Date);
        System.assertEquals('Accepted a new job in Denver and is planning to move there in March.', c.e1Text);
        System.assertEquals('Frequent travel', c.e2Title);
        System.assertEquals('plane', c.e2Icon);
        System.assertEquals('Travels for work about twice a month, primarily to Chicago and Austin.', c.e2Text);
        System.assert(!c.e3Has);
        System.assert(!c.hasFollowUp);
        System.assert(!c.hasMore);
    }

    @IsTest
    static void flagsAnUnresolvedProblemForFollowUp() {
        String content = 'On ' + YEAR + '-12-29, it was noted that this is the third call about the same unresolved issue. The customer was logged out of the mobile app twice while paying a bill.';
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(one(YEAR + '-12-29', content), 'Christopher Y Perez', 'Jonesport, CA');
        System.assertEquals('Service issue', c.e1Title);
        System.assertEquals('alert-triangle', c.e1Icon);
        System.assertEquals('Mobile app issue', c.e2Title);
        System.assertEquals('The customer was logged out of the mobile app twice while paying a bill.', c.e2Text);
        System.assert(c.hasFollowUp);
    }

    @IsTest
    static void fallsBackToTheSavedDayAndAGenericTitleWhenTheNoteHasNeither() {
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(one(YEAR + '-12-29', 'Prefers email over calls.'), 'X', '');
        System.assertEquals('Customer note', c.e1Title);
        System.assertEquals('file-text', c.e1Icon);
        System.assertEquals('Saved Dec 29', c.e1Date);
        System.assertEquals('Prefers email over calls.', c.e1Text);
        System.assert(!c.hasPlace);
    }

    @IsTest
    static void showsTheYearForOlderNotesAndKeepsTheSubjectWhenStrippingItWouldReadBadly() {
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(one('2020-02-01', 'On 2020-01-05, it was noted that the customer has a mortgage.'), 'X', '');
        System.assertEquals('Jan 5, 2020', c.e1Date);
        System.assertEquals('The customer has a mortgage.', c.e1Text);
        System.assertEquals('Money and goals', c.e1Title);
    }

    @IsTest
    static void dropsAUtcTimestampFromTheLeadInAndShowsTheLocalDay() {
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(one('2020-01-05', 'On 2020-01-05T12:00:00.000Z, the customer stated that they want to roll over their 401(k) from a previous employer.'), 'X', '');
        System.assertEquals('Jan 5, 2020', c.e1Date);
        System.assertEquals('Stated that they want to roll over their 401(k) from a previous employer.', c.e1Text);
    }

    @IsTest
    static void aMonthIsNotAPlace() {
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(one(YEAR + '-12-29', 'Plans to move there in March.'), 'X', '');
        System.assertEquals('Moving', c.e1Title);
    }

    @IsTest
    static void capsAtFiveEntriesAndCountsTheRest() {
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.build(notes('OK', 8), 'X', '');
        System.assert(c.e5Has);
        System.assert(c.hasMore);
        System.assertEquals('3 older updates not shown', c.moreLabel);
    }

    @IsTest
    static void emptyAndUnavailableShowAMessageAndNoEntries() {
        AgentMemoryCard.MemoryCard empty = AgentMemoryCard.build(notes('EMPTY', 0), 'X', '');
        System.assert(!empty.hasNotes && empty.showMessage && !empty.e1Has);
        System.assert(empty.message.contains('No recent notes'), empty.message);
        AgentMemoryCard.MemoryCard down = AgentMemoryCard.build(notes('UNAVAILABLE', 0), 'X', '');
        System.assert(down.showMessage && down.message.contains('could not be loaded'), down.message);
    }

    @IsTest
    static void getCardIsReadOnlyAndFallsBackWhenTheIdIsNotAnAccount() {
        AgentMemoryCard.CardRequest req = new AgentMemoryCard.CardRequest();
        req.accountId = '003000000000001AAA';
        AgentMemoryCard.MemoryCard c = AgentMemoryCard.getCard(new List<AgentMemoryCard.CardRequest>{ req })[0].memory;
        System.assertEquals('INVALID_INPUT', c.status);
        System.assertEquals('Customer', c.name);
        System.assert(c.showMessage);
    }
}
