@IsTest
private class LiveCallAssistRestTest {
    private static Map<String, Object> call(Map<String, Object> body) {
        RestContext.request = new RestRequest();
        RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
        RestContext.response = new RestResponse();
        LiveCallAssistRest.assist();
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('status', RestContext.response.statusCode);
        return out;
    }

    @IsTest
    static void returnsWhatTheActionSaved() {
        Account a = new Account(Name = 'Test Caller');
        insert a;
        insert new Live_Call_Insight__c(Request_Id__c = 'req-1', Topic__c = 'payment_change', Action__c = 'LiveCallPaymentLookup',
            Heard__c = 'came out higher', Reason__c = 'Payment amount changed', Evidence__c = '{"txns":[]}');
        LiveCallAssistRest.testReply = new Map<String, Object>{ 'requestId' => 'req-1', 'sessionId' => 's1',
            'agentResponse' => 'TOPIC=payment_change; HEARD=came out higher; WHY=Payment amount changed' };
        Map<String, Object> out = call(new Map<String, Object>{ 'accountId' => a.Id, 'text' => 'My payment came out higher.' });
        Assert.areEqual(200, out.get('status'));
        Assert.areEqual('payment_change', out.get('topic'));
        Assert.areEqual('LiveCallPaymentLookup', out.get('action'));
        Assert.areEqual('came out higher', out.get('heard'));
        Assert.areEqual('s1', out.get('sessionId'));
    }

    @IsTest
    static void noSavedLookupMeansNone() {
        Account a = new Account(Name = 'Test Caller');
        insert a;
        LiveCallAssistRest.testReply = new Map<String, Object>{ 'agentResponse' => 'TOPIC=fee_overdraft; WHY=claims without a lookup' };
        Map<String, Object> out = call(new Map<String, Object>{ 'accountId' => a.Id, 'text' => 'Thanks.' });
        Assert.areEqual('none', out.get('topic'));
        Assert.areEqual('fee_overdraft', out.get('claimed'));
        Assert.isNull(out.get('evidence'));
    }

    @IsTest
    static void rejectsBadInput() {
        Assert.areEqual(400, call(new Map<String, Object>{ 'accountId' => '001000000000000AAA', 'text' => '' }).get('status'));
        Assert.areEqual(403, call(new Map<String, Object>{ 'accountId' => 'nope', 'text' => 'hello' }).get('status'));
    }

    @IsTest
    static void parsesReply() {
        Map<String, String> p = LiveCallAssistRest.parse('TOPIC=none; HEARD="came out higher"; WHY=No banking question');
        Assert.areEqual('none', p.get('TOPIC'));
        Assert.areEqual('No banking question', p.get('WHY'));
        Assert.areEqual('came out higher', p.get('HEARD'));
    }
}
