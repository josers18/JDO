@IsTest
private class AgentMemoryTest {

    private static final String CUSTOMER = '001000000000001AAA';
    private static final String BEACON = 'https://beacon.example.test';

    // Answers the a360 exchange, then Beacon calls by path. entriesFailures makes the first N entries calls fail (a conversation that does not exist yet).
    private class BeaconMock implements HttpCalloutMock {
        Integer a360Status = 200;
        Integer contextStatus = 200;
        String contextBody = '{"userContext":[{"sourceType":"summary","entry":"Prefers email."},{"sourceType":"pack","status":"OK","need":"risk","value":3}]}';
        Integer entriesFailures = 0;
        Integer memoryStatus = 200;
        String memoryBody = '{"memories":[],"totalCount":0}';
        List<String> paths = new List<String>();
        String contextRequestBody;

        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            String url = req.getEndpoint();
            res.setStatusCode(200);
            res.setBody('{}');
            if (url.endsWith('/services/a360/token')) {
                res.setStatusCode(a360Status);
                res.setBody('{"access_token":"a360-test-token","instance_url":"' + BEACON.removeStart('https://') + '"}');
            } else if (url.endsWith('/api/v1/agentic/context')) {
                paths.add('context');
                contextRequestBody = req.getBody();
                res.setStatusCode(contextStatus);
                res.setBody(contextBody);
            } else if (url.contains('/api/v1/agentic/memory?')) {
                paths.add('memory');
                res.setStatusCode(memoryStatus);
                res.setBody(memoryBody);
            } else if (url.endsWith('/entries')) {
                paths.add('entries');
                if (entriesFailures > 0) {
                    entriesFailures--;
                    res.setStatusCode(404);
                }
            } else {
                paths.add(url.substringAfter('/api/v1/agentic'));
            }
            return res;
        }
    }

    private static BeaconMock arm() {
        AgentMemoryClient.testCoreToken = 'core-test-token';
        BeaconMock mock = new BeaconMock();
        Test.setMock(HttpCalloutMock.class, mock);
        return mock;
    }

    private static AgentMemoryContext.Request ctxRequest(String pack) {
        AgentMemoryContext.Request req = new AgentMemoryContext.Request();
        req.individualId = CUSTOMER;
        req.contextPack = pack;
        return req;
    }

    private static AgentMemoryRecordNote.Request noteRequest(String conversationId, String text) {
        AgentMemoryRecordNote.Request req = new AgentMemoryRecordNote.Request();
        req.individualId = CUSTOMER;
        req.conversationId = conversationId;
        req.noteText = text;
        return req;
    }

    @IsTest
    static void contextReturnsTextAndConversationId() {
        arm();
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(true, out[0].hasContext);
        System.assertEquals('OK', out[0].status);
        System.assert(out[0].contextText.contains('summary: Prefers email.'));
        System.assert(out[0].contextText.contains('pack: '));
        System.assert(out[0].conversationId.startsWith('afd-'));
    }

    @IsTest
    static void contextIncludesRecordedNotes() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[]}';
        mock.memoryBody = '{"memories":[{"memoryId":"m1","content":"Heading to Lisbon January 10 to 24.","metadata":{"created_date":"2026-12-28T10:00:00.000Z"}}],"totalCount":1}';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals('OK', out[0].status);
        System.assertEquals(true, out[0].hasContext);
        System.assert(out[0].contextText.contains('Recorded notes:'), out[0].contextText);
        System.assert(out[0].contextText.contains('Lisbon'), out[0].contextText);
    }

    @IsTest
    static void contextEmptyWhenNeitherSourceHasText() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[]}';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals('EMPTY', out[0].status);
        System.assertEquals(false, out[0].hasContext);
    }

    @IsTest
    static void contextOkWhenNotesReadFails() {
        BeaconMock mock = arm();
        mock.memoryStatus = 500;
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals('OK', out[0].status);
        System.assert(out[0].contextText.contains('summary: Prefers email.'), out[0].contextText);
        System.assert(!out[0].contextText.contains('Recorded notes:'), out[0].contextText);
    }

    @IsTest
    static void contextForNamedPackSendsPack() {
        BeaconMock mock = arm();
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest('Wealth_Risk_Signal') });
        Test.stopTest();
        System.assertEquals(true, out[0].hasContext);
        System.assertEquals(new List<String>{ 'context' }, mock.paths);
    }

    @IsTest
    static void contextForNamedPackSendsAccountId() {
        BeaconMock mock = arm();
        Test.startTest();
        AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest('Service_Case_Context') });
        Test.stopTest();
        Map<String, Object> sent = (Map<String, Object>) JSON.deserializeUntyped(mock.contextRequestBody);
        System.assertEquals('Service_Case_Context', sent.get('context_pack'));
        System.assertEquals(CUSTOMER, ((Map<String, Object>) sent.get('params')).get('account_id'));
    }

    @IsTest
    static void packParamsOnlyForAccountIds() {
        System.assertEquals(new Map<String, Object>{ 'account_id' => '001am00000qvjsGAAQ' }, AgentMemoryContext.packParams(' 001am00000qvjsGAAQ '));
        System.assert(AgentMemoryContext.packParams('0PK000000000999').isEmpty());
        System.assert(AgentMemoryContext.packParams(null).isEmpty());
    }

    @IsTest
    static void contextRejectsUnsafePackName() {
        BeaconMock mock = arm();
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest('x/../y') });
        Test.stopTest();
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('INVALID_INPUT', out[0].status);
        System.assertEquals(null, out[0].conversationId);
        System.assert(mock.paths.isEmpty());
    }

    @IsTest
    static void contextWithNoItemsSaysSo() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[]}';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('EMPTY', out[0].status);
        System.assert(out[0].contextText.contains('no context'));
        System.assertNotEquals(null, out[0].conversationId);
    }

    // What Agent Memory returned live for 001am00002KsmfqAAB: a customer it has no memory for.
    @IsTest
    static void contextUnknownCustomerShapeIsEmptyNotAnOutage() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[{"sourceType":"conversationSummary","status":"SUCCESS"},{"sourceType":"preferences","status":"FAILED"},{"sourceType":"facts","status":"FAILED"}]}';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('EMPTY', out[0].status);
        System.assert(out[0].contextText.contains('no context'));
        System.assert(!out[0].contextText.contains('unavailable'));
        System.assertNotEquals(null, out[0].conversationId);
    }

    @IsTest
    static void contextFailedSummaryWithNoTextIsAnOutageNotEmpty() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[{"sourceType":"conversationSummary","status":"FAILED"},{"sourceType":"preferences","status":"FAILED"}]}';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('UNAVAILABLE', out[0].status);
        System.assert(out[0].contextText.contains('unavailable'));
        System.assert(!out[0].contextText.contains('no context'));
        System.assertEquals(null, out[0].conversationId);
    }

    @IsTest
    static void contextPartialFailureKeepsTextAndFlagsMissingPart() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[{"sourceType":"conversationSummary","status":"FAILED"},{"sourceType":"preferences","status":"SUCCESS","entry":"Prefers email."}]}';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(true, out[0].hasContext);
        System.assertEquals('OK', out[0].status);
        System.assert(out[0].contextText.contains('preferences: Prefers email.'));
        System.assert(out[0].contextText.contains('could not load conversationSummary'));
        System.assertNotEquals(null, out[0].conversationId);
    }

    @IsTest
    static void contextFailureIsGenericAndLeaksNothing() {
        BeaconMock mock = arm();
        mock.a360Status = 400;
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('UNAVAILABLE', out[0].status);
        System.assert(out[0].contextText.contains('unavailable'));
        System.assert(!out[0].contextText.contains('no context'));
        System.assert(!out[0].contextText.contains('a360'));
        System.assertEquals(null, out[0].conversationId);
    }

    @IsTest
    static void contextBeaconErrorIsGeneric() {
        BeaconMock mock = arm();
        mock.contextStatus = 500;
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ ctxRequest(null) });
        Test.stopTest();
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('UNAVAILABLE', out[0].status);
        System.assertEquals(null, out[0].conversationId);
    }

    // A later load in the same session passes the first id back; it must be sent and returned unchanged.
    @IsTest
    static void contextReusesPassedConversationId() {
        BeaconMock mock = arm();
        AgentMemoryContext.Request req = ctxRequest(null);
        req.conversationId = ' afd-abc123 ';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ req });
        Test.stopTest();
        System.assertEquals('OK', out[0].status);
        System.assertEquals('afd-abc123', out[0].conversationId);
        Map<String, Object> sent = (Map<String, Object>) JSON.deserializeUntyped(mock.contextRequestBody);
        System.assertEquals('afd-abc123', sent.get('conversation_id'));
    }

    @IsTest
    static void contextReusesPassedConversationIdWhenEmpty() {
        BeaconMock mock = arm();
        mock.contextBody = '{"userContext":[]}';
        AgentMemoryContext.Request req = ctxRequest(null);
        req.conversationId = 'afd-abc123';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ req });
        Test.stopTest();
        System.assertEquals('EMPTY', out[0].status);
        System.assertEquals('afd-abc123', out[0].conversationId);
    }

    @IsTest
    static void contextIgnoresUnsafePassedConversationId() {
        BeaconMock mock = arm();
        AgentMemoryContext.Request req = ctxRequest(null);
        req.conversationId = 'bad id/..';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ req });
        Test.stopTest();
        System.assertEquals('OK', out[0].status);
        System.assert(out[0].conversationId.startsWith('afd-'));
        System.assertNotEquals('bad id/..', out[0].conversationId);
        Map<String, Object> sent = (Map<String, Object>) JSON.deserializeUntyped(mock.contextRequestBody);
        System.assertEquals(out[0].conversationId, sent.get('conversation_id'));
    }

    // An outage hands the session's own id back (never a new one), so the agent keeps it; the agent gates notes on status.
    @IsTest
    static void contextOutageWithPassedIdKeepsThePassedId() {
        BeaconMock mock = arm();
        mock.contextStatus = 500;
        AgentMemoryContext.Request req = ctxRequest(null);
        req.conversationId = 'afd-abc123';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ req });
        Test.stopTest();
        System.assertEquals('UNAVAILABLE', out[0].status);
        System.assertEquals(false, out[0].hasContext);
        System.assertEquals('afd-abc123', out[0].conversationId);
    }

    @IsTest
    static void contextTokenFailureWithPassedIdKeepsThePassedId() {
        BeaconMock mock = arm();
        mock.a360Status = 400;
        AgentMemoryContext.Request req = ctxRequest(null);
        req.conversationId = 'afd-abc123';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ req });
        Test.stopTest();
        System.assertEquals('UNAVAILABLE', out[0].status);
        System.assertEquals('afd-abc123', out[0].conversationId);
    }

    @IsTest
    static void contextOutageWithUnsafePassedIdReturnsNoId() {
        BeaconMock mock = arm();
        mock.contextStatus = 500;
        AgentMemoryContext.Request req = ctxRequest(null);
        req.conversationId = 'bad id/..';
        Test.startTest();
        List<AgentMemoryContext.Result> out = AgentMemoryContext.getContext(new List<AgentMemoryContext.Request>{ req });
        Test.stopTest();
        System.assertEquals('UNAVAILABLE', out[0].status);
        System.assertEquals(null, out[0].conversationId);
    }

    @IsTest
    static void formatHandlesOddShapes() {
        System.assertEquals('', AgentMemoryContext.format('[]'));
        System.assertEquals('', AgentMemoryContext.format('{"userContext":"x"}'));
        System.assertEquals('', AgentMemoryContext.format('{"userContext":[1,{"sourceType":"s"}]}'));
        System.assert(AgentMemoryContext.failedSources('[]').isEmpty());
        System.assert(AgentMemoryContext.failedSources('{"userContext":"x"}').isEmpty());
        System.assertEquals(new List<String>{ 'a' }, AgentMemoryContext.failedSources('{"userContext":[1,{"sourceType":"a","status":"failed"},{"sourceType":"b"}]}'));
    }

    @IsTest
    static void noteOnExistingConversationIsOneCall() {
        BeaconMock mock = arm();
        Test.startTest();
        List<AgentMemoryRecordNote.Result> out = AgentMemoryRecordNote.recordNote(new List<AgentMemoryRecordNote.Request>{ noteRequest('afd-abc123', 'Worried about market drop.') });
        Test.stopTest();
        System.assertEquals(true, out[0].recorded);
        System.assertEquals(new List<String>{ 'entries' }, mock.paths);
    }

    @IsTest
    static void noteStartsConversationWhenEntriesFirstFail() {
        BeaconMock mock = arm();
        mock.entriesFailures = 1;
        Test.startTest();
        List<AgentMemoryRecordNote.Result> out = AgentMemoryRecordNote.recordNote(new List<AgentMemoryRecordNote.Request>{ noteRequest('afd-abc123', 'Worried about market drop.') });
        Test.stopTest();
        System.assertEquals(true, out[0].recorded);
        System.assertEquals(5, mock.paths.size());
        System.assertEquals('entries', mock.paths[4]);
    }

    @IsTest
    static void noteFailsWhenEntriesKeepFailing() {
        BeaconMock mock = arm();
        mock.entriesFailures = 2;
        Test.startTest();
        List<AgentMemoryRecordNote.Result> out = AgentMemoryRecordNote.recordNote(new List<AgentMemoryRecordNote.Request>{ noteRequest('afd-abc123', 'Worried.') });
        Test.stopTest();
        System.assertEquals(false, out[0].recorded);
    }

    @IsTest
    static void noteRejectsBadInputWithoutCalling() {
        BeaconMock mock = arm();
        Test.startTest();
        List<AgentMemoryRecordNote.Result> out = AgentMemoryRecordNote.recordNote(new List<AgentMemoryRecordNote.Request>{
            noteRequest('bad id/..', 'text'),
            noteRequest('afd-abc123', '   '),
            noteRequest(null, 'text')
        });
        Test.stopTest();
        System.assertEquals(false, out[0].recorded);
        System.assertEquals(false, out[1].recorded);
        System.assertEquals(false, out[2].recorded);
        System.assert(mock.paths.isEmpty());
    }

    @IsTest
    static void noteTrimsLongText() {
        arm();
        Test.startTest();
        List<AgentMemoryRecordNote.Result> out = AgentMemoryRecordNote.recordNote(new List<AgentMemoryRecordNote.Request>{ noteRequest('afd-abc123', 'a'.repeat(5000)) });
        Test.stopTest();
        System.assertEquals(true, out[0].recorded);
    }

    @IsTest
    static void noteReturnsFalseOnTokenFailure() {
        BeaconMock mock = arm();
        mock.a360Status = 401;
        Test.startTest();
        List<AgentMemoryRecordNote.Result> out = AgentMemoryRecordNote.recordNote(new List<AgentMemoryRecordNote.Request>{ noteRequest('afd-abc123', 'text') });
        Test.stopTest();
        System.assertEquals(false, out[0].recorded);
    }

    @IsTest
    static void clientRejectsUnsafeCustomerId() {
        try {
            AgentMemoryClient.open('bad id');
            System.assert(false, 'expected an exception');
        } catch (AgentMemoryClient.MemoryException e) {
            System.assert(e.getMessage().contains('customer id'));
        }
    }

    @IsTest
    static void conversationIdsAreSafeAndUnique() {
        String a = AgentMemoryClient.newConversationId();
        String b = AgentMemoryClient.newConversationId();
        System.assert(AgentMemoryClient.isSafeId(a));
        System.assertNotEquals(a, b);
    }
}
