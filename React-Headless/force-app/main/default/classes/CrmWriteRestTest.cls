@IsTest
private class CrmWriteRestTest {
    private static void setupRequest(String body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/crm/';
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(body);
        RestContext.request = req;
        RestContext.response = new RestResponse();
    }

    private static Map<String, Object> parseBody() {
        return (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
    }

    @IsTest
    static void whoamiReturnsRunningUser() {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/crm/whoami';
        req.httpMethod = 'GET';
        RestContext.request = req;
        RestContext.response = new RestResponse();
        Test.startTest();
        CrmWriteRest.whoami();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'whoami should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertEquals(UserInfo.getUserId(), out.get('userId'), 'running user id');
        System.assertEquals(UserInfo.getName(), out.get('name'), 'running user name');
        System.assertEquals(UserInfo.getFirstName(), out.get('firstName'), 'running user first name');
        System.assertEquals(UserInfo.getOrganizationName(), out.get('orgName'), 'running user org name');
    }

    @IsTest
    static void retryAfterValidationFailureCreatesOneTask() {
        String key = '14d96232-d579-48f8-998f-9d488d2db97f';
        setupRequest('{"action":"task","requestId":"' + key + '"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode);
        String request = '{"action":"task","subject":"Retry task","requestId":"' + key + '"}';
        setupRequest(request); CrmWriteRest.write();
        Object id = parseBody().get('id');
        System.assertNotEquals(null, id);
        setupRequest(request); CrmWriteRest.write();
        System.assertEquals(id, parseBody().get('id'));
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE Subject = 'Retry task']);
    }

