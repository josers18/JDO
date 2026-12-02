/**
 * CRM write bridge for React UI bundles.
 *
 * WHY REST: @AuraEnabled Apex has no invocation path from a Multi-Framework UI
 * bundle (React), and the app-domain session cannot call the generic write REST
 * APIs directly (same constraint documented in DcBridgeRest.cls and
 * _shared/src/data/promptClient.ts). So CRM writes are funneled through this
 * custom @RestResource, reachable via /services/apexrest/* using the SDK
 * fetch() path.
 *
 *   POST /services/apexrest/crm/
 *     body: { "action":"task|event|case|email|route|caseComment", "subject":"...", ... }
 *     200:  { "success": true,  "id": "<recordId or null>" }
 *     400:  { "success": false, "error": "message" }
 *     500:  { "success": false, "error": "message" }
 */
@RestResource(urlMapping='/crm/*')
global with sharing class CrmWriteRest {
    private static final Integer DEFAULT_EVENT_DURATION = 30;

    global class WriteRequest {
        public String action;           // 'task' | 'event' | 'case' | 'email'  (required)
        public String requestId;         // Stable UUID for an explicitly reviewed V2 action.
        public String subject;          // required for all
        public String description;
        public String whoId;            // Contact/Lead Id (Task/Event)
        public String whatId;           // related record Id (Task/Event) — Related To
        public String ownerId;          // Owner Id (Task/Event) — Assigned To
        public String accountId;        // for Case
        public String dueDate;          // 'YYYY-MM-DD' for Task.ActivityDate
        public String activityDateTime; // ISO for Event.ActivityDateTime
        public Integer durationMinutes; // Event, default 30
        public String priority;         // Task/Case
        public String status;           // Task/Case
        public String toAddress;        // email
        public String htmlBody;         // email
        public String sobjectType;      // 'Task' | 'Event' | 'FinancialGoal' | 'PersonLifeEvent'  (required for update/delete)
        public String recordId;         // Id of the record to update/delete
        public String type;             // Task/Event/FinancialGoal Type picklist
        public String location;         // Event location
        public String showAs;           // Event ShowAs (Busy|OutOfOffice|Free)
        // FinancialGoal (customer goal) edit/create fields —
        public String name;             // FinancialGoal.Name / PersonLifeEvent.Name
        public String financialPlanId;  // FinancialGoal.FinancialPlanId (customer link, create)
        public String targetDate;       // FinancialGoal.TargetDate 'YYYY-MM-DD'
        public Decimal targetAmount;    // FinancialGoal.TargetAmount
        public Decimal actualAmount;    // FinancialGoal.ActualAmount
        // PersonLifeEvent (life event) create/edit fields —
        public String primaryPersonId;  // PersonLifeEvent.PrimaryPersonId (Contact — the person link, create)
        public String eventType;        // PersonLifeEvent.EventType picklist (Birth|Graduation|Job|…)
        public String eventDate;        // PersonLifeEvent.EventDate 'YYYY-MM-DD' (datetime field, midnight)
        // Lead (lead / referral) create/edit fields —
        public String lastName;         // Lead.LastName (required for create)
        public String firstName;        // Lead.FirstName
        public String company;          // Lead.Company (required for create)
        public String leadSource;       // Lead.LeadSource picklist
        public String email;            // Lead.Email
        public Decimal annualRevenue;   // Lead.AnnualRevenue (est. value)
        // Opportunity (cross-sell grid) create fields — accountId, name, leadSource, description reused
        public Decimal amount;          // Opportunity.Amount (modeled est. value)
        public String closeDate;        // Opportunity.CloseDate 'YYYY-MM-DD' (default today + 60)
        public String stageName;        // Opportunity.StageName (default 'Prospecting')
        // Route (triage & route) fields — accountId, subject, description, priority, ownerId, dueDate reused
        public String queue;            // Case queue DeveloperName (allowlisted) -> Case.OwnerId
        public String parentId;         // Case.ParentId (existing Case on the same Account to link)
        public String sourceId;         // Case.SourceId (the incoming EmailMessage being routed)
        public String recordType;       // Case RecordType DeveloperName (allowlisted)
        public String reason;           // Case.Reason (allowlisted)
        public String followUpSubject;  // Subject of the follow-up Task owned by ownerId
        public String caseType;         // Case.Type (allowlisted)
        public List<RouteStep> steps;   // Banker tasks for the route, one Task each (replaces followUpSubject)
    }

    /** One banker task in a route plan. */
    global class RouteStep {
        public String subject;
        public String dueDate;          // 'YYYY-MM-DD'
        public String priority;         // Task priority: High or Normal
    }

    /**
     * Identity of the running user — the session the bundle already runs under.
     *
     *   GET /services/apexrest/crm/whoami
     *     200: { "success": true, "userId": "005...", "name": "Jane Banker",
     *            "firstName": "Jane", "lastName": "Banker",
     *            "orgName": "Cumulus Financial Services" }
     *
     * Used by the banker home to greet the logged-in user by name instead of a
     * hardcoded placeholder. UserInfo reflects the caller (REST Apex runs as the
     * authenticated user), so no query or FLS is involved.
     */
    @HttpGet
    global static void whoami() {
        RestResponse res = RestContext.response;
        if (res == null) {
            res = new RestResponse();
            RestContext.response = res;
        }
        res.addHeader('Content-Type', 'application/json');
        res.statusCode = 200;
        res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{
            'success' => true,
            'userId' => UserInfo.getUserId(),
            'name' => UserInfo.getName(),
            'firstName' => UserInfo.getFirstName(),
            'lastName' => UserInfo.getLastName(),
            'orgName' => UserInfo.getOrganizationName()
        }));
    }

    @HttpPost
    global static void write() {
        RestResponse res = RestContext.response;
        if (res == null) {
            res = new RestResponse();
            RestContext.response = res;
        }
        res.addHeader('Content-Type', 'application/json');
        Savepoint start;
        try {
            String body = RestContext.request != null && RestContext.request.requestBody != null
                ? RestContext.request.requestBody.toString()
                : '';
            WriteRequest reqBody = String.isBlank(body)
                ? new WriteRequest()
                : (WriteRequest) JSON.deserialize(body, WriteRequest.class);

            String action = reqBody.action == null ? '' : reqBody.action.trim().toLowerCase();
            if (String.isBlank(action)) {
                writeError(res, 400, 'Enter an action (task, event, case, or email).');
                return;
            }

            AtlasActionReceipt__c receipt;
            if (String.isNotBlank(reqBody.requestId)) {
                if (!Pattern.matches('[a-zA-Z0-9-]{36}', reqBody.requestId)) {
                    writeError(res, 400, 'Invalid action request ID.'); return;
                }
                String key = UserInfo.getUserId() + ':' + action + ':' + reqBody.requestId;
                start = Database.setSavepoint();
                receipt = new AtlasActionReceipt__c(RequestKey__c = key);
                Database.SaveResult reserved = Database.insert(receipt, false, AccessLevel.SYSTEM_MODE);
                if (!reserved.isSuccess()) {
                    if (reserved.getErrors()[0].getStatusCode() != StatusCode.DUPLICATE_VALUE) {
                        writeError(res, 500, 'Unable to register the request. Retry or contact your administrator.'); return;
                    }
                    List<AtlasActionReceipt__c> prior = [SELECT ResultId__c FROM AtlasActionReceipt__c WHERE RequestKey__c = :key WITH SYSTEM_MODE LIMIT 1];
                    if (!prior.isEmpty()) writeSuccess(res, (Id)prior[0].ResultId__c);
                    else writeError(res, 409, 'The request is being processed. Retry to check the result.');
                    return;
                }
            }
            if (action == 'task') {
                handleTask(res, reqBody);
            } else if (action == 'event') {
                handleEvent(res, reqBody);
            } else if (action == 'case') {
                handleCase(res, reqBody);
            } else if (action == 'email') {
                handleEmail(res, reqBody);
            } else if (action == 'goal') {
                handleGoal(res, reqBody);
            } else if (action == 'lifeevent') {
                handleLifeEvent(res, reqBody);
            } else if (action == 'lead') {
                handleLead(res, reqBody);
            } else if (action == 'opportunity') {
                handleOpportunity(res, reqBody);
            } else if (action == 'meetingnote') {
                handleMeetingNote(res, reqBody);
            } else if (action == 'note') {
                handleNote(res, reqBody);
            } else if (action == 'kyc') {
                handleKyc(res, reqBody);
            } else if (action == 'update') {
                handleUpdate(res, reqBody);
            } else if (action == 'delete') {
                handleDelete(res, reqBody);
            } else if (action == 'route') {
                handleRoute(res, reqBody);
            } else if (action == 'casecomment') {
                handleCaseComment(res, reqBody);
            } else {
                writeError(res, 400, 'Unknown action "' + reqBody.action + '". Use task, event, case, email, goal, lifeEvent, lead, opportunity, meetingNote, note, kyc, update, delete, route, or caseComment.');
            }
            if (receipt != null) {
                if (res.statusCode == 200) {
                    receipt.ResultId__c = (String)((Map<String,Object>)JSON.deserializeUntyped(res.responseBody.toString())).get('id');
                    update as system receipt;
                } else Database.rollback(start);
            }
        } catch (Exception e) {
            if (start != null) Database.rollback(start);
            System.debug(LoggingLevel.ERROR, 'CrmWriteRest error: ' + e.getTypeName() + ': ' + e.getMessage() + '\n' + e.getStackTraceString());
            writeError(res, 500, 'CRM write failed.');
        }
    }

    private static void handleTask(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A subject is required for a task.');
            return;
        }
        Task t = new Task();
        t.Subject = req.subject;
        t.Description = req.description;
        t.Priority = String.isBlank(req.priority) ? 'Normal' : req.priority;
        t.Status = String.isBlank(req.status) ? 'Not Started' : req.status;
        if (!String.isBlank(req.type)) {
            t.Type = req.type;
        }
        if (!String.isBlank(req.dueDate)) {
            t.ActivityDate = Date.valueOf(req.dueDate);
        }
        if (!String.isBlank(req.whoId)) {
            t.WhoId = req.whoId;
        }
        if (!String.isBlank(req.whatId)) {
            t.WhatId = req.whatId;
        }
        if (String.isNotBlank(req.ownerId)) t.OwnerId = req.ownerId;
        insert t;
        writeSuccess(res, t.Id);
    }

    private static void handleEvent(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A subject is required for an event.');
            return;
        }
        Event ev = new Event();
        ev.Subject = req.subject;
        ev.Description = req.description;
        ev.ActivityDateTime = String.isBlank(req.activityDateTime)
            ? Datetime.now().addHours(1)
            : (Datetime) JSON.deserialize('"' + req.activityDateTime + '"', Datetime.class);
        ev.DurationInMinutes = (req.durationMinutes == null || req.durationMinutes < 1)
            ? DEFAULT_EVENT_DURATION
            : req.durationMinutes;
        if (!String.isBlank(req.whoId)) {
            ev.WhoId = req.whoId;
        }
        if (!String.isBlank(req.whatId)) {
            ev.WhatId = req.whatId;
        }
        if (String.isNotBlank(req.ownerId)) ev.OwnerId = req.ownerId;
        if (String.isNotBlank(req.location)) ev.Location = req.location;
        insert ev;
        writeSuccess(res, ev.Id);
    }

    private static void handleCase(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A subject is required for a case.');
            return;
        }
        Case c = new Case();
        c.Subject = req.subject;
        c.Description = req.description;
        c.Priority = String.isBlank(req.priority) ? 'Medium' : req.priority;
        c.Status = String.isBlank(req.status) ? 'New' : req.status;
        c.Origin = 'React Command Center';
        if (!String.isBlank(req.accountId)) {
            c.AccountId = req.accountId;
        }
        insert c;
        writeSuccess(res, c.Id);
    }

    private static void handleEmail(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A subject is required for an email.');
            return;
        }
        if (String.isBlank(req.toAddress)) {
            writeError(res, 400, 'A recipient address is required for an email.');
            return;
        }
        Messaging.SingleEmailMessage msg = new Messaging.SingleEmailMessage();
        if (String.isNotBlank(req.whoId)) {
            List<Lead> leads = [SELECT Id, Email, OwnerId, HasOptedOutOfEmail, IsConverted FROM Lead WHERE Id = :req.whoId WITH USER_MODE LIMIT 1];
            if (leads.isEmpty() || leads[0].OwnerId != req.ownerId || leads[0].IsConverted || leads[0].HasOptedOutOfEmail ||
                String.isBlank(leads[0].Email) || !leads[0].Email.equalsIgnoreCase(req.toAddress.trim())) {
                writeError(res, 409, 'Check the current lead owner, email address and email consent before sending.'); return;
            }
            msg.setTargetObjectId(leads[0].Id);
            msg.setOptOutPolicy('REJECT');
        } else msg.setToAddresses(new List<String>{ req.toAddress });
        msg.setSubject(req.subject);
        if (String.isBlank(req.htmlBody)) msg.setPlainTextBody(req.description);
        else msg.setHtmlBody(req.htmlBody);
        if (!Test.isRunningTest()) {
            Messaging.SendEmailResult sent = Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ msg }, false)[0];
            if (!sent.isSuccess()) { writeError(res, 400, sent.getErrors()[0].getMessage()); return; }
        }
        writeSuccess(res, null);
    }

    /**
     * Create a customer FinancialGoal from the home "New goal" flow. Requires
     * Name, Type, Status (verified via describe as the create-required trio) and
     * a FinancialPlanId — the goal's only customer link (FinancialGoal has no
     * Account field), so the new goal attributes to a household and shows up on
     * the plan-linked Customer Goals card after refetch. Optional fields
     * (priority, description, targetDate, amounts) are set only when provided.
     */
    private static void handleGoal(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.name)) {
            writeError(res, 400, 'A goal name is required.');
            return;
        }
        if (String.isBlank(req.type)) {
            writeError(res, 400, 'A goal type is required.');
            return;
        }
        if (String.isBlank(req.financialPlanId)) {
            writeError(res, 400, 'Select a customer (financial plan) for the goal.');
            return;
        }
        Id planId;
        try {
            planId = (Id) req.financialPlanId;
        } catch (Exception e) {
            writeError(res, 400, 'financialPlanId is not a valid Id.');
            return;
        }
        if (planId.getSObjectType() != FinancialPlan.SObjectType) {
            writeError(res, 400, 'financialPlanId is not a FinancialPlan Id.');
            return;
        }
        FinancialGoal g = new FinancialGoal();
        g.Name = req.name;
        g.Type = req.type;
        g.Status = String.isBlank(req.status) ? 'NOT_STARTED' : req.status;
        g.FinancialPlanId = planId;
        if (!String.isBlank(req.priority))    { g.Priority = req.priority; }
        if (!String.isBlank(req.description)) { g.Description = req.description; }
        if (!String.isBlank(req.targetDate))  { g.TargetDate = Date.valueOf(req.targetDate); }
        if (req.targetAmount != null)         { g.TargetAmount = req.targetAmount; }
        if (req.actualAmount != null)         { g.ActualAmount = req.actualAmount; }
        insert g;
        writeSuccess(res, g.Id);
    }

    /**
     * Create a PersonLifeEvent from the home "Life events" flow. Requires Name,
     * EventType, EventDate, and PrimaryPersonId (verified via describe as the
     * create-required set). PrimaryPersonId is a Contact reference — for person
     * accounts the contact name equals the account name, so picking a Contact IS
     * picking the customer. EventDate is a Datetime field but the modal supplies
     * a date-only string, so it's anchored to midnight. RelatedPersonId (also a
     * Contact) is optional.
     */
    private static void handleLifeEvent(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.name)) {
            writeError(res, 400, 'A life event name is required.');
            return;
        }
        if (String.isBlank(req.eventType)) {
            writeError(res, 400, 'A life event type is required.');
            return;
        }
        if (String.isBlank(req.eventDate)) {
            writeError(res, 400, 'A life event date is required.');
            return;
        }
        if (String.isBlank(req.primaryPersonId)) {
            writeError(res, 400, 'Select a customer (person) for the life event.');
            return;
        }
        Id personId;
        try {
            personId = (Id) req.primaryPersonId;
        } catch (Exception e) {
            writeError(res, 400, 'primaryPersonId is not a valid Id.');
            return;
        }
        if (personId.getSObjectType() != Contact.SObjectType) {
            writeError(res, 400, 'primaryPersonId is not a Contact Id.');
            return;
        }
        PersonLifeEvent ple = new PersonLifeEvent();
        ple.Name = req.name;
        ple.EventType = req.eventType;
        ple.PrimaryPersonId = personId;
        ple.EventDate = toEventDatetime(req.eventDate);
        insert ple;
        writeSuccess(res, ple.Id);
    }

    /**
     * Coerce a modal 'YYYY-MM-DD' string into the Datetime that
     * PersonLifeEvent.EventDate expects, anchored to local midnight. Direct
     * assignment of a Date to a Datetime field won't compile, so we build it.
     */
    private static Datetime toEventDatetime(String ymd) {
        Date d = Date.valueOf(ymd);
        return Datetime.newInstance(d, Time.newInstance(0, 0, 0, 0));
    }

    /**
     * Create a Lead from the home "Leads & referrals" flow. LastName and Company
     * are the two create-required fields on Lead (both non-nillable); Status
     * defaults to 'New' when omitted. Optional fields (firstName, leadSource,
     * email, annualRevenue) are set only when provided. Unlike PersonLifeEvent,
     * every Lead field here is both createable and updateable.
     */
    private static void handleLead(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.lastName)) {
            writeError(res, 400, 'A last name is required for a lead.');
            return;
        }
        if (String.isBlank(req.company)) {
            writeError(res, 400, 'A company is required for a lead.');
            return;
        }
        Lead ld = new Lead();
        ld.LastName = req.lastName;
        ld.Company = req.company;
        ld.Status = String.isBlank(req.status) ? 'New' : req.status;
        if (!String.isBlank(req.firstName))  { ld.FirstName = req.firstName; }
        if (!String.isBlank(req.leadSource)) { ld.LeadSource = req.leadSource; }
        if (!String.isBlank(req.email))      { ld.Email = req.email; }
        if (req.annualRevenue != null)       { ld.AnnualRevenue = req.annualRevenue; }
        if (String.isNotBlank(req.ownerId)) ld.OwnerId = req.ownerId;
        insert ld;
        writeSuccess(res, ld.Id);
    }

    /**
     * Opportunity on an Account — the cross-sell grid's "make it happen" write.
     * Amount is the model's estimated value; LeadSource tags where it came from
     * so the grid can count its own pipeline and wins.
     */
    private static void handleOpportunity(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.name)) {
            writeError(res, 400, 'A name is required for an opportunity.');
            return;
        }
        Id acctId;
        try {
            acctId = String.isBlank(req.accountId) ? null : Id.valueOf(req.accountId);
        } catch (Exception e) {
            acctId = null;
        }
        if (acctId == null || acctId.getSObjectType() != Account.SObjectType) {
            writeError(res, 400, 'An account is required for an opportunity.');
            return;
        }
        if (req.leadSource == 'Cross-sell grid') {
            List<Account> accounts = [SELECT Id, OwnerId FROM Account WHERE Id = :acctId LIMIT 1 FOR UPDATE];
            if (accounts.isEmpty() || (String.isNotBlank(req.ownerId) && accounts[0].OwnerId != req.ownerId)) {
                writeError(res, 409, 'This account is no longer in the selected book.'); return;
            }
            String canonicalName = req.name.left(120);
            List<Opportunity> existing = [SELECT Id FROM Opportunity WHERE AccountId = :acctId AND Name = :canonicalName AND IsClosed = false AND LeadSource = 'Cross-sell grid' LIMIT 1];
            if (!existing.isEmpty()) { writeSuccess(res, existing[0].Id); return; }
        }
        Opportunity opp = new Opportunity();
        opp.AccountId = acctId;
        opp.Name = req.name.left(120);
        opp.StageName = String.isBlank(req.stageName) ? 'Prospecting' : req.stageName;
        opp.CloseDate = String.isBlank(req.closeDate) ? Date.today().addDays(60) : Date.valueOf(req.closeDate);
        if (req.amount != null)              { opp.Amount = req.amount; }
        if (!String.isBlank(req.leadSource)) { opp.LeadSource = req.leadSource; }
        if (!String.isBlank(req.description)) { opp.Description = req.description; }
        if (!String.isBlank(req.ownerId))    { opp.OwnerId = req.ownerId; }
        insert opp;
        writeSuccess(res, opp.Id);
    }

    private static Id accountIdOf(WriteRequest req) {
        try {
            Id acctId = String.isBlank(req.accountId) ? null : Id.valueOf(req.accountId);
            return acctId != null && acctId.getSObjectType() == Account.SObjectType ? acctId : null;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Meeting note on an Account — the "After the call" approve step saves the
     * call summary here. subject → Title__c, description → Notes__c,
     * eventDate ('YYYY-MM-DD') → Date__c (default today).
     */
    private static void handleMeetingNote(RestResponse res, WriteRequest req) {
        Id acctId = accountIdOf(req);
        if (acctId == null) {
            writeError(res, 400, 'An account is required for a meeting note.');
            return;
        }
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A title is required for a meeting note.');
            return;
        }
        Meeting_Note__c n = new Meeting_Note__c();
        n.Account__c = acctId;
        n.Title__c = req.subject.left(255);
        n.Notes__c = req.description;
        n.Date__c = String.isBlank(req.eventDate) ? Date.today() : Date.valueOf(req.eventDate);
        insert n;
        writeSuccess(res, n.Id);
    }

    /**
     * ContentNote on an Account (the native Notes related list): a ContentVersion
     * ('.snote', HTML-escaped body like StoryFeed's notes) plus a ContentDocumentLink.
     * subject -> Title, description -> body. A past eventDate ('YYYY-MM-DD') becomes the
     * note's ContentModifiedDate (midnight GMT); today, a future date or none keeps now.
     * External_ID__c = 'note:<requestId>' (or a generated UUID). Returns the ContentNote id.
     */
    private static void handleNote(RestResponse res, WriteRequest req) {
        Id acctId = accountIdOf(req);
        if (acctId == null) {
            writeError(res, 400, 'An account is required for a note.');
            return;
        }
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A title is required for a note.');
            return;
        }
        String body = escapeNoteHtml(req.description);
        ContentVersion cv = new ContentVersion(
            Title = req.subject.left(255),
            PathOnClient = req.subject.left(249) + '.snote',
            VersionData = Blob.valueOf(String.isBlank(body) ? ' ' : body),
            External_ID__c = 'note:' + (String.isNotBlank(req.requestId) ? req.requestId : UUID.randomUUID().toString())
        );
        Date noteDay = String.isBlank(req.eventDate) ? null : Date.valueOf(req.eventDate);
        if (noteDay != null && noteDay < Date.today()) {
            cv.ContentModifiedDate = Datetime.newInstanceGmt(noteDay, Time.newInstance(0, 0, 0, 0));
        }
        insert cv;
        Id docId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :cv.Id].ContentDocumentId;
        insert new ContentDocumentLink(ContentDocumentId = docId, LinkedEntityId = acctId, ShareType = 'V', Visibility = 'AllUsers');
        writeSuccess(res, docId);
    }

    /** Same escaping as StoryFeed.escapeHtml; the UI's fetchNotes decodes it back. */
    private static String escapeNoteHtml(String text) {
        if (text == null) return '';
        return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            .replace('"', '&quot;').replace('\'', '&#39;')
            .replace('\r\n', '\n').replace('\n', '<br>');
    }

    /**
     * KYC refresh on an Account. Deliberately narrow: only
     * FinServ__KYCStatus__c (status) and KYC_Summary__c (description) are
     * writable — not a general Account update.
     */
    private static void handleKyc(RestResponse res, WriteRequest req) {
        Id acctId = accountIdOf(req);
        if (acctId == null) {
            writeError(res, 400, 'An account is required for a KYC update.');
            return;
        }
        if (String.isBlank(req.status) && String.isBlank(req.description)) {
            writeError(res, 400, 'Enter a KYC status or summary.');
            return;
        }
        Account a = new Account(Id = acctId);
        if (!String.isBlank(req.status))      { a.FinServ__KYCStatus__c = req.status; }
        if (!String.isBlank(req.description)) { a.KYC_Summary__c = req.description; }
        update a;
        writeSuccess(res, acctId);
    }

    /**
     * Validate recordId + sobjectType for an update/delete and return the Id.
     * Writes the appropriate 400 and returns null on any failure (blank id,
     * unsupported/absent sobjectType, malformed Id, or an Id whose object type
     * does not match the declared sobjectType — e.g. a Task Id sent as an
     * Event, which would otherwise surface as an opaque 500).
     */
    private static Id resolveVerifiedId(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.recordId)) {
            writeError(res, 400, 'A recordId is required.');
            return null;
        }
        String sot = req.sobjectType == null ? '' : req.sobjectType.trim();
        if (sot != 'Task' && sot != 'Event' && sot != 'FinancialGoal' && sot != 'PersonLifeEvent' && sot != 'Lead') {
            writeError(res, 400, 'Unsupported sobjectType "' + req.sobjectType + '". Use Task, Event, FinancialGoal, PersonLifeEvent, or Lead.');
            return null;
        }
        Id recId;
        try {
            recId = (Id) req.recordId;
        } catch (Exception e) {
            writeError(res, 400, 'recordId is not a valid Id.');
            return null;
        }
        String recPrefix = recId.getSObjectType().getDescribe().getName();
        if (recPrefix != sot) {
            writeError(res, 400, 'recordId is a ' + recPrefix + ', not a ' + sot + '.');
            return null;
        }
        return recId;
    }

    private static void handleUpdate(RestResponse res, WriteRequest req) {
        Id recId = resolveVerifiedId(res, req);
        if (recId == null) { return; } // error already written
        String sot = req.sobjectType.trim();
        if (sot == 'Task') {
            Task t = new Task(Id = recId);
            if (!String.isBlank(req.subject))     { t.Subject = req.subject; }
            if (!String.isBlank(req.status))      { t.Status = req.status; }
            if (!String.isBlank(req.priority))    { t.Priority = req.priority; }
            if (!String.isBlank(req.dueDate))     { t.ActivityDate = Date.valueOf(req.dueDate); }
            if (!String.isBlank(req.type))        { t.Type = req.type; }
            if (!String.isBlank(req.description)) { t.Description = req.description; }
            if (!String.isBlank(req.whatId))      { t.WhatId = req.whatId; }
            if (!String.isBlank(req.ownerId))     { t.OwnerId = req.ownerId; }
            update t;
        } else if (sot == 'FinancialGoal') {
            // Customer goal edit from the home Customer Goals card. Only the
            // fields the modal exposes are written; a blank/absent field leaves
            // the server value untouched (targetAmount/actualAmount are non-null
            // Decimals so they update whenever the client sends them).
            FinancialGoal g = new FinancialGoal(Id = recId);
            if (!String.isBlank(req.name))       { g.Name = req.name; }
            if (!String.isBlank(req.status))     { g.Status = req.status; }
            if (!String.isBlank(req.priority))   { g.Priority = req.priority; }
            if (!String.isBlank(req.type))       { g.Type = req.type; }
            if (!String.isBlank(req.description)){ g.Description = req.description; }
            if (!String.isBlank(req.targetDate)) { g.TargetDate = Date.valueOf(req.targetDate); }
            if (req.targetAmount != null)        { g.TargetAmount = req.targetAmount; }
            if (req.actualAmount != null)        { g.ActualAmount = req.actualAmount; }
            update g;
        } else if (sot == 'PersonLifeEvent') {
            // Life event edit from the home Life Events flow. Only Name and
            // EventDate are written: EventType and PrimaryPersonId are
            // createable-but-NOT-updateable on PersonLifeEvent (assigning either
            // on update throws "Field is not writeable"), so they are fixed at
            // creation and silently ignored here even if the client sends them.
            // A blank/absent field leaves the server value untouched. EventDate
            // is a datetime anchored to midnight.
            PersonLifeEvent ple = new PersonLifeEvent(Id = recId);
            if (!String.isBlank(req.name))      { ple.Name = req.name; }
            if (!String.isBlank(req.eventDate)) { ple.EventDate = toEventDatetime(req.eventDate); }
            update ple;
        } else if (sot == 'Lead') {
            // Lead edit from the home Leads & referrals card. Only the fields the
            // modal exposes are written; a blank/absent field leaves the server
            // value untouched. Lead.Name is a compound read-only field, so the
            // editable name is FirstName/LastName. All fields here are updateable.
            Lead ld = new Lead(Id = recId);
            if (!String.isBlank(req.lastName))   { ld.LastName = req.lastName; }
            if (!String.isBlank(req.firstName))  { ld.FirstName = req.firstName; }
            if (!String.isBlank(req.company))    { ld.Company = req.company; }
            if (!String.isBlank(req.status))     { ld.Status = req.status; }
            if (!String.isBlank(req.leadSource)) { ld.LeadSource = req.leadSource; }
            if (!String.isBlank(req.email))      { ld.Email = req.email; }
            if (req.annualRevenue != null)       { ld.AnnualRevenue = req.annualRevenue; }
            update ld;
        } else {
            Event ev = new Event(Id = recId);
            if (!String.isBlank(req.subject)) { ev.Subject = req.subject; }
            if (!String.isBlank(req.activityDateTime)) {
                ev.ActivityDateTime = (Datetime) JSON.deserialize('"' + req.activityDateTime + '"', Datetime.class);
            }
            if (!String.isBlank(req.type))        { ev.Type = req.type; }
            if (!String.isBlank(req.description)) { ev.Description = req.description; }
            if (!String.isBlank(req.location))    { ev.Location = req.location; }
            if (!String.isBlank(req.showAs))      { ev.ShowAs = req.showAs; }
            if (!String.isBlank(req.whatId))      { ev.WhatId = req.whatId; }
            if (!String.isBlank(req.ownerId))     { ev.OwnerId = req.ownerId; }
            update ev;
        }
        writeSuccess(res, recId);
    }

    private static void handleDelete(RestResponse res, WriteRequest req) {
        Id recId = resolveVerifiedId(res, req);
        if (recId == null) { return; } // error already written
        String sot = req.sobjectType.trim();
        if (sot == 'Task') {
            delete new Task(Id = recId);
        } else if (sot == 'Event') {
            delete new Event(Id = recId);
        } else {
            // resolveVerifiedId also permits FinancialGoal / PersonLifeEvent for
            // update, but delete is only wired for activities. Reject cleanly
            // rather than attempting a mismatched-type DML.
            writeError(res, 400, 'Delete is only supported for Task and Event.');
            return;
        }
        writeSuccess(res, recId);
    }

    private static final Set<String> ROUTE_QUEUES = new Set<String>{
        'FINS_Back_Office', 'SDO_Service_General', 'SDO_Service_Billing', 'FINS_Tier_1_Queue', 'FINS_Tier_2_Queue', 'FINS_Tier_3_Queue'
    };
    private static final Set<String> ROUTE_PRIORITIES = new Set<String>{ 'Critical', 'High', 'Medium', 'Low' };
    private static final Set<String> ROUTE_RECORD_TYPES = new Set<String>{
        'FINS_Retail_Banking_Starter_Transaction_Dispute', 'FINS_Retail_Banking_Starter_Lost_Stolen_Card', 'Retail_Banking_Fee_Waiver'
    };
    private static final Set<String> ROUTE_REASONS = new Set<String>{
        'Fraud Concern', 'General Inquiry', 'Transaction Dispute', 'Lost Card', 'Card Reorder', 'Check Reorder'
    };
    private static final Set<String> ROUTE_TYPES = new Set<String>{ 'Account Support', 'Product Support', 'General' };
    private static final Integer MAX_ROUTE_STEPS = 6;

    private static Id idOf(String value, SObjectType expected) {
        try {
            Id parsed = String.isBlank(value) ? null : Id.valueOf(value);
            return parsed != null && parsed.getSObjectType() == expected ? parsed : null;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Triage & route: turn an incoming EmailMessage into a Case owned by a queue,
     * optionally linked to an existing Case (ParentId) and typed by record type,
     * plus a follow-up Task for ownerId. Every input is validated before any DML.
     * Idempotent per email: if a Case already has SourceId = sourceId its Id is
     * returned instead of creating a second one. EmailMessage.ParentId is never
     * touched (it cannot be updated); the SourceId link is the routed marker.
     * A text or chat request (sourceId = an open SMS/Chat Case on the account) is
     * routed in place: the same Case moves to the queue with the triage subject and
     * priority, the triage notes appended, and Status New -> Working as the marker.
     */
    private static void handleRoute(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.subject)) {
            writeError(res, 400, 'A subject is required to route a request.');
            return;
        }
        Id acctId = accountIdOf(req);
        if (acctId == null) {
            writeError(res, 400, 'An account is required to route a request.');
            return;
        }
        Id emailId = idOf(req.sourceId, EmailMessage.SObjectType);
        // A text or chat request is already a New SMS/Chat Case in a queue: routing updates that Case.
        Id requestCaseId = emailId == null ? idOf(req.sourceId, Case.SObjectType) : null;
        if (emailId == null && requestCaseId == null) {
            writeError(res, 400, 'A sourceId of an incoming email or a text/chat case is required to route a request.');
            return;
        }
        List<EmailMessage> emails = new List<EmailMessage>();
        Case request = null;
        if (emailId != null) {
            emails = [SELECT Id, FromAddress FROM EmailMessage WHERE Id = :emailId AND Incoming = true AND RelatedToId = :acctId WITH USER_MODE LIMIT 1];
            if (emails.isEmpty()) {
                writeError(res, 400, 'The source email is not an incoming email for this account.');
                return;
            }
            // System mode: the routed Case is queue-owned and may be invisible to the banker
            // (Private Case OWD); the email check above already authorized the caller.
            List<Case> existing = [SELECT Id FROM Case WHERE SourceId = :emailId WITH SYSTEM_MODE LIMIT 1];
            if (!existing.isEmpty()) {
                writeSuccess(res, existing[0].Id);
                return;
            }
        } else {
            List<Case> requests = [SELECT Id, Status, Description, OwnerId FROM Case WHERE Id = :requestCaseId AND AccountId = :acctId
                                   AND Origin IN ('SMS', 'Chat') AND IsClosed = false WITH USER_MODE LIMIT 1];
            if (requests.isEmpty()) {
                writeError(res, 400, 'The source case is not an open text or chat request for this account.');
                return;
            }
            request = requests[0];
            // Routing moves the request out of New; a repeat returns the same case and changes nothing.
            if (request.Status != 'New') {
                writeSuccess(res, request.Id);
                return;
            }
        }
        String queueName = req.queue == null ? '' : req.queue.trim();
        if (!ROUTE_QUEUES.contains(queueName)) {
            writeError(res, 400, 'Unsupported queue "' + req.queue + '".');
            return;
        }
        // System mode: queue metadata may be unreadable to non-admin bankers; the name is allowlisted above.
        List<QueueSobject> queues = [SELECT QueueId FROM QueueSobject WHERE SobjectType = 'Case' AND Queue.Type = 'Queue' AND Queue.DeveloperName = :queueName WITH SYSTEM_MODE LIMIT 1];
        if (queues.isEmpty()) {
            writeError(res, 400, 'Queue "' + queueName + '" is not available for cases.');
            return;
        }
        String priority = String.isBlank(req.priority) ? 'Medium' : req.priority.trim();
        if (!ROUTE_PRIORITIES.contains(priority)) {
            writeError(res, 400, 'Unsupported priority "' + req.priority + '". Use Critical, High, Medium, or Low.');
            return;
        }
        Id linkedId = null;
        if (String.isNotBlank(req.parentId)) {
            linkedId = idOf(req.parentId, Case.SObjectType);
            if (linkedId == null || linkedId == requestCaseId
                || [SELECT COUNT() FROM Case WHERE Id = :linkedId AND AccountId = :acctId WITH USER_MODE] == 0) {
                writeError(res, 400, 'The case to link must be an existing case on the same account.');
                return;
            }
        }
        Id recordTypeId = null;
        if (String.isNotBlank(req.recordType)) {
            Schema.RecordTypeInfo rt = ROUTE_RECORD_TYPES.contains(req.recordType.trim())
                ? Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName().get(req.recordType.trim())
                : null;
            if (rt == null) {
                writeError(res, 400, 'Unsupported record type "' + req.recordType + '".');
                return;
            }
            recordTypeId = rt.getRecordTypeId();
        }
        if (String.isNotBlank(req.reason) && !ROUTE_REASONS.contains(req.reason.trim())) {
            writeError(res, 400, 'Unsupported reason "' + req.reason + '".');
            return;
        }
        if (String.isNotBlank(req.caseType) && !ROUTE_TYPES.contains(req.caseType.trim())) {
            writeError(res, 400, 'Unsupported case type "' + req.caseType + '".');
            return;
        }
        List<Task> stepTasks = new List<Task>();
        if (req.steps != null) {
            if (req.steps.size() > MAX_ROUTE_STEPS) {
                writeError(res, 400, 'A route can have at most ' + MAX_ROUTE_STEPS + ' steps.');
                return;
            }
            for (RouteStep step : req.steps) {
                if (step == null || String.isBlank(step.subject)) {
                    writeError(res, 400, 'Every route step needs a subject.');
                    return;
                }
                String stepPriority = String.isBlank(step.priority) ? 'Normal' : step.priority.trim();
                if (stepPriority != 'High' && stepPriority != 'Normal') {
                    writeError(res, 400, 'Unsupported step priority "' + step.priority + '". Use High or Normal.');
                    return;
                }
                Task t = new Task(Subject = step.subject.trim().left(255), Priority = stepPriority, Status = 'Not Started');
                if (String.isNotBlank(step.dueDate)) {
                    try {
                        t.ActivityDate = Date.valueOf(step.dueDate.trim());
                    } catch (Exception e) {
                        writeError(res, 400, 'Invalid step due date "' + step.dueDate + '". Use YYYY-MM-DD.');
                        return;
                    }
                }
                stepTasks.add(t);
            }
        }
        Id taskOwner = idOf(req.ownerId, User.SObjectType);
        if (String.isNotBlank(req.ownerId)
            && (taskOwner == null || [SELECT COUNT() FROM User WHERE Id = :taskOwner AND IsActive = true WITH USER_MODE] == 0)) {
            writeError(res, 400, 'The follow-up owner must be an active user.');
            return;
        }
        Date taskDue = null;
        if (String.isNotBlank(req.dueDate)) {
            try {
                taskDue = Date.valueOf(req.dueDate.trim());
            } catch (Exception e) {
                writeError(res, 400, 'Invalid due date "' + req.dueDate + '". Use YYYY-MM-DD.');
                return;
            }
        }
        Case c;
        if (request != null) {
            // Keep the client's own words; the triage notes follow them.
            c = new Case(Id = request.Id, Status = 'Working');
            c.Description = String.isBlank(req.description) ? request.Description
                : (String.isBlank(request.Description) ? '' : request.Description + '\n\n') + 'Agentforce triage:\n' + req.description;
        } else {
            c = new Case(AccountId = acctId, Origin = 'Email', Status = 'New', SourceId = emailId, Description = req.description);
            String fromAddress = emails[0].FromAddress;
            if (fromAddress != null && fromAddress.length() <= 80 && Pattern.matches('[^@\\s]+@[^@\\s]+\\.[^@\\s]+', fromAddress)) {
                c.SuppliedEmail = fromAddress;
            }
        }
        c.Subject = req.subject.left(255);
        c.Priority = priority;
        // Re-writing the queue it already sits in makes Omni-Channel push it to an agent; only move it on a real change.
        if (request == null || request.OwnerId != queues[0].QueueId) { c.OwnerId = queues[0].QueueId; }
        if (recordTypeId != null)         { c.RecordTypeId = recordTypeId; }
        if (String.isNotBlank(req.reason)) { c.Reason = req.reason.trim(); }
        if (String.isNotBlank(req.caseType)) { c.Type = req.caseType.trim(); }
        if (linkedId != null)             { c.ParentId = linkedId; }
        // Case + Task commit together: without a requestId there is no outer savepoint.
        Savepoint sp = Database.setSavepoint();
        try {
            // System mode for the update: the request sits in a queue the banker may not own.
            if (request != null) { Database.update(c, AccessLevel.SYSTEM_MODE); } else { insert c; }
            if (taskOwner != null && !stepTasks.isEmpty()) {
                // The route plan: each step is a Task on the case, owned by the banker.
                for (Task t : stepTasks) {
                    t.WhatId = c.Id;
                    t.OwnerId = taskOwner;
                    if (t.ActivityDate == null) { t.ActivityDate = taskDue; }
                }
                insert stepTasks;
            } else if (taskOwner != null) {
                Task t = new Task();
                t.Subject = String.isBlank(req.followUpSubject) ? 'Follow up on routed request' : req.followUpSubject.left(255);
                t.WhatId = c.Id;
                t.OwnerId = taskOwner;
                t.Priority = 'High';
                t.Status = 'Not Started';
                if (taskDue != null) { t.ActivityDate = taskDue; }
                insert t;
            }
        } catch (Exception e) {
            Database.rollback(sp);
            throw e;
        }
        writeSuccess(res, c.Id);
    }

    /** Internal (unpublished) comment on a Case: recordId = Case Id, description = CommentBody. */
    private static void handleCaseComment(RestResponse res, WriteRequest req) {
        if (String.isBlank(req.description)) {
            writeError(res, 400, 'Enter the comment text.');
            return;
        }
        Id caseId = idOf(req.recordId, Case.SObjectType);
        if (caseId == null) {
            writeError(res, 400, 'A Case recordId is required for a case comment.');
            return;
        }
        if ([SELECT COUNT() FROM Case WHERE Id = :caseId WITH USER_MODE] == 0) {
            writeError(res, 400, 'The case to comment on was not found or is not accessible.');
            return;
        }
        CaseComment cc = new CaseComment(ParentId = caseId, CommentBody = req.description.left(4000), IsPublished = false);
        insert as user cc;
        writeSuccess(res, cc.Id);
    }

    private static void writeSuccess(RestResponse res, Id recordId) {
        res.statusCode = 200;
        res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{
            'success' => true,
            'id' => recordId
        }));
    }

    private static void writeError(RestResponse res, Integer code, String msg) {
        res.statusCode = code;
        res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{
            'success' => false,
            'error' => msg
        }));
    }
}
