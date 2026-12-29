@IsTest
private class AgentMemoryReadTest {

    private static final String CUSTOMER = '001000000000001AAA';
    private static final String BEACON = 'https://beacon.example.test';

    // Answers the a360 exchange, then GET /memory. Records the method and URL of every Beacon call.
    private class BeaconMock implements HttpCalloutMock {
        Integer memoryStatus = 200;
        String memoryBody = '{"memories":['
            + '{"memoryId":"m1","content":"Older note.","metadata":{"created_date":"2026-12-01T10:00:00.000Z"}},'
            + '{"memoryId":"m2","content":"Accepted a job in Denver.","metadata":{"created_date":"2026-12-28T10:00:00.000Z"}},'
            + '{"memoryId":"m3","content":"  ","metadata":{}}],"totalCount":3}';
        List<String> calls = new List<String>();

        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            String url = req.getEndpoint();
            res.setStatusCode(200);
            res.setBody('{}');
            if (url.endsWith('/services/a360/token')) {
                res.setBody('{"access_token":"a360-test-token","instance_url":"' + BEACON.removeStart('https://') + '"}');
            } else {
                calls.add(req.getMethod() + ' ' + url.substringAfter('/api/v1/agentic'));
                res.setStatusCode(memoryStatus);
                res.setBody(memoryBody);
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

    private static AgentMemoryRead.Result run(String accountId) {
        AgentMemoryRead.Request req = new AgentMemoryRead.Request();
        req.accountId = accountId;
        return AgentMemoryRead.recall(new List<AgentMemoryRead.Request>{ req })[0];
    }

    @IsTest
    static void readsNewestFirstAndSkipsBlankNotes() {
        BeaconMock mock = arm();
        AgentMemoryRead.Result r = run(CUSTOMER);
        System.assertEquals('OK', r.status);
        System.assertEquals(2, r.count);
        System.assertEquals('- (2026-12-28) Accepted a job in Denver.\n- (2026-12-01) Older note.', r.memoriesText);
        System.assertEquals(1, mock.calls.size(), 'one Beacon call, and it is a GET');
        System.assert(mock.calls[0].startsWith('GET /memory?profile_id=' + CUSTOMER), mock.calls[0]);
        System.assert(mock.calls[0].contains('category=Customer_Memory'), mock.calls[0]);
    }

    @IsTest
    static void noMemoriesIsEmptyNotAnError() {
        BeaconMock mock = arm();
        mock.memoryBody = '{"memories":[],"totalCount":0}';
        AgentMemoryRead.Result r = run(CUSTOMER);
        System.assertEquals('EMPTY', r.status);
        System.assertEquals(0, r.count);
    }

    @IsTest
    static void beaconFailureIsUnavailableAndDoesNotThrow() {
        BeaconMock mock = arm();
        mock.memoryStatus = 500;
        AgentMemoryRead.Result r = run(CUSTOMER);
        System.assertEquals('UNAVAILABLE', r.status);
        System.assertEquals(0, r.count);
    }

    @IsTest
    static void onlyAccountIdsAreAcceptedAndNothingIsCalledOtherwise() {
        BeaconMock mock = arm();
        for (String bad : new List<String>{ null, '', '003000000000001AAA', 'bad id;x' }) {
            System.assertEquals('INVALID_INPUT', run(bad).status, 'input: ' + bad);
        }
        System.assertEquals(0, mock.calls.size());
    }

    @IsTest
    static void capsTheNumberOfNotes() {
        BeaconMock mock = arm();
        List<String> items = new List<String>();
        for (Integer i = 10; i < 25; i++) {
            items.add('{"memoryId":"m' + i + '","content":"Note ' + i + '.","metadata":{"created_date":"2026-12-' + i + 'T10:00:00.000Z"}}');
        }
        mock.memoryBody = '{"memories":[' + String.join(items, ',') + ']}';
        AgentMemoryRead.Result r = run(CUSTOMER);
        System.assertEquals(15, r.count);
        System.assertEquals(10, r.memoriesText.split('\n').size());
        System.assert(r.memoriesText.startsWith('- (2026-12-24) Note 24.'), r.memoriesText);
    }
}
