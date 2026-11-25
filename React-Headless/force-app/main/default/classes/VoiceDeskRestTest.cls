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
}
