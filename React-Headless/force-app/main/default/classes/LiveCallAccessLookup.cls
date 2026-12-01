/** Agentforce action: card and online-banking access evidence. Online-banking sessions and the latest debits, from Data 360. */
public with sharing class LiveCallAccessLookup {
    @InvocableMethod(label='Look Up Card and Access Activity' description='Reads the caller\'s online banking activity for the last 30 days and the latest debits from Data 360.')
    public static List<LiveCallLookup.Response> lookup(List<LiveCallLookup.Request> requests) {
        List<LiveCallLookup.Response> out = new List<LiveCallLookup.Response>();
        for (LiveCallLookup.Request req : requests) {
            try {
                Account acct = LiveCallLookup.account(req.accountId);
                List<Map<String, Object>> sessions = LiveCallLookup.sql(
                    'SELECT CAST(CreatedDate__c AS VARCHAR) dt, Name__c name, InteractionPurpose__c purpose, Status__c status '
                    + 'FROM InteractionSummary_Home__dlm WHERE ' + LiveCallLookup.book(acct, 'AccountId__c')
                    + ' AND CreatedDate__c >= current_date - INTERVAL \'30\' DAY ORDER BY CreatedDate__c DESC LIMIT 10');
                List<Map<String, Object>> debits = LiveCallLookup.sql(
                    'SELECT CAST(ssot__TransactionDate__c AS VARCHAR) dt, ssot__Description__c descr, '
                    + 'ssot__FinancialTransactionCategory__c cat, ssot__TransactionAmount__c amt '
                    + 'FROM ' + LiveCallLookup.TXNS + ' WHERE ' + LiveCallLookup.book(acct, 'SFAccountID__c')
                    + ' AND ssot__FinancialAccountTransactionType__c = \'Debit\' AND ssot__Description__c <> \'Loan Payment\''
                    + ' ORDER BY ssot__TransactionDate__c DESC LIMIT 5');
                String summary = sessions.size() + ' online banking sessions in the last 30 days; latest '
                    + debits.size() + ' debits attached.';
                out.add(LiveCallLookup.finish(req, 'card_access', 'LiveCallAccessLookup', summary,
                    new Map<String, Object>{ 'interactions' => sessions, 'debits' => debits }));
            } catch (Exception e) {
                out.add(LiveCallLookup.failed(e.getMessage()));
            }
        }
        return out;
    }
}