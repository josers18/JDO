@IsTest
private class AgentCustomerRequestTest {

    private static Account person(String last) {
        Id rt = [SELECT Id FROM RecordType WHERE SobjectType = 'Account' AND IsPersonType = true AND IsActive = true LIMIT 1].Id;
        Account a = new Account(RecordTypeId = rt, LastName = last);
        insert a;
        return a;
    }

    private static AgentCustomerRequest.Result call(String accountId, String type, String details, String caseNumber) {
        AgentCustomerRequest.Request req = new AgentCustomerRequest.Request();
        req.accountId = accountId;
        req.requestType = type;
        req.details = details;
        req.caseNumber = caseNumber;
        return AgentCustomerRequest.perform(new List<AgentCustomerRequest.Request>{ req })[0];
    }

    @IsTest
    static void travelNoticeOpensCase() {
        Account a = person('Traveler');
        AgentCustomerRequest.Result r = call(a.Id, 'TRAVEL_NOTICE', 'Travel notice for Portugal, January 10 to 24, 2027.', null);
        System.assert(r.success, r.message);
        Case c = [SELECT Id, Subject, AccountId, CaseNumber, Origin FROM Case WHERE AccountId = :a.Id];
        System.assertEquals('Travel notice', c.Subject);
        System.assertEquals('/lightning/r/Case/' + c.Id + '/view', r.recordLink);
        System.assertEquals(c.CaseNumber, r.recordNumber);
        System.assertEquals('Chat', c.Origin);
        System.assertEquals('Travel notice for Portugal, January 10 to 24, 2027. Travel notice opened as case ' + c.CaseNumber + '.', r.noteText);
    }

    @IsTest
    static void disputeAndAlertsOpenCases() {
        Account a = person('Disputer');
        AgentCustomerRequest.Result dispute = call(a.Id, 'dispute', 'Customer does not recognize a $412.50 charge on December 28.', null);
        AgentCustomerRequest.Result alerts = call(a.Id, 'ALERTS', 'Customer wants account alerts by text.', null);
        System.assert(dispute.success && alerts.success);
        System.assertEquals(2, [SELECT COUNT() FROM Case WHERE AccountId = :a.Id]);
        Case d = [SELECT Id, Reason FROM Case WHERE Subject = 'Transaction dispute'];
        System.assertEquals('Transaction Dispute', d.Reason);
        System.assertEquals('/lightning/r/Case/' + d.Id + '/view', dispute.recordLink);
        Id alertsId = [SELECT Id FROM Case WHERE Subject = 'Change alerts to text'].Id;
        System.assertEquals('/lightning/r/Case/' + alertsId + '/view', alerts.recordLink);
    }

    @IsTest
    static void caseUpdateCommentsOnOwnOpenCaseOnly() {
        Account a = person('Owner');
        Account other = person('Other');
        Case mine = new Case(AccountId = a.Id, Subject = 'Direct deposit missing', Status = 'New');
        Case theirs = new Case(AccountId = other.Id, Subject = 'Not yours', Status = 'New');
        insert new List<Case>{ mine, theirs };
        String mineNum = [SELECT CaseNumber FROM Case WHERE Id = :mine.Id].CaseNumber;
        String theirNum = [SELECT CaseNumber FROM Case WHERE Id = :theirs.Id].CaseNumber;

        AgentCustomerRequest.Result r = call(a.Id, 'CASE_UPDATE', 'Customer expects pay on the 15th.', mineNum);
        System.assert(r.success, r.message);
        System.assertEquals(1, [SELECT COUNT() FROM CaseComment WHERE ParentId = :mine.Id]);
        System.assertEquals('/lightning/r/Case/' + mine.Id + '/view', r.recordLink);

        AgentCustomerRequest.Result blocked = call(a.Id, 'CASE_UPDATE', 'Should not land.', theirNum);
        System.assert(!blocked.success);
        System.assertEquals(null, blocked.recordLink);
        System.assertEquals(0, [SELECT COUNT() FROM CaseComment WHERE ParentId = :theirs.Id]);
    }

