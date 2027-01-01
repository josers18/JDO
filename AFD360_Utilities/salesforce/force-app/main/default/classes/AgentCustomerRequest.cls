// Invocable action behind Customer_Context_Agent's request actions: performs what the customer approved (travel notice,
// dispute, alerts change, service case, case update, advisor review) on the signed-in person account only, and reports what it did.
public with sharing class AgentCustomerRequest {

    private static final Integer MAX_DETAILS = 2000;
    private static final Integer MAX_SUBJECT = 80;

    @InvocableMethod(label='Customer Request' description='Performs a request the customer approved: TRAVEL_NOTICE, DISPUTE, ALERTS or SERVICE_CASE open a case, CASE_UPDATE comments on an open case, ADVISOR_REVIEW creates an advisor task')
    public static List<Result> perform(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request req : requests) {
            Result res;
            try {
                res = run(req);
                // Recorded as the customer's memory note after success, so it reads on its own: the request, then what was done.
                if (res.success == true) res.noteText = (req.details.trim().removeEnd('.') + '. ' + res.message).abbreviate(MAX_DETAILS);
            } catch (Exception e) {
                res = fail('That request could not be completed right now.');
            }
            results.add(res);
        }
        return results;
    }

    private static Result run(Request req) {
        String details = String.isBlank(req.details) ? '' : req.details.trim().abbreviate(MAX_DETAILS);
        if (String.isBlank(details)) return fail('The request needs a short description.');
        List<Account> accounts = String.isBlank(req.accountId) || !req.accountId.trim().startsWith('001') ? new List<Account>() : [
            SELECT Id, PersonContactId FROM Account WHERE Id = :req.accountId.trim() AND IsPersonAccount = true WITH USER_MODE LIMIT 1
        ];
        if (accounts.isEmpty()) return fail('The signed-in customer could not be found.');
        Account acct = accounts[0];

        switch on (req.requestType == null ? '' : req.requestType.trim().toUpperCase()) {
            when 'TRAVEL_NOTICE' {
                return openCase(acct, 'SDO_Service_Case', 'Travel notice', details, null);
            }
            when 'ALERTS' {
                return openCase(acct, 'SDO_Service_Case', 'Change alerts to text', details, null);
            }
            when 'DISPUTE' {
                return openCase(acct, 'FINS_Retail_Banking_Starter_Transaction_Dispute', 'Transaction dispute', details, 'Transaction Dispute');
            }
            when 'SERVICE_CASE' {
                return openCase(acct, 'SDO_Service_Case', serviceSubject(req.subject), details, 'General Inquiry');
            }
            when 'CASE_UPDATE' {
                return comment(acct, req.caseNumber, details);
            }
            when 'ADVISOR_REVIEW' {
                return advisorTask(acct, details);
            }
            when else {
                return fail('Unknown request type.');
            }
        }
    }

    private static Result openCase(Account acct, String recordType, String subject, String details, String reason) {
        Case c = new Case(
            AccountId = acct.Id,
            ContactId = acct.PersonContactId,
            RecordTypeId = recordTypeId('Case', recordType),
            Subject = subject,
            Description = details,
            Type = 'Account Support',
            Origin = 'Chat',
            Status = 'New',
            Priority = 'Medium'
        );
        if (reason != null) c.Reason = reason;
        insert as user c;
        String num = [SELECT CaseNumber FROM Case WHERE Id = :c.Id WITH USER_MODE].CaseNumber;
        return ok(num, link(c.Id), subject + ' opened as case ' + num + '.');
    }

    // The agent writes the subject; a blank one still gives the case a readable title.
    private static String serviceSubject(String subject) {
        String s = String.isBlank(subject) ? '' : subject.normalizeSpace();
        return String.isBlank(s) ? 'Service request' : s.left(MAX_SUBJECT);
    }

    // Only an open case on the same account can be updated, so a typed case number can't reach another customer.
    // The whole number must match (leading zeros aside): a stray digit such as the "0" in "openCases[0]" matches nothing.
    private static Result comment(Account acct, String caseNumber, String details) {
        String num = caseNumber == null ? '' : caseNumber.replaceFirst('(?i)^\\s*(case)?\\s*#?\\s*', '').trim().replaceFirst('^0+', '');
        Case match = null;
        if (num.isNumeric()) {
            for (Case c : [SELECT Id, CaseNumber FROM Case WHERE AccountId = :acct.Id AND IsClosed = false WITH USER_MODE LIMIT 200]) {
                if (c.CaseNumber.replaceFirst('^0+', '') == num) match = c;
            }
        }
        if (match == null) return fail('No open case ' + caseNumber + ' was found for this customer.');
        insert as user new CaseComment(ParentId = match.Id, CommentBody = details, IsPublished = false);
        return ok(match.CaseNumber, link(match.Id), 'Case ' + match.CaseNumber + ' updated.');
    }

    private static Result advisorTask(Account acct, String details) {
        Task t = new Task(
            RecordTypeId = recordTypeId('Task', 'AdvisorTask'),
            WhatId = acct.Id,
            Subject = 'Retirement plan review requested',
            Description = details,
            Status = 'Not Started',
            Priority = 'Normal',
            ActivityDate = businessDaysFrom(Date.today(), 2),
            OwnerId = UserInfo.getUserId()
        );
        insert as user t;
        return ok(null, link(t.Id), 'Advisor review requested; an advisor will follow up by ' + t.ActivityDate.format() + '.');
    }

    @TestVisible
    private static Date businessDaysFrom(Date start, Integer days) {
        Date d = start;
        Integer added = 0;
        while (added < days) {
            d = d.addDays(1);
            // 1900-01-07 was a Sunday: 0 = Sunday, 6 = Saturday, whatever the user's locale.
            Integer dow = Math.mod(Date.newInstance(1900, 1, 7).daysBetween(d), 7);
            if (dow != 0 && dow != 6) added++;
        }
        return d;
    }

    // A record type the running user can't use fails the insert, so fall back to their default (Advisor task isn't on every profile).
    private static Id recordTypeId(String obj, String developerName) {
        Schema.RecordTypeInfo info = Schema.getGlobalDescribe().get(obj).getDescribe().getRecordTypeInfosByDeveloperName().get(developerName);
        return info == null || !info.isAvailable() ? null : info.getRecordTypeId();
    }

    // Org-relative, so the agent can hand the presenter a link without building one from an Id.
    private static String link(Id recordId) {
        return '/lightning/r/' + recordId.getSObjectType().getDescribe().getName() + '/' + recordId + '/view';
    }

    private static Result ok(String recordNumber, String recordLink, String message) {
        Result r = new Result();
        r.success = true;
        r.recordNumber = recordNumber;
        r.recordLink = recordLink;
        r.message = message;
        return r;
    }

    private static Result fail(String message) {
        Result r = new Result();
        r.success = false;
        r.message = message;
        return r;
    }

    public class Request {
        @InvocableVariable(label='Account Id' description='The signed-in person account (001 Id)' required=true)
        public String accountId;
        @InvocableVariable(label='Request Type' description='TRAVEL_NOTICE, DISPUTE, ALERTS, SERVICE_CASE, CASE_UPDATE or ADVISOR_REVIEW' required=true)
        public String requestType;
        @InvocableVariable(label='Details' description='One self-contained sentence describing what the customer asked for' required=true)
        public String details;
        @InvocableVariable(label='Case Number' description='For CASE_UPDATE: the number of the customer\'s open case' required=false)
        public String caseNumber;
        @InvocableVariable(label='Subject' description='For SERVICE_CASE: a short subject, e.g. Overdraft fee reversal' required=false)
        public String subject;
    }

    public class Result {
        @InvocableVariable(label='Success' description='True when the request was carried out')
        public Boolean success;
        @InvocableVariable(label='Record Number' description='Case number of the case opened or updated')
        public String recordNumber;
        @InvocableVariable(label='Record Link' description='Link to the record opened or updated')
        public String recordLink;
        @InvocableVariable(label='Message' description='What was done, or why it could not be done')
        public String message;
        @InvocableVariable(label='Note Text' description='On success: the request and what was done, as one note to record')
        public String noteText;
    }
}