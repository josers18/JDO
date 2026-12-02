@IsTest
private class TriageInboxFeedTest {

    @TestSetup
    static void setup() {
        Id personType = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('PersonAccount').getRecordTypeId();
        List<Account> clients = new List<Account>();
        for (Integer i = 0; i < 8; i++) {
            clients.add(new Account(RecordTypeId = personType, FirstName = 'Client' + i, LastName = 'Test',
                PersonEmail = 'client' + i + '@example.org'));
        }
        insert clients;
    }

    static Datetime at(Integer day) {
        return Datetime.newInstanceGmt(2026, 12, day, 12, 0, 0);
    }

    @IsTest
    static void seedsTodaysRequestsOnce() {
        TriageInboxFeed.minBook = 1;
        Test.startTest();
        Integer created = TriageInboxFeed.run(at(1));
        Integer again = TriageInboxFeed.run(at(1));
        Test.stopTest();

        Assert.areEqual(6, created, 'three emails and three SMS/chat requests');
        Assert.areEqual(0, again, 'a rerun on the same day adds nothing');
        List<EmailMessage> emails = [SELECT Subject, TextBody, FromAddress, RelatedToId, Incoming, MessageDate FROM EmailMessage
                                     WHERE External_ID__c LIKE 'triage:%' ORDER BY MessageDate DESC];
        Assert.areEqual(3, emails.size());
        Assert.areEqual('Charge I don\'t recognize', emails[0].Subject, 'the dispute is the newest');
        Assert.isTrue(emails[0].Incoming);
        Assert.isTrue(emails[0].TextBody.contains('yesterday'), 'the dispute points at yesterday\'s card activity');
        Account sender = [SELECT FirstName, PersonEmail FROM Account WHERE Id = :emails[0].RelatedToId];
        Assert.areEqual(sender.PersonEmail, emails[0].FromAddress, 'sent from the email on file');
        Assert.isTrue(emails[0].TextBody.endsWith(sender.FirstName), 'signed by the client');
        List<Case> cases = [SELECT Origin, Status, Owner.Name FROM Case WHERE External_ID__c LIKE 'triage:%'];
        Assert.areEqual(3, cases.size());
        for (Case c : cases) {
            Assert.areEqual('New', c.Status);
            Assert.isTrue(c.Origin == 'SMS' || c.Origin == 'Chat');
        }
    }

    @IsTest
    static void sendsTheDisputeFromTheClientWithYesterdaysCharge() {
        TriageInboxFeed.minBook = 1;
        Account charged = [SELECT Id FROM Account WHERE FirstName = 'Client7'];
        TriageInboxFeed.mockDisputers = new Map<Id, Id>{ UserInfo.getUserId() => charged.Id };
        Test.startTest();
        TriageInboxFeed.run(at(1));
        Test.stopTest();
        EmailMessage dispute = [SELECT RelatedToId FROM EmailMessage WHERE Subject = 'Charge I don\'t recognize'];
        Assert.areEqual(charged.Id, dispute.RelatedToId, 'the dispute comes from the client with a real charge yesterday');
        Assert.areEqual(1, [SELECT COUNT() FROM EmailMessage WHERE RelatedToId = :charged.Id], 'that client sends only the dispute');
    }

    @IsTest
    static void clearsYesterdaysUnroutedButKeepsRouted() {
        TriageInboxFeed.minBook = 1;
        TriageInboxFeed.run(at(1));
        EmailMessage routedEmail = [SELECT Id, RelatedToId FROM EmailMessage WHERE External_ID__c LIKE 'triage:%' LIMIT 1];
        insert new Case(Subject = 'Routed', AccountId = routedEmail.RelatedToId, SourceId = routedEmail.Id, Status = 'New', Origin = 'Email');

        Test.startTest();
        TriageInboxFeed.run(at(2));
        Test.stopTest();

        Assert.areEqual(1, [SELECT COUNT() FROM EmailMessage WHERE External_ID__c LIKE 'triage:%:20261201:%'], 'only the routed email stays');
        Assert.areEqual(0, [SELECT COUNT() FROM Case WHERE External_ID__c LIKE 'triage:%:20261201:%'], 'unrouted requests are cleared');
        Assert.areEqual(3, [SELECT COUNT() FROM EmailMessage WHERE External_ID__c LIKE 'triage:%:20261202:%']);
        Assert.areEqual(3, [SELECT COUNT() FROM Case WHERE External_ID__c LIKE 'triage:%:20261202:%']);
    }

    @IsTest
    static void fillsEverySlotForASmallPersonBook() {
        TriageInboxFeed.minBook = 1;
        delete [SELECT Id FROM Account WHERE FirstName IN ('Client4', 'Client5', 'Client6', 'Client7')];
        insert new List<Account>{ new Account(Name = 'Displaytech'), new Account(Name = 'Goldfinch Bicycles') };
        Test.startTest();
        Integer created = TriageInboxFeed.run(at(1));
        Test.stopTest();
        Assert.areEqual(6, created, 'four person clients plus business accounts still fill all six requests');
        Assert.areEqual(3, [SELECT COUNT() FROM EmailMessage WHERE External_ID__c LIKE 'triage:%'], 'emails only from clients with an email on file');
        Assert.areEqual(3, [SELECT COUNT() FROM Case WHERE External_ID__c LIKE 'triage:%']);
    }

    @IsTest
    static void justAfterMidnightTheEmailsAreStillToday() {
        TriageInboxFeed.minBook = 1;
        Datetime run = Datetime.newInstance(Date.newInstance(2026, 12, 1), Time.newInstance(0, 5, 0, 0));
        Test.startTest();
        TriageInboxFeed.run(run);
        Test.stopTest();
        for (EmailMessage e : [SELECT MessageDate FROM EmailMessage WHERE External_ID__c LIKE 'triage:%']) {
            Assert.areEqual(run.date(), e.MessageDate.date(), 'the inbox only reads today\'s emails');
            Assert.isTrue(e.MessageDate <= run, 'never in the future');
        }
    }

    @IsTest
    static void schedulesDaily() {
        Test.startTest();
        String jobId = TriageInboxFeed.scheduleDaily('Triage inbox feed test');
        Test.stopTest();
        CronTrigger job = [SELECT CronExpression FROM CronTrigger WHERE Id = :jobId];
        Assert.areEqual(TriageInboxFeed.CRON, job.CronExpression);
    }
}