    // The model once passed the pack header "openCases[0]"; its digits must not match a case that merely ends in them.
    @IsTest
    static void caseUpdateNeedsTheWholeCaseNumber() {
        Account a = person('Owner');
        Case mine = new Case(AccountId = a.Id, Subject = 'Direct deposit missing', Status = 'New');
        insert mine;
        String mineNum = [SELECT CaseNumber FROM Case WHERE Id = :mine.Id].CaseNumber;

        AgentCustomerRequest.Result partial = call(a.Id, 'CASE_UPDATE', 'Should not land.', 'openCases[' + mineNum.right(1) + ']');
        System.assert(!partial.success, 'a trailing digit matched case ' + mineNum);
        System.assertEquals(0, [SELECT COUNT() FROM CaseComment WHERE ParentId = :mine.Id]);

        AgentCustomerRequest.Result noZeros = call(a.Id, 'CASE_UPDATE', 'Customer expects pay on the 15th.', String.valueOf(Integer.valueOf(mineNum)));
        System.assert(noZeros.success, noZeros.message);
        System.assertEquals(1, [SELECT COUNT() FROM CaseComment WHERE ParentId = :mine.Id]);
    }

    private static AgentCustomerRequest.Result serviceCase(String accountId, String subject, String details) {
        AgentCustomerRequest.Request req = new AgentCustomerRequest.Request();
        req.accountId = accountId;
        req.requestType = 'SERVICE_CASE';
        req.subject = subject;
        req.details = details;
        return AgentCustomerRequest.perform(new List<AgentCustomerRequest.Request>{ req })[0];
    }

    @IsTest
    static void serviceCaseOpensGeneralInquiry() {
        Account a = person('Fee');
        AgentCustomerRequest.Result r = serviceCase(a.Id, '  Overdraft fee reversal  ', 'Customer asks us to reverse the $35 overdraft fee charged last week.');
        System.assert(r.success, r.message);
        Case c = [SELECT Id, Subject, Reason, CaseNumber, Origin, RecordType.DeveloperName FROM Case WHERE AccountId = :a.Id];
        System.assertEquals('Overdraft fee reversal', c.Subject);
        System.assertEquals('General Inquiry', c.Reason);
        System.assertEquals('SDO_Service_Case', c.RecordType.DeveloperName);
        System.assertEquals('Chat', c.Origin);
        System.assertEquals(c.CaseNumber, r.recordNumber);
        System.assertEquals('/lightning/r/Case/' + c.Id + '/view', r.recordLink);
    }

    @IsTest
    static void serviceCaseSubjectFallsBackAndIsCapped() {
        Account a = person('Subjects');
        System.assert(serviceCase(a.Id, '   ', 'Customer asks about a fee.').success);
        System.assert(serviceCase(a.Id, 'x'.repeat(120), 'Customer asks about a statement.').success);
        String capped = 'x'.repeat(80);
        System.assertEquals(1, [SELECT COUNT() FROM Case WHERE AccountId = :a.Id AND Subject = 'Service request']);
        System.assertEquals(1, [SELECT COUNT() FROM Case WHERE AccountId = :a.Id AND Subject = :capped]);
    }

    @IsTest
    static void advisorReviewCreatesTask() {
        Account a = person('Retiree');
        AgentCustomerRequest.Result r = call(a.Id, 'ADVISOR_REVIEW', 'Customer wants a retirement plan review.', null);
        System.assert(r.success, r.message);
        Task t = [SELECT Id, Subject, ActivityDate FROM Task WHERE WhatId = :a.Id];
        System.assertEquals('/lightning/r/Task/' + t.Id + '/view', r.recordLink);
        System.assertEquals(null, r.recordNumber);
        System.assertEquals('Retirement plan review requested', t.Subject);
        System.assert(t.ActivityDate > Date.today());
    }

    @IsTest
    static void rejectsBadInput() {
        Account a = person('Careful');
        System.assert(!call('003000000000000AAA', 'TRAVEL_NOTICE', 'x', null).success);
        System.assert(!call(a.Id, 'TRAVEL_NOTICE', '  ', null).success);
        AgentCustomerRequest.Result locked = call(a.Id, 'LOCK_CARD', 'Lock my card.', null);
        System.assert(!locked.success);
        System.assertEquals(null, locked.noteText);
        System.assertEquals(null, locked.recordLink);
        System.assertEquals(0, [SELECT COUNT() FROM Case WHERE AccountId = :a.Id]);
    }

    @IsTest
    static void skipsWeekends() {
        // 2027-01-01 is a Friday: two business days later is Tuesday the 5th.
        System.assertEquals(Date.newInstance(2027, 1, 5), AgentCustomerRequest.businessDaysFrom(Date.newInstance(2027, 1, 1), 2));
    }
}
