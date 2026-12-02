/**
 * Each morning, fills every banker's Triage inbox (ReactRetail Service workbench) with today's client requests:
 * incoming emails on the client's Account and SMS/chat Cases waiting in the General queue.
 * Bankers are the owners of 100+ accounts (the "View as" list). Senders are the banker's own clients with their
 * email on file; a card dispute says "yesterday" so the
 * triage matches it against the client's real Data 360 card activity.
 * Every record carries External_ID__c = triage:<ownerId>:<yyyymmdd>:<n>, so a rerun on the same day adds nothing.
 * Earlier days' requests that nobody routed are deleted; routed emails and their Cases stay as history.
 */
public with sharing class TriageInboxFeed implements Schedulable {

    public static final String JOB_NAME = 'Triage inbox feed';
    public static final String CRON = '0 5 0 * * ?'; // 12:05 AM, so the inbox is never empty for a day
    public static final String PREFIX = 'triage:';
    private static final String GENERAL_QUEUE = 'SDO_Service_General';
    private static final Integer MAX_BANKERS = 8; // 8 x 3 emails stays inside the inbox's first-25 email read
    @TestVisible private static Integer minBook = 100;

    // Subject, body ({0} = client first name, {1} = banker first name), minutes before the run.
    private static final List<List<Object>> EMAIL_TEMPLATES = new List<List<Object>>{
        new List<Object>{ 'Charge I don\'t recognize', 'Hi {1},\nI just checked my account and I don\'t recognize a charge from yesterday on my debit card. Is my card safe? What should I do next?\nThanks,\n{0}', 6 },
        new List<Object>{ 'Overdraft fee question', 'Hi {1},\nI was charged an overdraft fee this week but I thought I had overdraft protection. Can you take a look?\nThanks,\n{0}', 38 },
        new List<Object>{ 'Updating my phone number', 'Hi {1},\nI changed my phone number. Can you update it on my accounts so I keep getting alerts?\nBest,\n{0}', 75 }
    };
    // Subject, description, origin.
    private static final List<List<String>> REQUEST_TEMPLATES = new List<List<String>>{
        new List<String>{ 'My debit card is missing', 'I can\'t find my debit card since the weekend. Can you lock it and send a new one?', 'SMS' },
        new List<String>{ 'When will my deposit clear?', 'My paycheck deposit shows a hold. When will the funds be available?', 'Chat' },
        new List<String>{ 'Order new checks', 'I\'m almost out of checks. Can you order a new box for my checking account?', 'SMS' }
    };

    public static String scheduleDaily() {
        return scheduleDaily(JOB_NAME);
    }

    public static String scheduleDaily(String jobName) {
        return System.schedule(jobName, CRON, new TriageInboxFeed());
    }

    public void execute(SchedulableContext ctx) {
        run(Datetime.now());
    }

    /** Clears earlier days' unrouted requests, then seeds today's for every banker. Returns the number of records created. */
    public static Integer run(Datetime at) {
        String day = at.format('yyyyMMdd');
        Datetime dayStart = Datetime.newInstance(at.date(), Time.newInstance(0, 0, 0, 0));
        List<QueueSobject> queues = [SELECT QueueId FROM QueueSobject WHERE SobjectType = 'Case' AND Queue.DeveloperName = :GENERAL_QUEUE LIMIT 1];
        if (queues.isEmpty()) return 0;
        Id general = queues[0].QueueId;
        clearBefore(day, general);

        Map<Id, String> bankers = new Map<Id, String>();
        for (AggregateResult row : [SELECT OwnerId o FROM Account
                                    GROUP BY OwnerId HAVING COUNT(Id) >= :minBook ORDER BY COUNT(Id) DESC LIMIT :MAX_BANKERS]) {
            bankers.put((Id) row.get('o'), '');
        }
        for (User u : [SELECT Id, FirstName FROM User WHERE Id IN :bankers.keySet() AND IsActive = true]) {
            bankers.put(u.Id, String.isBlank(u.FirstName) ? 'there' : u.FirstName);
        }

        Set<String> seeded = new Set<String>();
        String todayLike = PREFIX + '%:' + day + ':%';
        for (EmailMessage e : [SELECT External_ID__c FROM EmailMessage WHERE External_ID__c LIKE :todayLike]) seeded.add(e.External_ID__c);
        for (Case c : [SELECT External_ID__c FROM Case WHERE External_ID__c LIKE :todayLike]) seeded.add(c.External_ID__c);

        Integer slots = EMAIL_TEMPLATES.size() + REQUEST_TEMPLATES.size();
        Integer offset = Math.mod(at.dateGmt().dayOfYear() * slots, 2000);
        List<EmailMessage> emails = new List<EmailMessage>();
        List<Case> cases = new List<Case>();
        for (Id owner : bankers.keySet()) {
            String banker = bankers.get(owner);
            if (String.isEmpty(banker)) continue;
            Id disputer = disputeClient(owner, at);
            List<Account> clients = [SELECT Id, Name, FirstName, PersonEmail FROM Account
                                     WHERE OwnerId = :owner AND IsPersonAccount = true AND PersonEmail != null AND Id != :disputer
                                     ORDER BY Id LIMIT :slots OFFSET :offset];
            if (clients.size() < slots) {
                clients = [SELECT Id, Name, FirstName, PersonEmail FROM Account
                           WHERE OwnerId = :owner AND IsPersonAccount = true AND PersonEmail != null AND Id != :disputer
                           ORDER BY Id LIMIT :slots];
            }
            // The dispute ("a charge from yesterday") goes to a client with a real debit yesterday in Data 360.
            List<Account> withCharge = disputer == null ? new List<Account>()
                : [SELECT Id, Name, FirstName, PersonEmail FROM Account WHERE Id = :disputer AND PersonEmail != null];
            if (!withCharge.isEmpty()) {
                clients.add(0, withCharge[0]);
                if (clients.size() > slots) clients.remove(slots);
            }
            // Short on person clients: the SMS/chat requests (the last slots) come from the banker's other accounts.
            if (clients.size() < slots) {
                clients.addAll([SELECT Id, Name, FirstName, PersonEmail FROM Account
                                WHERE OwnerId = :owner AND Id NOT IN :clients ORDER BY Id LIMIT :(slots - clients.size())]);
            }
            for (Integer i = 0; i < clients.size(); i++) {
                Account client = clients[i];
                String key = PREFIX + owner + ':' + day + ':' + i;
                if (seeded.contains(key)) continue;
                if (i < EMAIL_TEMPLATES.size()) {
                    if (client.PersonEmail == null) continue;
                    List<Object> t = EMAIL_TEMPLATES[i];
                    // Just after midnight the usual lead time would land on yesterday, out of the inbox's "today".
                    Datetime sent = at.addMinutes(-(Integer) t[2]);
                    if (sent < dayStart) sent = dayStart.addMinutes(EMAIL_TEMPLATES.size() - i);
                    String first = String.isBlank(client.FirstName) ? client.Name : client.FirstName;
                    emails.add(new EmailMessage(Incoming = true, Status = '0', RelatedToId = client.Id, External_ID__c = key,
                        FromName = client.Name, FromAddress = client.PersonEmail, ToAddress = 'service@cumulusbank.example',
                        Subject = (String) t[0], TextBody = String.format((String) t[1], new List<String>{ first, banker }),
                        MessageDate = sent));
                } else {
                    List<String> t = REQUEST_TEMPLATES[i - EMAIL_TEMPLATES.size()];
                    cases.add(new Case(AccountId = client.Id, OwnerId = general, Status = 'New', Origin = t[2],
                        Subject = t[0], Description = t[1], External_ID__c = key));
                }
            }
        }
        insert emails;
        insert cases;
        return emails.size() + cases.size();
    }

    @TestVisible private static Map<Id, Id> mockDisputers;

    /** A person client in the banker's book with the largest card-sized ($20–$2,500) debit yesterday (UTC), per Data 360; null when none. */
    private static Id disputeClient(Id owner, Datetime at) {
        if (Test.isRunningTest()) return mockDisputers == null ? null : mockDisputers.get(owner);
        Datetime dayStart = Datetime.newInstanceGmt(at.dateGmt(), Time.newInstance(0, 0, 0, 0));
        String fromTs = dayStart.addDays(-1).formatGmt('yyyy-MM-dd HH:mm:ss');
        String toTs = dayStart.formatGmt('yyyy-MM-dd HH:mm:ss');
        ConnectApi.CdpQueryInput input = new ConnectApi.CdpQueryInput();
        input.sql = 'SELECT sfaccountid__c AS a FROM Financial_Transactions_BT_Snow__dll'
            + ' WHERE transaction_type__c = \'Debit\' AND CAST(amount__c AS DECIMAL(18,2)) BETWEEN 20 AND 2500'
            + ' AND transaction_category__c NOT IN (\'Transfer\', \'Financial\', \'Business Services\', \'Bills & Utilities\', \'Fees & Charges\')'
            + ' AND transactiondate__c >= TIMESTAMP \'' + fromTs + '\' AND transactiondate__c < TIMESTAMP \'' + toTs + '\''
            + ' AND sfaccountid__c IN (SELECT ssot__Id__c FROM ssot__Account__dlm WHERE ssot__OwnerId__c = \'' + owner + '\')'
            + ' ORDER BY CAST(amount__c AS DECIMAL(18,2)) DESC LIMIT 20';
        try {
            ConnectApi.CdpQueryOutputV2 out = ConnectApi.CdpQuery.queryAnsiSqlV2(input);
            List<Id> ids = new List<Id>();
            for (ConnectApi.CdpQueryV2Row row : out.data) {
                Object cell = row.rowData.isEmpty() ? null : row.rowData[0];
                if (cell instanceof String && ((String) cell).startsWith('001')) ids.add(Id.valueOf((String) cell));
            }
            Set<Id> eligible = new Map<Id, Account>([SELECT Id FROM Account WHERE Id IN :ids AND OwnerId = :owner
                                                    AND IsPersonAccount = true AND PersonEmail != null]).keySet();
            for (Id candidate : ids) {
                if (eligible.contains(candidate)) return candidate; // largest charge first
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'TriageInboxFeed: no Data 360 dispute client for ' + owner + ': ' + e.getMessage());
        }
        return null;
    }

    /** Deletes seeded requests from before the given day that were never routed. */
    private static void clearBefore(String day, Id general) {
        String seededLike = PREFIX + '%';
        List<EmailMessage> oldEmails = new List<EmailMessage>();
        Map<Id, EmailMessage> candidates = new Map<Id, EmailMessage>();
        for (EmailMessage e : [SELECT Id, External_ID__c FROM EmailMessage WHERE External_ID__c LIKE :seededLike LIMIT 5000]) {
            if (dayOf(e.External_ID__c) < day) candidates.put(e.Id, e);
        }
        if (!candidates.isEmpty()) {
            Set<Id> routed = new Set<Id>();
            for (Case c : [SELECT SourceId FROM Case WHERE SourceId IN :candidates.keySet()]) routed.add(c.SourceId);
            for (EmailMessage e : candidates.values()) if (!routed.contains(e.Id)) oldEmails.add(e);
        }
        List<Case> oldCases = new List<Case>();
        for (Case c : [SELECT Id, External_ID__c FROM Case WHERE External_ID__c LIKE :seededLike AND Status = 'New' AND OwnerId = :general LIMIT 5000]) {
            if (dayOf(c.External_ID__c) < day) oldCases.add(c);
        }
        delete oldEmails;
        delete oldCases;
    }

    private static String dayOf(String key) {
        List<String> parts = key.split(':');
        return parts.size() >= 3 ? parts[2] : '';
    }
}
