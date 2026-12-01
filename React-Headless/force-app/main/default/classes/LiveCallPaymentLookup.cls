/** Agentforce action: the caller's loan payments and paychecks from Data 360, last 120 days. */
public with sharing class LiveCallPaymentLookup {
    @InvocableMethod(label='Look Up Payment Change' description='Reads the caller\'s Loan Payment and paycheck transactions from Data 360 for the last 120 days.')
    public static List<LiveCallLookup.Response> lookup(List<LiveCallLookup.Request> requests) {
        List<LiveCallLookup.Response> out = new List<LiveCallLookup.Response>();
        for (LiveCallLookup.Request req : requests) {
            try {
                Account acct = LiveCallLookup.account(req.accountId);
                List<Map<String, Object>> rows = LiveCallLookup.sql(
                    'SELECT CAST(ssot__TransactionDate__c AS VARCHAR) dt, ssot__FinancialAccountID__c fa, '
                    + 'ssot__FinancialAccountTransactionType__c typ, ssot__Description__c descr, '
                    + 'ssot__FinancialTransactionCategory__c cat, ssot__TransactionAmount__c amt '
                    + 'FROM ' + LiveCallLookup.TXNS + ' WHERE ' + LiveCallLookup.book(acct, 'SFAccountID__c')
                    + ' AND (ssot__Description__c = \'Loan Payment\' OR ssot__FinancialTransactionCategory__c = \'Paycheck\')'
                    + ' AND ssot__TransactionDate__c >= current_date - INTERVAL \'120\' DAY'
                    + ' ORDER BY ssot__TransactionDate__c ASC LIMIT 40');
                Integer loans = 0;
                Map<String, Object> latest;
                for (Map<String, Object> r : rows) {
                    if (r.get('descr') == 'Loan Payment' && r.get('typ') == 'Debit') { loans++; latest = r; }
                }
                String summary = rows.size() + ' Data 360 transactions in the last 120 days, ' + loans + ' loan payments'
                    + (latest == null ? '.' : '; the latest is ' + LiveCallLookup.num(latest.get('amt')).setScale(2) + ' on ' + String.valueOf(latest.get('dt')).left(10) + '.');
                out.add(LiveCallLookup.finish(req, 'payment_change', 'LiveCallPaymentLookup', summary,
                    new Map<String, Object>{ 'txns' => rows }));
            } catch (Exception e) {
                out.add(LiveCallLookup.failed(e.getMessage()));
            }
        }
        return out;
    }
}