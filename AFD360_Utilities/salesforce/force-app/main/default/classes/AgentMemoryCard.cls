// Read-only invocable behind the afd360MemoryCard HXL widget: the customer's recent Customer_Memory notes as one card,
// reading through AgentMemoryRead. Never writes. Each sentence of a note becomes one entry with a title and icon picked
// from keywords (Beacon returns no title). Up to five entries show; the card says how many older ones were left out.
global with sharing class AgentMemoryCard {

    private static final Integer SLOTS = 5;
    private static final String FALLBACK_TITLE = 'Customer note';
    private static final String FALLBACK_ICON = 'file-text';
    private static final List<String> MONTHS = new List<String>{ 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December' };

    // The extractor opens most notes with "On 2026-12-28, it was noted that ..."; that date is the day the customer spoke.
    private static final Pattern LEAD_IN = Pattern.compile('(?is)^\\s*On (\\d{4}-\\d{2}-\\d{2}(?:T[\\d:.]+(?:Z|[+-]\\d{2}:?\\d{2}))?),?\\s*(?:it was (?:noted|recorded|mentioned|reported) that\\s+)?(.*)$');
    private static final Pattern REPORTED = Pattern.compile('(?is)^it was (?:also )?(?:noted|recorded|mentioned|reported) that\\s+(.*)$');
    // "the customer travels ..." / "the customer has accepted ..." lose the subject; "is", "has a" and the like keep it.
    private static final Pattern SUBJECT = Pattern.compile('(?is)^the (?:customer|client)\\s+(?:also\\s+)?(?:(?:has|had)\\s+)?((?!(?:is|was|are|were|has|had|does|did|will|would|can|been|not|a|an|the|no)\\b)[a-z]+(?:s|ed|en)\\b.*)$');
    private static final String SENTENCE_END = '(?<=[.!?])\\s+(?=[A-Z])';

    private static final Pattern ISSUE = Pattern.compile('(?i)\\b(?:unresolved|not resolved|third call|second call|complain\\w*|frustrat\\w*|logged out|locked out|outage|dispute\\w*|fraud\\w*|problem\\w*|issue|error)\\b');
    private static final Pattern APP = Pattern.compile('(?i)\\b(?:mobile app|app)\\b');
    private static final Pattern MOVE = Pattern.compile('(?i)\\b(?:mov(?:e|es|ed|ing)|relocat\\w*|new home|buying a (?:home|house))\\b');
    private static final Pattern PLACE = Pattern.compile('\\b(?:to|in)\\s+([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)');
    private static final Pattern TRAVEL = Pattern.compile('(?i)\\b(?:travel\\w*|trips?|flights?|vacation\\w*|abroad|overseas|holiday\\w*)\\b');
    private static final Pattern OFTEN = Pattern.compile('(?i)\\b(?:frequent\\w*|often|twice|monthly|weekly|regularly|every)\\b');
    private static final Pattern WORK = Pattern.compile('(?i)\\b(?:job|employ\\w*|promot\\w*|career|retir\\w*|laid off|business|salary|raise)\\b');
    private static final Pattern FAMILY = Pattern.compile('(?i)\\b(?:baby|child\\w*|kids?|married|wedding|spouse|wife|husband|daughter|son|family|pregnan\\w*|divorc\\w*)\\b');
    private static final Pattern MONEY = Pattern.compile('(?i)\\b(?:goals?|sav(?:e|es|ing|ings)|invest\\w*|college|tuition|loans?|mortgage|refinanc\\w*|budget|credit)\\b');

    @InvocableMethod(label='Get Customer Memory Card' description='Shows what the customer told Customer Context Agent in earlier conversations as a card, newest first. Read-only.')
    global static List<CardResponse> getCard(List<CardRequest> requests) {
        List<CardResponse> responses = new List<CardResponse>();
        for (CardRequest req : requests) {
            AgentMemoryRead.Request read = new AgentMemoryRead.Request();
            read.accountId = req.accountId;
            AgentMemoryRead.Result notes = AgentMemoryRead.recall(new List<AgentMemoryRead.Request>{ read })[0];
            String id = req.accountId == null ? '' : req.accountId.trim();
            List<Account> found = id.startsWith('001') && AgentMemoryClient.isSafeId(id)
                ? [SELECT Id, Name, BillingCity, BillingState FROM Account WHERE Id = :id WITH USER_MODE LIMIT 1]
                : new List<Account>();
            CardResponse res = new CardResponse();
            if (found.isEmpty()) {
                res.memory = build(notes, 'Customer', '');
            } else {
                Account a = found[0];
                String place = String.join(new List<String>{ a.BillingCity == null ? '' : a.BillingCity, a.BillingState == null ? '' : a.BillingState }, ', ').removeStart(', ').removeEnd(', ');
                res.memory = build(notes, a.Name, place);
            }
            responses.add(res);
        }
        return responses;
    }

    @TestVisible
    private static MemoryCard build(AgentMemoryRead.Result notes, String name, String place) {
        MemoryCard c = new MemoryCard();
        c.status = notes.status;
        c.name = name;
        c.place = place;
        c.hasPlace = String.isNotBlank(place);
        c.hasNotes = notes.status == 'OK';
        c.showMessage = !c.hasNotes;
        Integer total = notes.count == null ? 0 : notes.count;
        c.countLabel = total + (total == 1 ? ' note' : ' notes');
        c.message = notes.status == 'EMPTY' ? 'No recent notes from this client\'s own conversations.'
            : notes.status == 'UNAVAILABLE' ? 'The client\'s recent notes could not be loaded right now. Try again in a moment.'
            : 'Open an Account record to see that client\'s recent notes.';
        List<String> days = notes.days == null ? new List<String>() : notes.days;
        List<String> texts = notes.texts == null ? new List<String>() : notes.texts;
        List<Fact> facts = new List<Fact>();
        for (Integer i = 0; i < days.size() && i < texts.size(); i++) {
            facts.addAll(factsOf(days[i], texts[i]));
        }
        c.hasFollowUp = false;
        for (Integer i = 0; i < facts.size() && i < SLOTS; i++) {
            setEntry(c, i, facts[i]);
            c.hasFollowUp = c.hasFollowUp || facts[i].followUp;
        }
        Integer hidden = Math.max(0, facts.size() - SLOTS) + Math.max(0, total - days.size());
        c.hasMore = hidden > 0;
        c.moreLabel = hidden + ' older ' + (hidden == 1 ? 'update' : 'updates') + ' not shown';
        return c;
    }

    // One note becomes one fact per sentence, all dated with the day the customer spoke (or the saved day when the text has none).
    @TestVisible
    private static List<Fact> factsOf(String savedDay, String content) {
        List<Fact> facts = new List<Fact>();
        String body = content == null ? '' : content.trim();
        String label = 'Saved ' + dayLabel(savedDay);
        Matcher lead = LEAD_IN.matcher(body);
        if (lead.matches()) {
            String spoken = dayLabel(lead.group(1));
            if (spoken != lead.group(1)) {
                label = spoken;
                body = lead.group(2);
            }
        }
        for (String sentence : body.split(SENTENCE_END)) {
            String text = plain(sentence.trim());
            if (String.isBlank(text)) {
                continue;
            }
            Fact f = new Fact();
            f.day = label;
            f.text = text;
            classify(f);
            facts.add(f);
        }
        return facts;
    }

    private static String plain(String sentence) {
        String s = sentence;
        Matcher reported = REPORTED.matcher(s);
        if (reported.matches()) {
            s = reported.group(1);
        }
        Matcher subject = SUBJECT.matcher(s);
        if (subject.matches()) {
            s = subject.group(1);
        }
        return s.length() == 0 ? s : s.substring(0, 1).toUpperCase() + s.substring(1);
    }

    private static void classify(Fact f) {
        String t = f.text;
        f.followUp = false;
        if (ISSUE.matcher(t).find()) {
            f.followUp = true;
            f.title = APP.matcher(t).find() ? 'Mobile app issue' : 'Service issue';
            f.icon = 'alert-triangle';
        } else if (MOVE.matcher(t).find()) {
            String town = placeIn(t);
            f.title = town == null ? 'Moving' : 'Moving to ' + town;
            f.icon = 'home';
        } else if (TRAVEL.matcher(t).find()) {
            f.title = OFTEN.matcher(t).find() ? 'Frequent travel' : 'Travel plans';
            f.icon = 'plane';
        } else if (WORK.matcher(t).find()) {
            f.title = 'Work';
            f.icon = 'briefcase';
        } else if (FAMILY.matcher(t).find()) {
            f.title = 'Family';
            f.icon = 'users';
        } else if (MONEY.matcher(t).find()) {
            f.title = 'Money and goals';
            f.icon = 'dollar-sign';
        } else {
            f.title = FALLBACK_TITLE;
            f.icon = FALLBACK_ICON;
        }
    }

    // First capitalized place after "to" or "in" that is not a month ("move there in March").
    private static String placeIn(String text) {
        Matcher m = PLACE.matcher(text);
        while (m.find()) {
            if (!MONTHS.contains(m.group(1))) {
                return m.group(1);
            }
        }
        return null;
    }

    // 'YYYY-MM-DD' becomes 'Dec 28' (or 'Dec 28, 2025' outside the current year); anything else (such as 'undated') is shown as is.
    // A UTC timestamp ('2026-12-30T05:30:08.000Z') becomes the running user's local day.
    private static String dayLabel(String day) {
        if (day != null && day.length() > 10 && day.substring(10, 11) == 'T') {
            try {
                Datetime at = Datetime.valueOfGmt(day.substring(0, 10) + ' ' + day.substring(11, 19));
                return at.format(at.yearGmt() == Date.today().year() ? 'MMM d' : 'MMM d, yyyy');
            } catch (Exception e) {
                return day;
            }
        }
        if (day == null || day.length() != 10) {
            return day;
        }
        try {
            Date d = Date.valueOf(day);
            return Datetime.newInstanceGmt(d, Time.newInstance(0, 0, 0, 0)).formatGmt(d.year() == Date.today().year() ? 'MMM d' : 'MMM d, yyyy');
        } catch (Exception e) {
            return day;
        }
    }

    private static void setEntry(MemoryCard c, Integer slot, Fact f) {
        switch on slot {
            when 0 { c.e1Has = true; c.e1Title = f.title; c.e1Icon = f.icon; c.e1Date = f.day; c.e1Text = f.text; }
            when 1 { c.e2Has = true; c.e2Title = f.title; c.e2Icon = f.icon; c.e2Date = f.day; c.e2Text = f.text; }
            when 2 { c.e3Has = true; c.e3Title = f.title; c.e3Icon = f.icon; c.e3Date = f.day; c.e3Text = f.text; }
            when 3 { c.e4Has = true; c.e4Title = f.title; c.e4Icon = f.icon; c.e4Date = f.day; c.e4Text = f.text; }
            when else { c.e5Has = true; c.e5Title = f.title; c.e5Icon = f.icon; c.e5Date = f.day; c.e5Text = f.text; }
        }
    }

    @TestVisible
    private class Fact {
        public String day;
        public String text;
        public String title;
        public String icon;
        public Boolean followUp;
    }

    global class CardRequest {
        @InvocableVariable(label='Account Id' description='Id of the customer person account (001...)' required=true)
        global String accountId;
    }

    global class CardResponse {
        @InvocableVariable(label='Customer Memory Card')
        global MemoryCard memory;
    }

    global class MemoryCard {
        @InvocableVariable global String status;
        @InvocableVariable global String name;
        @InvocableVariable global String place;
        @InvocableVariable global Boolean hasPlace = false;
        @InvocableVariable global Boolean hasNotes = false;
        @InvocableVariable global Boolean showMessage = false;
        @InvocableVariable global String message;
        @InvocableVariable global String countLabel;
        @InvocableVariable global Boolean hasFollowUp = false;
        @InvocableVariable global Boolean hasMore = false;
        @InvocableVariable global String moreLabel;
        @InvocableVariable global Boolean e1Has = false;
        @InvocableVariable global String e1Title;
        @InvocableVariable global String e1Icon;
        @InvocableVariable global String e1Date;
        @InvocableVariable global String e1Text;
        @InvocableVariable global Boolean e2Has = false;
        @InvocableVariable global String e2Title;
        @InvocableVariable global String e2Icon;
        @InvocableVariable global String e2Date;
        @InvocableVariable global String e2Text;
        @InvocableVariable global Boolean e3Has = false;
        @InvocableVariable global String e3Title;
        @InvocableVariable global String e3Icon;
        @InvocableVariable global String e3Date;
        @InvocableVariable global String e3Text;
        @InvocableVariable global Boolean e4Has = false;
        @InvocableVariable global String e4Title;
        @InvocableVariable global String e4Icon;
        @InvocableVariable global String e4Date;
        @InvocableVariable global String e4Text;
        @InvocableVariable global Boolean e5Has = false;
        @InvocableVariable global String e5Title;
        @InvocableVariable global String e5Icon;
        @InvocableVariable global String e5Date;
        @InvocableVariable global String e5Text;
    }
}