    @IsTest
    static void prospectEmailChecksReviewedRecipient() {
        Lead prospect = new Lead(LastName='Prospect', Company='Test', Email='prospect@example.com');
        insert prospect;
        Map<String,Object> request = new Map<String,Object>{
            'action'=>'email','requestId'=>'9992552e-3050-41b9-933a-f9adff7b2b7c','subject'=>'Reviewed email','description'=>'Banker approved body',
            'whoId'=>prospect.Id,'ownerId'=>UserInfo.getUserId(),'toAddress'=>'old@example.com'
        };
        setupRequest(JSON.serialize(request)); CrmWriteRest.write();
        System.assertEquals(409, RestContext.response.statusCode);
        request.put('toAddress',prospect.Email);
        setupRequest(JSON.serialize(request)); CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode);
        // A replay must return the original receipt before even looking up a recipient.
        request.put('toAddress','old@example.com');
        setupRequest(JSON.serialize(request)); CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals(1, [SELECT COUNT() FROM AtlasActionReceipt__c WITH SYSTEM_MODE]);

    }

    @IsTest
    static void createsTask() {
        setupRequest('{"action":"task","subject":"Follow up call","description":"Ring the client","dueDate":"2026-08-01","priority":"High"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'task should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertNotEquals(null, out.get('id'), 'task id returned');
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE Subject = 'Follow up call'], 'one task inserted');
    }

    @IsTest
    static void createsEvent() {
        setupRequest('{"action":"event","subject":"Portfolio review","activityDateTime":"2026-08-05T15:00:00Z","durationMinutes":45}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'event should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertNotEquals(null, out.get('id'), 'event id returned');
        System.assertEquals(1, [SELECT COUNT() FROM Event WHERE Subject = 'Portfolio review'], 'one event inserted');
    }

    @IsTest
    static void createsEventWithDefaults() {
        setupRequest('{"action":"event","subject":"Quick sync"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'event defaults should 200');
        Event ev = [SELECT DurationInMinutes FROM Event WHERE Subject = 'Quick sync' LIMIT 1];
        System.assertEquals(30, ev.DurationInMinutes, 'default duration');
    }

    @IsTest
    static void createsCase() {
        setupRequest('{"action":"case","subject":"Card dispute","description":"Customer disputes a charge"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'case should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertNotEquals(null, out.get('id'), 'case id returned');
        Case c = [SELECT Origin, Status, Priority FROM Case WHERE Subject = 'Card dispute' LIMIT 1];
        System.assertEquals('React Command Center', c.Origin, 'origin set');
        System.assertEquals('New', c.Status, 'default status');
        System.assertEquals('Medium', c.Priority, 'default priority');
    }

    @IsTest
    static void sendsEmail() {
        setupRequest('{"action":"email","subject":"Your statement","toAddress":"client@example.com","htmlBody":"<p>Attached</p>"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'email should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertEquals(null, out.get('id'), 'email returns no id');
    }

    @IsTest
    static void handlesCaseInsensitiveAction() {
        setupRequest('{"action":"  TASK  ","subject":"Cased action"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'case-insensitive action should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
    }

    @IsTest
    static void rejectsBlankBody() {
        setupRequest('');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'blank body should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsUnknownAction() {
        setupRequest('{"action":"frobnicate","subject":"nope"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'unknown action should 400');
        System.assert(((String) parseBody().get('error')).contains('Unknown action'), 'error mentions unknown action');
    }

    @IsTest
    static void rejectsBlankSubject() {
        setupRequest('{"action":"task"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'blank subject should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsEmailWithoutToAddress() {
        setupRequest('{"action":"email","subject":"No recipient"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'email without recipient should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void updatesTask() {
        Task t = new Task(Subject = 'Old subject', Status = 'Not Started', Priority = 'Normal', ActivityDate = Date.today());
        insert t;
        setupRequest('{"action":"update","sobjectType":"Task","recordId":"' + t.Id + '","subject":"New subject","status":"Completed","priority":"High","dueDate":"2026-09-01"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update task should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
        Task after = [SELECT Subject, Status, Priority, ActivityDate FROM Task WHERE Id = :t.Id];
        System.assertEquals('New subject', after.Subject, 'subject updated');
        System.assertEquals('Completed', after.Status, 'status updated');
        System.assertEquals('High', after.Priority, 'priority updated');
        System.assertEquals(Date.valueOf('2026-09-01'), after.ActivityDate, 'date updated');
    }

    @IsTest
    static void updatesEvent() {
        Event ev = new Event(Subject = 'Old meeting', ActivityDateTime = Datetime.now(), DurationInMinutes = 30);
        insert ev;
        setupRequest('{"action":"update","sobjectType":"Event","recordId":"' + ev.Id + '","subject":"New meeting","activityDateTime":"2026-09-05T16:00:00Z"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update event should 200');
        Event after = [SELECT Subject, ActivityDateTime FROM Event WHERE Id = :ev.Id];
        System.assertEquals('New meeting', after.Subject, 'subject updated');
        System.assertEquals(
            (Datetime) JSON.deserialize('"2026-09-05T16:00:00Z"', Datetime.class),
            after.ActivityDateTime,
            'activityDateTime updated'
        );
    }

    @IsTest
    static void updateLeavesOmittedFieldsUntouched() {
        // Only the subject is sent; Status/Priority/ActivityDate must survive.
        Task t = new Task(Subject = 'Before', Status = 'In Progress', Priority = 'High', ActivityDate = Date.valueOf('2026-08-15'));
        insert t;
        setupRequest('{"action":"update","sobjectType":"Task","recordId":"' + t.Id + '","subject":"After"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'subject-only update should 200');
        Task after = [SELECT Subject, Status, Priority, ActivityDate FROM Task WHERE Id = :t.Id];
        System.assertEquals('After', after.Subject, 'subject updated');
        System.assertEquals('In Progress', after.Status, 'status left untouched');
        System.assertEquals('High', after.Priority, 'priority left untouched');
        System.assertEquals(Date.valueOf('2026-08-15'), after.ActivityDate, 'date left untouched');
    }

    @IsTest
    static void rejectsUpdateWhenIdTypeMismatchesSobjectType() {
        // A real Task Id declared as an Event — must 400, not surface a 500.
        Task t = new Task(Subject = 'x', Status = 'Not Started', Priority = 'Normal');
        insert t;
        setupRequest('{"action":"update","sobjectType":"Event","recordId":"' + t.Id + '","subject":"nope"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'Id/type mismatch should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsUpdateWithoutRecordId() {
        setupRequest('{"action":"update","sobjectType":"Task","subject":"No id"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'missing recordId should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsUpdateWithBadSobjectType() {
        Task t = new Task(Subject = 'x', Status = 'Not Started', Priority = 'Normal');
        insert t;
        setupRequest('{"action":"update","sobjectType":"Contact","recordId":"' + t.Id + '","subject":"nope"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'bad sobjectType should 400');
        System.assert(((String) parseBody().get('error')).containsIgnoreCase('sobjecttype'), 'error mentions sobjectType');
    }

    @IsTest
    static void updateSetsTypeAndDescription() {
        Task t = new Task(Subject = 'Typed task', Status = 'Not Started', Priority = 'Normal');
        insert t;
        setupRequest('{"action":"update","sobjectType":"Task","recordId":"' + t.Id + '","type":"Meeting","description":"call notes"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update task type/desc should 200');
        Task after = [SELECT Type, Description FROM Task WHERE Id = :t.Id];
        System.assertEquals('Meeting', after.Type, 'type set');
        System.assertEquals('call notes', after.Description, 'description set');
    }

    @IsTest
    static void updateSetsEventShowAsAndLocation() {
        Event ev = new Event(Subject = 'Typed event', ActivityDateTime = Datetime.now(), DurationInMinutes = 30);
        insert ev;
        setupRequest('{"action":"update","sobjectType":"Event","recordId":"' + ev.Id + '","type":"Call","location":"HQ","showAs":"Free","description":"agenda"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update event fields should 200');
        Event after = [SELECT Type, Location, ShowAs, Description FROM Event WHERE Id = :ev.Id];
        System.assertEquals('Call', after.Type, 'type set');
        System.assertEquals('HQ', after.Location, 'location set');
        System.assertEquals('Free', after.ShowAs, 'showAs set');
        System.assertEquals('agenda', after.Description, 'description set');
    }

    @IsTest
    static void updateReassignsTaskOwnerAndWhat() {
        Account acct = new Account(Name = 'Reassign Co');
        insert acct;
        User owner = buildTestUser('crmwrite.reassign.task@example.com.invalid');
        insert owner;
        Task t = new Task(Subject = 'Reassign task', Status = 'Not Started', Priority = 'Normal');
        insert t;
        setupRequest('{"action":"update","sobjectType":"Task","recordId":"' + t.Id
            + '","ownerId":"' + owner.Id + '","whatId":"' + acct.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update task owner/what should 200');
        Task after = [SELECT OwnerId, WhatId FROM Task WHERE Id = :t.Id];
        System.assertEquals(owner.Id, after.OwnerId, 'owner reassigned');
        System.assertEquals(acct.Id, after.WhatId, 'related-to set');
    }

    @IsTest
    static void updateReassignsEventOwnerAndWhat() {
        Account acct = new Account(Name = 'Reassign Event Co');
        insert acct;
        User owner = buildTestUser('crmwrite.reassign.event@example.com.invalid');
        insert owner;
        Event ev = new Event(Subject = 'Reassign event', ActivityDateTime = Datetime.now(), DurationInMinutes = 30);
        insert ev;
        setupRequest('{"action":"update","sobjectType":"Event","recordId":"' + ev.Id
            + '","ownerId":"' + owner.Id + '","whatId":"' + acct.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update event owner/what should 200');
        Event after = [SELECT OwnerId, WhatId FROM Event WHERE Id = :ev.Id];
        System.assertEquals(owner.Id, after.OwnerId, 'owner reassigned');
        System.assertEquals(acct.Id, after.WhatId, 'related-to set');
    }

    @IsTest
    static void updatesFinancialGoal() {
        FinancialGoal g = new FinancialGoal(
            Name = 'Old goal', Status = 'NOT_STARTED', Priority = 'LOW',
            Type = 'Vacation', TargetAmount = 1000, ActualAmount = 100
        );
        insert g;
        setupRequest('{"action":"update","sobjectType":"FinancialGoal","recordId":"' + g.Id
            + '","name":"Dream home","status":"IN_PROGRESS","priority":"HIGH","type":"Home"'
            + ',"targetDate":"2027-01-15","targetAmount":50000,"actualAmount":12500'
            + ',"description":"Down payment fund"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update goal should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
        FinancialGoal after = [
            SELECT Name, Status, Priority, Type, TargetDate, TargetAmount, ActualAmount, Description
            FROM FinancialGoal WHERE Id = :g.Id
        ];
        System.assertEquals('Dream home', after.Name, 'name updated');
        System.assertEquals('IN_PROGRESS', after.Status, 'status updated');
        System.assertEquals('HIGH', after.Priority, 'priority updated');
        System.assertEquals('Home', after.Type, 'type updated');
        System.assertEquals(Date.valueOf('2027-01-15'), after.TargetDate, 'target date updated');
        System.assertEquals(50000, after.TargetAmount, 'target amount updated');
        System.assertEquals(12500, after.ActualAmount, 'actual amount updated');
        System.assertEquals('Down payment fund', after.Description, 'description updated');
    }

    @IsTest
    static void updateGoalLeavesOmittedFieldsUntouched() {
        // Only actualAmount is sent; Name/Status/Priority/TargetAmount must survive.
        FinancialGoal g = new FinancialGoal(
            Name = 'Keep me', Status = 'IN_PROGRESS', Priority = 'MEDIUM',
            Type = 'Retirement', TargetAmount = 90000, ActualAmount = 5000
        );
        insert g;
        setupRequest('{"action":"update","sobjectType":"FinancialGoal","recordId":"' + g.Id + '","actualAmount":8000}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'amount-only goal update should 200');
        FinancialGoal after = [SELECT Name, Status, Priority, TargetAmount, ActualAmount FROM FinancialGoal WHERE Id = :g.Id];
        System.assertEquals(8000, after.ActualAmount, 'actual amount updated');
        System.assertEquals('Keep me', after.Name, 'name left untouched');
        System.assertEquals('IN_PROGRESS', after.Status, 'status left untouched');
        System.assertEquals('MEDIUM', after.Priority, 'priority left untouched');
        System.assertEquals(90000, after.TargetAmount, 'target amount left untouched');
    }

    /** A FinancialPlan with an Account — the customer link a new goal attaches to.
     *  Type/Status are required on FinancialPlan; the values are the live-org
     *  picklist API values (PascalCase — distinct from FinancialGoal's snake case). */
    private static FinancialPlan buildTestPlan(String planName) {
        Account acct = new Account(Name = planName + ' Household');
        insert acct;
        FinancialPlan fp = new FinancialPlan(
            Name = planName, AccountId = acct.Id, Type = 'Retirement', Status = 'InProgress'
        );
        insert fp;
        return fp;
    }

    @IsTest
    static void createsFinancialGoal() {
        FinancialPlan fp = buildTestPlan('Rachel Morris - Home Ownership Plan');
        setupRequest('{"action":"goal","name":"New home down payment","type":"Home"'
            + ',"financialPlanId":"' + fp.Id + '","status":"IN_PROGRESS","priority":"HIGH"'
            + ',"targetDate":"2027-06-30","targetAmount":75000,"actualAmount":10000'
            + ',"description":"Save for the down payment"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'create goal should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertNotEquals(null, out.get('id'), 'new goal id returned');
        FinancialGoal g = [
            SELECT Name, Type, Status, Priority, FinancialPlanId, TargetDate, TargetAmount, ActualAmount, Description
            FROM FinancialGoal WHERE Id = :(Id) out.get('id')
        ];
        System.assertEquals('New home down payment', g.Name, 'name set');
        System.assertEquals('Home', g.Type, 'type set');
        System.assertEquals('IN_PROGRESS', g.Status, 'status set');
        System.assertEquals('HIGH', g.Priority, 'priority set');
        System.assertEquals(fp.Id, g.FinancialPlanId, 'plan (customer) link set');
        System.assertEquals(Date.valueOf('2027-06-30'), g.TargetDate, 'target date set');
        System.assertEquals(75000, g.TargetAmount, 'target amount set');
        System.assertEquals(10000, g.ActualAmount, 'actual amount set');
        System.assertEquals('Save for the down payment', g.Description, 'description set');
    }

    @IsTest
    static void createGoalDefaultsStatus() {
        // No status sent — must default to NOT_STARTED.
        FinancialPlan fp = buildTestPlan('Jen Hartley - Retirement Plan');
        setupRequest('{"action":"goal","name":"Retire early","type":"Retirement","financialPlanId":"' + fp.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'create goal defaults should 200');
        FinancialGoal g = [SELECT Status, FinancialPlanId FROM FinancialGoal WHERE Name = 'Retire early' LIMIT 1];
        System.assertEquals('NOT_STARTED', g.Status, 'status defaulted');
        System.assertEquals(fp.Id, g.FinancialPlanId, 'plan link set');
    }

    @IsTest
    static void rejectsGoalWithoutName() {
        FinancialPlan fp = buildTestPlan('No Name Plan');
        setupRequest('{"action":"goal","type":"Home","financialPlanId":"' + fp.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'goal without name should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsGoalWithoutType() {
        FinancialPlan fp = buildTestPlan('No Type Plan');
        setupRequest('{"action":"goal","name":"Typeless goal","financialPlanId":"' + fp.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'goal without type should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsGoalWithoutPlan() {
        setupRequest('{"action":"goal","name":"Orphan goal","type":"Home"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'goal without plan should 400');
        System.assert(((String) parseBody().get('error')).containsIgnoreCase('plan'), 'error mentions plan');
    }

    @IsTest
    static void rejectsGoalWithNonPlanId() {
        // A real Account Id sent as the plan — must 400, not surface a 500.
        Account acct = new Account(Name = 'Not a plan');
        insert acct;
        setupRequest('{"action":"goal","name":"Bad plan goal","type":"Home","financialPlanId":"' + acct.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'non-plan id should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    // ─── PersonLifeEvent (life-event create / edit) ─────────────────────────

    /** A Contact — the primary-person link a PersonLifeEvent attaches to.
     *  PersonLifeEvent.PrimaryPersonId is a reference to Contact (person
     *  accounts share the Account name, but the FK is the Contact Id). */
    private static Contact buildTestContact(String lastName) {
        Contact c = new Contact(FirstName = 'Test', LastName = lastName);
        insert c;
        return c;
    }

    @IsTest
    static void createsLifeEvent() {
        Contact person = buildTestContact('Nakamura');
        setupRequest('{"action":"lifeEvent","name":"New baby - Nakamura","eventType":"Baby"'
            + ',"eventDate":"2026-09-15","primaryPersonId":"' + person.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'create life event should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertNotEquals(null, out.get('id'), 'new life-event id returned');
        PersonLifeEvent ple = [
            SELECT Name, EventType, EventDate, PrimaryPersonId
            FROM PersonLifeEvent WHERE Id = :(Id) out.get('id')
        ];
        System.assertEquals('New baby - Nakamura', ple.Name, 'name set');
        System.assertEquals('Baby', ple.EventType, 'event type set');
        System.assertEquals(person.Id, ple.PrimaryPersonId, 'primary person (Contact) link set');
        System.assertEquals(
            Datetime.newInstance(Date.valueOf('2026-09-15'), Time.newInstance(0, 0, 0, 0)),
            ple.EventDate, 'event date set at local midnight'
        );
    }

    @IsTest
    static void rejectsLifeEventWithoutName() {
        Contact person = buildTestContact('NoName');
        setupRequest('{"action":"lifeEvent","eventType":"Baby","eventDate":"2026-09-15"'
            + ',"primaryPersonId":"' + person.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'life event without name should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsLifeEventWithoutType() {
        Contact person = buildTestContact('NoType');
        setupRequest('{"action":"lifeEvent","name":"Typeless event","eventDate":"2026-09-15"'
            + ',"primaryPersonId":"' + person.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'life event without type should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsLifeEventWithoutDate() {
        Contact person = buildTestContact('NoDate');
        setupRequest('{"action":"lifeEvent","name":"Dateless event","eventType":"Baby"'
            + ',"primaryPersonId":"' + person.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'life event without date should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsLifeEventWithoutPerson() {
        setupRequest('{"action":"lifeEvent","name":"Orphan event","eventType":"Baby","eventDate":"2026-09-15"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'life event without person should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsLifeEventWithNonContactId() {
        // A real Account Id sent as the primary person — must 400, not surface a 500.
        Account acct = new Account(Name = 'Not a contact');
        insert acct;
        setupRequest('{"action":"lifeEvent","name":"Bad person event","eventType":"Baby"'
            + ',"eventDate":"2026-09-15","primaryPersonId":"' + acct.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'non-Contact id should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void updatesLifeEvent() {
        Contact person = buildTestContact('Editable');
        PersonLifeEvent ple = new PersonLifeEvent(
            Name = 'Original event', EventType = 'Job', PrimaryPersonId = person.Id,
            EventDate = Datetime.newInstance(Date.valueOf('2026-01-01'), Time.newInstance(0, 0, 0, 0))
        );
        insert ple;
        setupRequest('{"action":"update","sobjectType":"PersonLifeEvent","recordId":"' + ple.Id + '"'
            + ',"name":"Promotion","eventType":"Job","eventDate":"2026-10-01"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update life event should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
        PersonLifeEvent updated = [SELECT Name, EventType, EventDate FROM PersonLifeEvent WHERE Id = :ple.Id];
        System.assertEquals('Promotion', updated.Name, 'name updated');
        System.assertEquals('Job', updated.EventType, 'event type retained');
        System.assertEquals(
            Datetime.newInstance(Date.valueOf('2026-10-01'), Time.newInstance(0, 0, 0, 0)),
            updated.EventDate, 'event date updated'
        );
    }

    // ---- Lead (lead / referral) create + update ----------------------------

    @IsTest
    static void createsLead() {
        setupRequest('{"action":"lead","firstName":"Dana","lastName":"Whitfield","company":"Aperture Capital"'
            + ',"status":"Working","leadSource":"Referral","email":"dana@aperture.example.com","annualRevenue":250000}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'create lead should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        System.assertNotEquals(null, out.get('id'), 'new lead id returned');
        Lead ld = [
            SELECT FirstName, LastName, Company, Status, LeadSource, Email, AnnualRevenue
            FROM Lead WHERE Id = :(Id) out.get('id')
        ];
        System.assertEquals('Dana', ld.FirstName, 'first name set');
        System.assertEquals('Whitfield', ld.LastName, 'last name set');
        System.assertEquals('Aperture Capital', ld.Company, 'company set');
        System.assertEquals('Working', ld.Status, 'status set');
        System.assertEquals('Referral', ld.LeadSource, 'lead source set');
        System.assertEquals('dana@aperture.example.com', ld.Email, 'email set');
        System.assertEquals(250000, ld.AnnualRevenue, 'annual revenue set');
    }

    @IsTest
    static void createsLeadWithDefaults() {
        // Only the two required fields — Status should default to 'New'.
        setupRequest('{"action":"lead","lastName":"Soloman","company":"Bridge Partners"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'minimal lead should 200');
        Map<String, Object> out = parseBody();
        System.assertEquals(true, out.get('success'), 'success flag');
        Lead ld = [SELECT LastName, Company, Status FROM Lead WHERE Id = :(Id) out.get('id')];
        System.assertEquals('Soloman', ld.LastName, 'last name set');
        System.assertEquals('Bridge Partners', ld.Company, 'company set');
        System.assertEquals('New', ld.Status, 'status defaults to New');
    }

    @IsTest
    static void rejectsLeadWithoutLastName() {
        setupRequest('{"action":"lead","firstName":"Nameless","company":"Acme"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'lead without last name should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsLeadWithoutCompany() {
        setupRequest('{"action":"lead","lastName":"Orphan"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'lead without company should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void updatesLead() {
        Lead ld = new Lead(FirstName = 'Old', LastName = 'Name', Company = 'Old Co', Status = 'New');
        insert ld;
        setupRequest('{"action":"update","sobjectType":"Lead","recordId":"' + ld.Id + '"'
            + ',"firstName":"New","lastName":"Name","company":"New Co","status":"Qualified"'
            + ',"leadSource":"Partner","email":"new@newco.example.com","annualRevenue":500000}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'update lead should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
        Lead updated = [
            SELECT FirstName, Company, Status, LeadSource, Email, AnnualRevenue
            FROM Lead WHERE Id = :ld.Id
        ];
        System.assertEquals('New', updated.FirstName, 'first name updated');
        System.assertEquals('New Co', updated.Company, 'company updated');
        System.assertEquals('Qualified', updated.Status, 'status updated');
        System.assertEquals('Partner', updated.LeadSource, 'lead source updated');
        System.assertEquals('new@newco.example.com', updated.Email, 'email updated');
        System.assertEquals(500000, updated.AnnualRevenue, 'annual revenue updated');
    }

    /** A minimal active standard-user for owner-reassignment assertions. */
    private static User buildTestUser(String uname) {
        Profile p = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        return new User(
            FirstName = 'Crm', LastName = 'Owner', Email = 'crmwrite.owner@example.com.invalid',
            Username = uname, Alias = 'crmown', ProfileId = p.Id,
            TimeZoneSidKey = 'America/Los_Angeles', LocaleSidKey = 'en_US',
            EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US', IsActive = true
        );
    }

    @IsTest
    static void deletesTask() {
        Task t = new Task(Subject = 'Doomed task', Status = 'Not Started', Priority = 'Normal');
        insert t;
        setupRequest('{"action":"delete","sobjectType":"Task","recordId":"' + t.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'delete task should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
        System.assertEquals(0, [SELECT COUNT() FROM Task WHERE Id = :t.Id], 'task deleted');
    }

    @IsTest
    static void deletesEvent() {
        Event ev = new Event(Subject = 'Doomed event', ActivityDateTime = Datetime.now(), DurationInMinutes = 30);
        insert ev;
        setupRequest('{"action":"delete","sobjectType":"Event","recordId":"' + ev.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'delete event should 200');
        System.assertEquals(true, parseBody().get('success'), 'success flag');
        System.assertEquals(0, [SELECT COUNT() FROM Event WHERE Id = :ev.Id], 'event deleted');
    }

    @IsTest
    static void rejectsDeleteWithoutRecordId() {
        setupRequest('{"action":"delete","sobjectType":"Task"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'delete without recordId should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
    }

    @IsTest
    static void rejectsDeleteWhenIdTypeMismatches() {
        // A real Task Id declared as an Event — must 400, not surface a 500.
        Task t = new Task(Subject = 'x', Status = 'Not Started', Priority = 'Normal');
        insert t;
        setupRequest('{"action":"delete","sobjectType":"Event","recordId":"' + t.Id + '"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(400, RestContext.response.statusCode, 'delete Id/type mismatch should 400');
        System.assertEquals(false, parseBody().get('success'), 'success false');
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE Id = :t.Id], 'task not deleted');
    }

    // ---- Opportunity (cross-sell grid) ------------------------------------

    @IsTest
    static void createsOpportunity() {
        Account a = new Account(Name = 'Grid Test Co');
        insert a;
        setupRequest('{"action":"opportunity","accountId":"' + a.Id + '","name":"Grid Test Co — Business Line of Credit"'
            + ',"amount":12500,"closeDate":"2026-12-31","leadSource":"Cross-sell grid","description":"Held away at Chase"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'create opportunity should 200');
        Map<String, Object> out = parseBody();
        Opportunity o = [
            SELECT AccountId, Name, StageName, Amount, CloseDate, LeadSource, Description
            FROM Opportunity WHERE Id = :(Id) out.get('id')
        ];
        System.assertEquals(a.Id, o.AccountId, 'linked to account');
        System.assertEquals('Prospecting', o.StageName, 'default stage');
        System.assertEquals(12500, o.Amount, 'amount set');
        System.assertEquals(Date.newInstance(2026, 12, 31), o.CloseDate, 'close date set');
        System.assertEquals('Cross-sell grid', o.LeadSource, 'lead source set');
    }

    @IsTest
    static void separateGridDraftsResolveToSameOpenOpportunity() {
        Account household = new Account(Name='Grid Household');
        insert household;
        Map<String,Object> proposal = new Map<String,Object>{
            'action'=>'opportunity','accountId'=>household.Id,'ownerId'=>UserInfo.getUserId(),
            'name'=>'Managed Account — Grid Household','amount'=>1250,'leadSource'=>'Cross-sell grid',
            'requestId'=>'b725b358-7146-4849-8aab-5d91c106a000'
        };
        setupRequest(JSON.serialize(proposal)); CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode);
        Object original = parseBody().get('id');
        proposal.put('requestId','b725b358-7146-4849-8aab-5d91c106a001');
        setupRequest(JSON.serialize(proposal)); CrmWriteRest.write();
        System.assertEquals(original, parseBody().get('id'));
        System.assertEquals(1, [SELECT COUNT() FROM Opportunity WHERE AccountId = :household.Id]);
    }

    @IsTest
    static void opportunityDefaultsCloseDate() {
        Account a = new Account(Name = 'Grid Default Co');
        insert a;
        setupRequest('{"action":"opportunity","accountId":"' + a.Id + '","name":"Default close"}');
        CrmWriteRest.write();
        Opportunity o = [SELECT CloseDate FROM Opportunity WHERE Id = :(Id) parseBody().get('id')];
        System.assertEquals(Date.today().addDays(60), o.CloseDate, 'defaults to today + 60');
    }

    @IsTest
    static void opportunityRequiresAccountAndName() {
        setupRequest('{"action":"opportunity","name":"No account"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'missing account → 400');
        setupRequest('{"action":"opportunity","accountId":"' + UserInfo.getUserId() + '","name":"Wrong type"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'non-account id → 400');
        setupRequest('{"action":"opportunity","accountId":"001000000000000AAA"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'missing name → 400');
    }

    @IsTest
    static void createsMeetingNote() {
        Account a = new Account(Name = 'Test Treasury Client');
        insert a;
        setupRequest('{"action":"meetingNote","accountId":"' + a.Id + '","subject":"Call summary","description":"Pricing pushback","eventDate":"2026-11-15"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'meeting note should 200');
        Meeting_Note__c n = [SELECT Title__c, Notes__c, Date__c FROM Meeting_Note__c WHERE Account__c = :a.Id];
        System.assertEquals('Call summary', n.Title__c, 'title');
        System.assertEquals('Pricing pushback', n.Notes__c, 'notes');
        System.assertEquals(Date.newInstance(2026, 11, 15), n.Date__c, 'date');
    }

    @IsTest
    static void meetingNoteRequiresAccountAndTitle() {
        setupRequest('{"action":"meetingNote","subject":"No account"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'missing account should 400');
        Account a = new Account(Name = 'Test Treasury Client');
        insert a;
        setupRequest('{"action":"meetingNote","accountId":"' + a.Id + '"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'missing title should 400');
    }

    @IsTest
    static void noteRequiresAccountAndTitle() {
        setupRequest('{"action":"note","subject":"No account"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'missing account should 400');
        Account a = new Account(Name = 'Test Treasury Client');
        insert a;
        setupRequest('{"action":"note","accountId":"' + a.Id + '"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'missing title should 400');
        System.assertEquals(0, [SELECT COUNT() FROM ContentVersion], 'no note on a rejected request');
    }

    @IsTest
    static void noteCreatesLinkedContentNote() {
        Account a = new Account(Name = 'Test Treasury Client');
        insert a;
        String rid = '8b0d3c3e-6f1e-4b8a-9c2d-1a2b3c4d5e6f';
        setupRequest('{"action":"note","requestId":"' + rid + '","accountId":"' + a.Id + '","subject":"Call summary — Treasury review","description":"Pricing pushback","eventDate":"2026-11-15"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'note should 200');
        Id docId = (Id) parseBody().get('id');
        System.assertEquals(ContentDocument.SObjectType, docId.getSObjectType(), 'returns the ContentDocument (ContentNote) id');
        ContentNote n = [SELECT Title, FileType FROM ContentNote WHERE Id = :docId];
        System.assertEquals('Call summary — Treasury review', n.Title, 'title');
        System.assertEquals('SNOTE', n.FileType, 'stored as a note');
        ContentVersion cv = [SELECT External_ID__c, ContentModifiedDate FROM ContentVersion WHERE ContentDocumentId = :docId AND IsLatest = true];
        System.assertEquals('note:' + rid, cv.External_ID__c, 'request id marker');
        System.assertEquals(Date.newInstance(2026, 11, 15), cv.ContentModifiedDate.dateGmt(), 'eventDate carried as the note date');
        ContentDocumentLink l = [SELECT ShareType, Visibility FROM ContentDocumentLink WHERE ContentDocumentId = :docId AND LinkedEntityId = :a.Id];
        System.assertEquals('V', l.ShareType, 'viewer share');
        System.assertEquals('AllUsers', l.Visibility, 'visibility');
        System.assertEquals(0, [SELECT COUNT() FROM Meeting_Note__c], 'note action does not write Meeting_Note__c');
    }

    @IsTest
    static void noteBodyEscaping() {
        Account a = new Account(Name = 'Test Treasury Client');
        insert a;
        setupRequest(JSON.serialize(new Map<String, Object>{
            'action' => 'note', 'accountId' => a.Id, 'subject' => 'Escaping',
            'description' => 'Fees < 5% & rates > 2% "x" it\'s\nLine two\r\nLine three'
        }));
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'note should 200');
        Id docId = (Id) parseBody().get('id');
        ContentNote n = [SELECT Content FROM ContentNote WHERE Id = :docId];
        System.assertEquals('Fees &lt; 5% &amp; rates &gt; 2% &quot;x&quot; it&#39;s<br>Line two<br>Line three', n.Content.toString(), 'HTML-escaped body with <br> line breaks');
    }

    @IsTest
    static void updatesKyc() {
        Account a = new Account(Name = 'Test Treasury Client', FinServ__KYCStatus__c = 'Expired');
        insert a;
        setupRequest('{"action":"kyc","accountId":"' + a.Id + '","status":"Required","description":"PEP refresh; beneficial ownership"}');
        Test.startTest();
        CrmWriteRest.write();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode, 'kyc should 200');
        Account after = [SELECT FinServ__KYCStatus__c, KYC_Summary__c FROM Account WHERE Id = :a.Id];
        System.assertEquals('Required', after.FinServ__KYCStatus__c, 'status');
        System.assertEquals('PEP refresh; beneficial ownership', after.KYC_Summary__c, 'summary');
    }

    @IsTest
    static void kycRejectsNonAccountAndEmptyBody() {
        Task t = new Task(Subject = 'Not an account');
        insert t;
        setupRequest('{"action":"kyc","accountId":"' + t.Id + '","status":"Required"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'non-account id should 400');
        Account a = new Account(Name = 'Test Treasury Client');
        insert a;
        setupRequest('{"action":"kyc","accountId":"' + a.Id + '"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'no fields should 400');
    }

    @IsTest
    static void taskAcceptsType() {
        setupRequest('{"action":"task","subject":"Email: revised pricing","type":"Email","status":"Completed"}');
        CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode, 'task should 200');
        Task t = [SELECT Type, Status FROM Task WHERE Subject = 'Email: revised pricing'];
        System.assertEquals('Email', t.Type, 'type');
        System.assertEquals('Completed', t.Status, 'status');
    }

    // ---- route / caseComment ----

    private static void ensureQueue(String devName) {
        if ([SELECT COUNT() FROM QueueSobject WHERE SobjectType = 'Case' AND Queue.Type = 'Queue' AND Queue.DeveloperName = :devName] > 0) { return; }
        // Setup objects (Group/QueueSobject) can't mix with non-setup DML in one transaction without runAs.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            List<Group> existing = [SELECT Id FROM Group WHERE Type = 'Queue' AND DeveloperName = :devName LIMIT 1];
            Group g = existing.isEmpty() ? new Group(Name = devName, DeveloperName = devName, Type = 'Queue') : existing[0];
            if (existing.isEmpty()) { insert g; }
            insert new QueueSobject(QueueId = g.Id, SobjectType = 'Case');
        }
    }

    private static Id queueId(String devName) {
        return [SELECT QueueId FROM QueueSobject WHERE SobjectType = 'Case' AND Queue.DeveloperName = :devName LIMIT 1].QueueId;
    }

    private static EmailMessage incomingEmail(Id acctId) {
        EmailMessage em = new EmailMessage(
            Incoming = true, Status = '0', RelatedToId = acctId, Subject = 'Charge I do not recognize',
            TextBody = 'I do not recognize a charge.', FromAddress = 'client@example.com', ToAddress = 'service@example.com'
        );
        insert em;
        return em;
    }

    private static Map<String, Object> routeBody(Id acctId, Id emailId, String queue) {
        return new Map<String, Object>{
            'action' => 'route', 'subject' => 'Card dispute', 'description' => 'Client reports an unknown charge.',
            'accountId' => acctId, 'sourceId' => emailId, 'queue' => queue, 'priority' => 'High',
            'ownerId' => UserInfo.getUserId(), 'followUpSubject' => 'Follow up with client', 'dueDate' => '2026-12-01'
        };
    }

    @IsTest
    static void routesEmailToQueueAndIsIdempotent() {
        ensureQueue('FINS_Back_Office');
        Account a = new Account(Name = 'Route Client');
        insert a;
        Case prior = new Case(Subject = 'Open dispute', AccountId = a.Id);
        insert prior;
        EmailMessage em = incomingEmail(a.Id);
        Map<String, Object> body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('parentId', prior.Id);
        body.put('reason', 'Fraud Concern');
        body.put('recordType', 'FINS_Retail_Banking_Starter_Transaction_Dispute');
        setupRequest(JSON.serialize(body));
        CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode, 'route should 200');
        Id caseId = (Id) parseBody().get('id');
        Case c = [SELECT OwnerId, ParentId, SourceId, Priority, Origin, Reason, AccountId, RecordTypeId, SuppliedEmail FROM Case WHERE Id = :caseId];
        System.assertEquals(queueId('FINS_Back_Office'), c.OwnerId, 'owned by queue');
        System.assertEquals(prior.Id, c.ParentId, 'linked to prior case');
        System.assertEquals(em.Id, c.SourceId, 'source email');
        System.assertEquals('High', c.Priority, 'priority');
        System.assertEquals('Email', c.Origin, 'origin');
        System.assertEquals('Fraud Concern', c.Reason, 'reason');
        System.assertEquals(a.Id, c.AccountId, 'account');
        System.assertEquals(
            Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName().get('FINS_Retail_Banking_Starter_Transaction_Dispute').getRecordTypeId(),
            c.RecordTypeId, 'record type');
        System.assertEquals('client@example.com', c.SuppliedEmail, 'supplied email');
        List<Task> tasks = [SELECT OwnerId, Subject, Priority, ActivityDate FROM Task WHERE WhatId = :caseId];
        System.assertEquals(1, tasks.size(), 'follow-up task');
        System.assertEquals(UserInfo.getUserId(), tasks[0].OwnerId, 'task owner');
        System.assertEquals('Follow up with client', tasks[0].Subject, 'task subject');
        System.assertEquals(Date.newInstance(2026, 12, 1), tasks[0].ActivityDate, 'task due date');
        // A repeat (no requestId, new click) returns the same case and creates nothing more.
        setupRequest(JSON.serialize(body));
        CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode, 'repeat should 200');
        System.assertEquals(caseId, (Id) parseBody().get('id'), 'same case returned');
        System.assertEquals(1, [SELECT COUNT() FROM Case WHERE SourceId = :em.Id], 'one routed case');
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE WhatId = :caseId], 'one task');
    }

    @IsTest
    static void routesATextRequestInPlace() {
        ensureQueue('FINS_Back_Office');
        Account a = new Account(Name = 'Route Client');
        Account other = new Account(Name = 'Other Client');
        insert new List<Account>{ a, other };
        Case sms = new Case(AccountId = a.Id, Origin = 'SMS', Status = 'New', Subject = 'My debit card is missing',
            Description = 'I can\'t find my debit card.');
        insert sms;
        Map<String, Object> body = routeBody(a.Id, sms.Id, 'FINS_Back_Office');
        body.put('subject', 'Lost or stolen card · My debit card is missing');
        body.put('description', 'Client cannot find the card.');
        setupRequest(JSON.serialize(body));
        CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode, 'route should 200');
        System.assertEquals(sms.Id, (Id) parseBody().get('id'), 'the request case itself is routed');
        Case c = [SELECT OwnerId, Status, Priority, Origin, Subject, Description FROM Case WHERE Id = :sms.Id];
        System.assertEquals(queueId('FINS_Back_Office'), c.OwnerId, 'moved to the queue');
        System.assertEquals('Working', c.Status, 'out of New, so it leaves the inbox');
        System.assertEquals('High', c.Priority, 'priority');
        System.assertEquals('SMS', c.Origin, 'keeps its channel');
        System.assertEquals('Lost or stolen card · My debit card is missing', c.Subject, 'triage subject');
        System.assert(c.Description.startsWith('I can\'t find my debit card.'), 'keeps the client\'s words');
        System.assert(c.Description.contains('Client cannot find the card.'), 'adds the triage notes');
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE WhatId = :sms.Id], 'follow-up task');
        System.assertEquals(1, [SELECT COUNT() FROM Case WHERE AccountId = :a.Id], 'no second case');
        // A repeat returns the same case and adds nothing.
        setupRequest(JSON.serialize(body));
        CrmWriteRest.write();
        System.assertEquals(sms.Id, (Id) parseBody().get('id'), 'same case returned');
        System.assertEquals(1, [SELECT COUNT() FROM Task WHERE WhatId = :sms.Id], 'still one task');
        // A request on another account, or a non text/chat case, is refused.
        setupRequest(JSON.serialize(routeBody(other.Id, sms.Id, 'FINS_Back_Office'))); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'request belongs to another account');
        Case web = new Case(AccountId = a.Id, Origin = 'Web', Status = 'New', Subject = 'Web');
        insert web;
        setupRequest(JSON.serialize(routeBody(a.Id, web.Id, 'FINS_Back_Office'))); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'only text or chat requests');
    }

    @IsTest
    static void routeWritesTheStepPlan() {
        ensureQueue('FINS_Back_Office');
        Account a = new Account(Name = 'Route Client');
        insert a;
        Case sms = new Case(AccountId = a.Id, Origin = 'SMS', Status = 'New', Subject = 'My debit card is missing');
        insert sms;
        Map<String, Object> body = routeBody(a.Id, sms.Id, 'FINS_Back_Office');
        body.put('recordType', 'FINS_Retail_Banking_Starter_Lost_Stolen_Card');
        body.put('reason', 'Lost Card');
        body.put('caseType', 'Product Support');
        body.put('steps', new List<Object>{
            new Map<String, Object>{ 'subject' => 'Block the card', 'priority' => 'High', 'dueDate' => '2026-12-02' },
            new Map<String, Object>{ 'subject' => 'Order a replacement card' }
        });
        setupRequest(JSON.serialize(body));
        CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode, 'route should 200');
        Case c = [SELECT Reason, Type, RecordType.DeveloperName FROM Case WHERE Id = :sms.Id];
        System.assertEquals('Lost Card', c.Reason, 'reason');
        System.assertEquals('Product Support', c.Type, 'type');
        System.assertEquals('FINS_Retail_Banking_Starter_Lost_Stolen_Card', c.RecordType.DeveloperName, 'record type');
        List<Task> tasks = [SELECT Subject, Priority, ActivityDate, OwnerId FROM Task WHERE WhatId = :sms.Id ORDER BY Subject];
        System.assertEquals(2, tasks.size(), 'one task per step, no extra follow-up');
        System.assertEquals('Block the card', tasks[0].Subject, 'first step');
        System.assertEquals('High', tasks[0].Priority, 'step priority');
        System.assertEquals(Date.newInstance(2026, 12, 2), tasks[0].ActivityDate, 'step due date');
        System.assertEquals(Date.newInstance(2026, 12, 1), tasks[1].ActivityDate, 'falls back to the route due date');
        System.assertEquals(UserInfo.getUserId(), tasks[1].OwnerId, 'banker owns the steps');

        Case sms2 = new Case(AccountId = a.Id, Origin = 'SMS', Status = 'New', Subject = 'Second');
        insert sms2;
        body = routeBody(a.Id, sms2.Id, 'FINS_Back_Office');
        body.put('steps', new List<Object>{ new Map<String, Object>{ 'subject' => '' } });
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'blank step');
        body.put('steps', new List<Object>{ new Map<String, Object>{ 'subject' => 'x', 'priority' => 'Urgent' } });
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'bad step priority');
        body.remove('steps');
        body.put('caseType', 'Bogus');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'bad case type');
        System.assertEquals('New', [SELECT Status FROM Case WHERE Id = :sms2.Id].Status, 'nothing written');
    }

    @IsTest
    static void routeRejectsBadInput() {
        ensureQueue('FINS_Back_Office');
        Account a = new Account(Name = 'Route Client');
        Account other = new Account(Name = 'Other Client');
        insert new List<Account>{ a, other };
        EmailMessage em = incomingEmail(a.Id);
        Case otherCase = new Case(Subject = 'Other account case', AccountId = other.Id);
        insert otherCase;

        Map<String, Object> body = routeBody(a.Id, em.Id, 'SDO_Service_Turbine');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'queue outside allowlist');

        body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('priority', 'Urgent');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'priority outside picklist');

        body = routeBody(other.Id, em.Id, 'FINS_Back_Office');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'email belongs to another account');

        body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('parentId', otherCase.Id);
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'parent on another account');

        body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('recordType', 'Not_Allowed');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'record type outside allowlist');

        body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('reason', 'Bogus');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'reason outside allowlist');

        body = routeBody(a.Id, a.Id, 'FINS_Back_Office');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'sourceId must be an email');

        body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('dueDate', 'next week');
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'unparseable due date');

        body = routeBody(a.Id, em.Id, 'FINS_Back_Office');
        body.put('ownerId', a.Id);
        setupRequest(JSON.serialize(body)); CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'owner must be a user');

        System.assertEquals(0, [SELECT COUNT() FROM Case WHERE SourceId = :em.Id], 'nothing written');
    }

    @IsTest
    static void createsCaseComment() {
        Case c = new Case(Subject = 'Comment target');
        insert c;
        setupRequest('{"action":"caseComment","recordId":"' + c.Id + '","description":"Payment change reviewed."}');
        CrmWriteRest.write();
        System.assertEquals(200, RestContext.response.statusCode, 'comment should 200');
        List<CaseComment> comments = [SELECT CommentBody, IsPublished FROM CaseComment WHERE ParentId = :c.Id];
        System.assertEquals(1, comments.size(), 'one comment');
        System.assertEquals('Payment change reviewed.', comments[0].CommentBody, 'body');
        System.assertEquals(false, comments[0].IsPublished, 'internal comment');
    }

    @IsTest
    static void caseCommentRejectsNonCaseAndBlank() {
        Account a = new Account(Name = 'Not a case');
        insert a;
        setupRequest('{"action":"caseComment","recordId":"' + a.Id + '","description":"Text"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'account id should 400');
        Case c = new Case(Subject = 'Comment target');
        insert c;
        setupRequest('{"action":"caseComment","recordId":"' + c.Id + '","description":"  "}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'blank comment should 400');
        System.assertEquals(0, [SELECT COUNT() FROM CaseComment WHERE ParentId = :c.Id], 'nothing written');
        Case gone = new Case(Subject = 'Deleted target');
        insert gone;
        delete gone;
        setupRequest('{"action":"caseComment","recordId":"' + gone.Id + '","description":"Text"}');
        CrmWriteRest.write();
        System.assertEquals(400, RestContext.response.statusCode, 'inaccessible case should 400');
    }
}
