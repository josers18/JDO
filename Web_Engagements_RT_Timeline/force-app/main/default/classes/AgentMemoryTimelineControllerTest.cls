@IsTest
private class AgentMemoryTimelineControllerTest {

    private static final String BEACON = 'https://beacon.example.test';

    private class BeaconMock implements HttpCalloutMock {
        String memoryBody = '{"memories":['
            + '{"content":"Older note.","metadata":{"created_date":"2026-12-01T10:00:00.000Z"}},'
            + '{"content":"Accepted a job in Denver.","metadata":{"created_date":"2026-12-28T10:00:00.000Z"}}]}';

        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(200);
            res.setBody(req.getEndpoint().endsWith('/services/a360/token')
                ? '{"access_token":"a360-test-token","instance_url":"' + BEACON.removeStart('https://') + '"}'
                : memoryBody);
            return res;
        }
    }

    // Test data is created in setup, and customerId() calls Test.startTest() before the callout; in finsdc3 the callout
    // failed with "uncommitted work pending" without it.
    @TestSetup
    static void makeData() {
        insert new Account(Name = 'Memory Test Customer');
    }

    private static Id customerId() {
        Id id = [SELECT Id FROM Account WHERE Name = 'Memory Test Customer' LIMIT 1].Id;
        Test.startTest();
        return id;
    }

    @IsTest
    static void returnsNotesNewestFirst() {
        AgentMemoryClient.testCoreToken = 'core-test-token';
        Test.setMock(HttpCalloutMock.class, new BeaconMock());
        AgentMemoryTimelineController.MemoriesResult r = AgentMemoryTimelineController.getMemories(customerId());
        System.assertEquals('OK', r.status);
        System.assertEquals(2, r.notes.size());
        System.assertEquals('2026-12-28', r.notes[0].day);
        System.assertEquals('Accepted a job in Denver.', r.notes[0].text);
    }

    @IsTest
    static void emptyAnswerIsEmptyNotAnError() {
        AgentMemoryClient.testCoreToken = 'core-test-token';
        BeaconMock mock = new BeaconMock();
        mock.memoryBody = '{"memories":[]}';
        Test.setMock(HttpCalloutMock.class, mock);
        AgentMemoryTimelineController.MemoriesResult r = AgentMemoryTimelineController.getMemories(customerId());
        System.assertEquals('EMPTY', r.status);
        System.assertEquals(0, r.notes.size());
    }

    @IsTest
    static void onlyAccountsAreRead() {
        Contact c = new Contact(LastName = 'Memory Test Contact');
        insert c;
        System.assertEquals('INVALID_INPUT', AgentMemoryTimelineController.getMemories(c.Id).status);
        System.assertEquals('INVALID_INPUT', AgentMemoryTimelineController.getMemories(null).status);
    }
}
