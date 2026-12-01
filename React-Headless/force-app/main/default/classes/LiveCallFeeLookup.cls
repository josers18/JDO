/** Agentforce action: fee and overdraft evidence. Data 360 cash flow, fee postings and online-banking views, plus the open fee Case. */
public with sharing class LiveCallFeeLookup {
    @InvocableMethod(label='Look Up Fee and Overdraft' description='Reads the caller\'s last 30 days of money in and out, fee postings and fee-related online banking activity from Data 360, and any open fee or overdraft Case.')
    public static List<LiveCallLookup.Response> lookup(List<LiveCallLookup.Request> requests) {
        List<LiveCallLookup.Response> out = new List<LiveCallLookup.Response>();
        for (LiveCallLookup.Request req : requests) {
            try {
                Account acct = LiveCallLookup.account(req.accountId);
                String txnBook = LiveCallLookup.book(acct, 'SFAccountID__c');
                List<Map<String, Object>> flow = LiveCallLookup.sql(
                    'SELECT ssot__FinancialAccountTransactionType__c typ, COUNT(*) n, SUM(ssot__TransactionAmount__c) total '
                    + 'FROM ' + LiveCallLookup.TXNS + ' WHERE ' + txnBook
                    + ' AND ssot__Description__c <> \'Loan Payment\' AND ssot__TransactionDate__c >= current_date - INTERVAL \'30\' DAY'
                    + ' GROUP BY ssot__FinancialAccountTransactionType__c');
                List<Map<String, Object>> fees = LiveCallLookup.sql(
                    'SELECT CAST(ssot__TransactionDate__c AS VARCHAR) dt, ssot__Description__c descr, ssot__TransactionAmount__c amt '
                    + 'FROM ' + LiveCallLookup.TXNS + ' WHERE ' + txnBook
                    + ' AND ssot__FinancialTransactionCategory__c LIKE \'Fees%\' AND ssot__Description__c <> \'Loan Payment\''
                    + ' AND ssot__TransactionDate__c >= current_date - INTERVAL \'90\' DAY ORDER BY ssot__TransactionDate__c DESC LIMIT 10');
                List<Map<String, Object>> views = LiveCallLookup.sql(
                    'SELECT CAST(CreatedDate__c AS VARCHAR) dt, Name__c name, InteractionPurpose__c purpose, Status__c status '
                    + 'FROM InteractionSummary_Home__dlm WHERE ' + LiveCallLookup.book(acct, 'AccountId__c')
                    + ' AND (LOWER(Name__c) LIKE \'%overdraft%\' OR LOWER(Name__c) LIKE \'%fee%\')'
                    + ' AND CreatedDate__c >= current_date - INTERVAL \'60\' DAY ORDER BY CreatedDate__c DESC LIMIT 5');
                List<Map<String, Object>> cases = new List<Map<String, Object>>();
                for (Case c : [
                    SELECT Id, CaseNumber, Subject, Priority, Status, CreatedDate FROM Case
                    WHERE AccountId = :acct.Id AND IsClosed = false AND (Subject LIKE '%overdraft%' OR Subject LIKE '%fee%')
                    WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 3
                ]) {
                    cases.add(new Map<String, Object>{ 'id' => c.Id, 'number' => c.CaseNumber, 'subject' => c.Subject,
                        'priority' => c.Priority, 'status' => c.Status, 'created' => c.CreatedDate });
                }
                String summary = 'Last 30 days, excluding the mortgage: ' + describeFlow(flow) + '. '
                    + fees.size() + ' fee postings in 90 days; ' + views.size() + ' fee-related online banking views; '
                    + cases.size() + ' open fee or overdraft cases.';
                out.add(LiveCallLookup.finish(req, 'fee_overdraft', 'LiveCallFeeLookup', summary, new Map<String, Object>{
                    'flow' => flow, 'fees' => fees, 'interactions' => views, 'cases' => cases }));
            } catch (Exception e) {
                out.add(LiveCallLookup.failed(e.getMessage()));
            }
        }
        return out;
    }

    private static String describeFlow(List<Map<String, Object>> flow) {
        List<String> parts = new List<String>();
        for (Map<String, Object> r : flow) parts.add(r.get('typ') + ' ' + LiveCallLookup.num(r.get('total')).setScale(2) + ' (' + r.get('n') + ')');
        return parts.isEmpty() ? 'no activity' : String.join(parts, ', ');
    }
}