@IsTest
private class LiveCallLookupTest {
    private static LiveCallLookup.Request req(Id accountId, String requestId) {
        LiveCallLookup.Request r = new LiveCallLookup.Request();
        r.accountId = accountId;
        r.requestId = requestId;
        r.heardPhrase = 'came out higher';
        r.reason = 'The caller says the payment changed.';
        return r;
    }

    @IsTest
    static void paymentLookupSavesRows() {
        Account a = new Account(Name = 'Test Caller');
        insert a;
        LiveCallLookup.mockResults.add(new List<Map<String, Object>>{
            new Map<String, Object>{ 'dt' => '2026-11-21 06:27:08', 'fa' => 'x', 'typ' => 'Debit', 'descr' => 'Loan Payment', 'cat' => 'Fees', 'amt' => 3202.42 }
        });
        LiveCallLookup.Response res = LiveCallPaymentLookup.lookup(new List<LiveCallLookup.Request>{ req(a.Id, 'r-pay') })[0];
        Assert.isTrue(res.summary.contains('1 loan payments'), res.summary);
        Live_Call_Insight__c row = [SELECT Topic__c, Action__c, Heard__c, Evidence__c FROM Live_Call_Insight__c WHERE Request_Id__c = 'r-pay'];
        Assert.areEqual('payment_change', row.Topic__c);
        Assert.areEqual('LiveCallPaymentLookup', row.Action__c);
        Assert.areEqual('came out higher', row.Heard__c);
        Assert.isTrue(row.Evidence__c.contains('3202.42'));
    }

    @IsTest
    static void feeLookupIncludesOpenCase() {
        Account a = new Account(Name = 'Test Caller');
        insert a;
        insert new Case(AccountId = a.Id, Subject = 'Question about overdraft fee', Status = 'New');
        LiveCallLookup.mockResults.add(new List<Map<String, Object>>{ new Map<String, Object>{ 'typ' => 'Debit', 'n' => 3, 'total' => 120.5 } });
        LiveCallLookup.mockResults.add(new List<Map<String, Object>>());
        LiveCallLookup.mockResults.add(new List<Map<String, Object>>{ new Map<String, Object>{ 'dt' => '2026-11-24', 'name' => 'Online banking: reviewed overdraft fee' } });
        LiveCallLookup.Response res = LiveCallFeeLookup.lookup(new List<LiveCallLookup.Request>{ req(a.Id, 'r-fee') })[0];
        Assert.isTrue(res.summary.contains('1 open fee or overdraft cases'), res.summary);
        Map<String, Object> ev = (Map<String, Object>) JSON.deserializeUntyped(res.evidence);
        Assert.areEqual('fee_overdraft', ev.get('topic'));
        Assert.areEqual(1, ((List<Object>) ev.get('interactions')).size());
    }

    @IsTest
    static void accessLookupReturnsSessions() {
        Account a = new Account(Name = 'Test Caller');
        insert a;
        LiveCallLookup.mockResults.add(new List<Map<String, Object>>{ new Map<String, Object>{ 'dt' => '2026-11-30', 'name' => 'Online banking: checked recent debits' } });
        LiveCallLookup.Response res = LiveCallAccessLookup.lookup(new List<LiveCallLookup.Request>{ req(a.Id, 'r-acc') })[0];
        Assert.isTrue(res.summary.startsWith('1 online banking sessions'), res.summary);
        Assert.areEqual('card_access', [SELECT Topic__c FROM Live_Call_Insight__c WHERE Request_Id__c = 'r-acc'].Topic__c);
    }

    @IsTest
    static void refusesBadAccountId() {
        LiveCallLookup.Response res = LiveCallPaymentLookup.lookup(new List<LiveCallLookup.Request>{ req(null, 'r-bad') })[0];
        Assert.areEqual('A valid Account Id is required.', res.summary);
        Assert.areEqual(0, [SELECT COUNT() FROM Live_Call_Insight__c]);
    }

    @IsTest
    static void parsesNumbersSafely() {
        Assert.areEqual(0, LiveCallLookup.num('n/a'));
        Assert.areEqual(1.5, LiveCallLookup.num('1.5'));
    }
}
