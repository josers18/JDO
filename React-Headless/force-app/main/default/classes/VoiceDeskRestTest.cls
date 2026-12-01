@IsTest
private class VoiceDeskRestTest {
    static Map<String, Object> callState() {
        RestContext.request = new RestRequest();
        RestContext.response = new RestResponse();
        VoiceDeskRest.state();
        return (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
    }

    @IsTest
    static void stateWithoutWork() {
        Map<String, Object> out = callState();
        System.assertEquals(200, RestContext.response.statusCode);
        System.assertEquals(null, out.get('work'));
        System.assertEquals(0, ((List<Object>) out.get('lines')).size());
    }

    @IsTest
    static void stateConsoleAliveAfterHeartbeat() {
        System.assertEquals(false, callState().get('consoleAlive'));
        VoiceDeskBridgeController.heartbeat();
        System.assertEquals(true, callState().get('consoleAlive'));
    }

    @IsTest
    static void answerPublishes() {
        RestContext.request = new RestRequest();
        RestContext.response = new RestResponse();
        Test.startTest();
        VoiceDeskRest.answer();
        Test.stopTest();
        System.assertEquals(200, RestContext.response.statusCode);
    }

    static Id makeCall() {
        VoiceCall vc = new VoiceCall(
            VendorType = 'ContactCenter',
            CallType = 'Inbound',
            FromPhoneNumber = '+15555550100',
            ToPhoneNumber = '+15555550101',
            CallStartDateTime = System.now(),
            CallEndDateTime = System.now().addMinutes(1)
        );
        insert vc;
        return vc.Id;
    }

    // AgentWork fields are read-only for DML, but JSON deserialization can populate them.
    static AgentWork fakeWork(String status, Id callId) {
        return (AgentWork) JSON.deserialize(JSON.serialize(new Map<String, Object>{ 'Status' => status, 'WorkItemId' => callId }), AgentWork.class);
    }

    static void addLine(String eventId, Id callId, Long at) {
        insert new Voice_Transcript_Line__c(Event_Id__c = eventId, Voice_Call__c = callId, Role__c = 'EndUser', Line_Text__c = 'line ' + at, Spoken_At__c = at);
    }

    @IsTest
    static void stateReturnsLinesAfterCursor() {
        Id callId = makeCall();
        Id otherCallId = makeCall();
        addLine('e3', callId, 3000);
        addLine('e1', callId, 1000);
        addLine('e2', callId, 2000);
        addLine('x1', otherCallId, 2500);
        VoiceDeskRest.testWork = fakeWork('Opened', callId);
        RestContext.request = new RestRequest();
        RestContext.request.params.put('after', '1500');
        RestContext.response = new RestResponse();
        VoiceDeskRest.state();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        List<Object> lines = (List<Object>) out.get('lines');
        System.assertEquals(2, lines.size());
        System.assertEquals(2000, ((Map<String, Object>) lines[0]).get('at'));
        System.assertEquals(3000, ((Map<String, Object>) lines[1]).get('at'));
        System.assertEquals(false, out.get('ended'));
        System.assertEquals(String.valueOf(callId), (String) ((Map<String, Object>) out.get('work')).get('voiceCallId'));
    }

    @IsTest
    static void stateEndedForClosedWork() {
        Id callId = makeCall();
        addLine('e1', callId, 1000);
        VoiceDeskRest.testWork = fakeWork('Closed', callId);
        Map<String, Object> out = callState();
        System.assertEquals(true, out.get('ended'));
        System.assertEquals('Closed', ((Map<String, Object>) out.get('work')).get('status'));
        System.assertEquals(1, ((List<Object>) out.get('lines')).size());
    }

    @IsTest
    static void openedWorkIsStaleOnlyLongAfterCallEnds() {
        AgentWork opened = fakeWork('Opened', null);
        System.assertEquals(true, VoiceDeskRest.isStale(opened, System.now().addMinutes(-11)));
        System.assertEquals(false, VoiceDeskRest.isStale(opened, System.now().addMinutes(-2)));
        System.assertEquals(false, VoiceDeskRest.isStale(opened, null));
        System.assertEquals(false, VoiceDeskRest.isStale(fakeWork('Assigned', null), System.now().addMinutes(-11)));
    }

    @IsTest
    static void callerMatchesAccountPhoneAndOpenCase() {
        Account acct = new Account(Name = 'Caller Test Co', Phone = '(555) 555-0100');
        insert acct;
        Case c = new Case(AccountId = acct.Id, Subject = 'Open question', Status = 'New');
        insert c;
        Id callId = makeCall();
        Test.setFixedSearchResults(new List<Id>{ acct.Id });
        Map<String, Object> caller = VoiceDeskRest.callerFor(callId);
        System.assertEquals(String.valueOf(acct.Id), String.valueOf(caller.get('accountId')));
        System.assertEquals('Caller Test Co', caller.get('name'));
        System.assertEquals([SELECT CaseNumber FROM Case WHERE Id = :c.Id].CaseNumber, caller.get('caseNumber'));
    }

    @IsTest
    static void callerNullWhenNoMatch() {
        Id callId = makeCall();
        Test.setFixedSearchResults(new List<Id>());
        System.assertEquals(null, VoiceDeskRest.callerFor(callId));
    }
}
