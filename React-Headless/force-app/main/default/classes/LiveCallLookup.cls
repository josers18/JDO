/**
 * Shared plumbing for the Live Call Assistant's Agentforce actions (LiveCallPaymentLookup,
 * LiveCallFeeLookup, LiveCallAccessLookup). Each action runs as the signed-in banker:
 *   - the Account must be readable by that banker (USER_MODE), else the lookup refuses;
 *   - Data 360 rows are limited to the book of the Account's owner, via ConnectApi.CdpQuery;
 *   - the result is saved as a Live_Call_Insight__c keyed by the request id, so the desk shows
 *     exactly what the action returned.
 */
public with sharing class LiveCallLookup {
    private static final Pattern SF_ID = Pattern.compile('^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$');

    /** Tests can't reach Data 360; they queue the rows each query should return, in order. */
    @TestVisible
    private static List<List<Map<String, Object>>> mockResults = new List<List<Map<String, Object>>>();

    public class Request {
        @InvocableVariable(required=true label='Account Id' description='Salesforce Account Id of the caller')
        public String accountId;
        @InvocableVariable(required=true label='Request Id' description='Request Id given in the message; copy it exactly')
        public String requestId;
        @InvocableVariable(required=true label='Heard Phrase' description='The few words of the caller line that decided the topic, quoted exactly')
        public String heardPhrase;
        @InvocableVariable(required=false label='Reason' description='One short sentence on why this topic fits')
        public String reason;
    }

    public class Response {
        @InvocableVariable(label='Summary' description='Short plain summary of the evidence found')
        public String summary;
        @InvocableVariable(label='Evidence' description='Evidence as JSON for the banker panel')
        public String evidence;
    }

    public class LookupException extends Exception {}

    /** The caller's Account, if the running user can read it. */
    public static Account account(String accountId) {
        if (String.isBlank(accountId) || !SF_ID.matcher(accountId.trim()).matches()) {
            throw new LookupException('A valid Account Id is required.');
        }
        String id = accountId.trim();
        List<Account> rows = [SELECT Id, Name, OwnerId FROM Account WHERE Id = :id WITH USER_MODE LIMIT 1];
        if (rows.isEmpty()) throw new LookupException('This client is not in your book.');
        return rows[0];
    }

    /** SQL filter restricting an account-id column to the owner's book in Data 360. */
    /**
     * The caller's transactions, read from the Snowflake stream only, under the DMO's column names. The
     * ssot__FinancialAccountTransaction__dlm DMO also unions a Databricks stream, and a stalled Databricks
     * warehouse hangs every query on the DMO for minutes; the live call can't wait on it.
     */
    public static final String TXNS = '(SELECT transactiondate__c AS ssot__TransactionDate__c, accountid__c AS ssot__FinancialAccountID__c, '
        + 'transaction_type__c AS ssot__FinancialAccountTransactionType__c, description__c AS ssot__Description__c, '
        + 'transaction_category__c AS ssot__FinancialTransactionCategory__c, CAST(amount__c AS DECIMAL(18,2)) AS ssot__TransactionAmount__c, '
        + 'sfaccountid__c AS SFAccountID__c FROM Financial_Transactions_BT_Snow__dll) txn';

    public static String book(Account acct, String column) {
        return column + ' = \'' + acct.Id + '\' AND ' + column
            + ' IN (SELECT ssot__Id__c FROM ssot__Account__dlm WHERE ssot__OwnerId__c = \'' + acct.OwnerId + '\')';
    }

    public static List<Map<String, Object>> sql(String query) {
        if (Test.isRunningTest()) return mockResults.isEmpty() ? new List<Map<String, Object>>() : mockResults.remove(0);
        ConnectApi.CdpQueryInput input = new ConnectApi.CdpQueryInput();
        input.sql = query;
        ConnectApi.CdpQueryOutputV2 response = ConnectApi.CdpQuery.queryAnsiSqlV2(input);
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        if (response == null) return out;
        Map<String, Object> root = (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(response));
        List<String> cols = columns(root);
        Object data = getCi(root, 'data');
        if (!(data instanceof List<Object>)) return out;
        for (Object rowObj : (List<Object>) data) {
            if (rowObj instanceof Map<String, Object>) {
                out.add((Map<String, Object>) rowObj);
            } else if (rowObj instanceof List<Object>) {
                List<Object> cells = (List<Object>) rowObj;
                Map<String, Object> row = new Map<String, Object>();
                for (Integer i = 0; i < cells.size(); i++) row.put(i < cols.size() ? cols[i] : 'col' + i, cells[i]);
                out.add(row);
            }
        }
        return out;
    }

    /** Saves what the action found and returns it to the agent. */
    public static Response finish(Request req, String topic, String action, String summary, Map<String, Object> evidence) {
        evidence.put('topic', topic);
        evidence.put('action', action);
        evidence.put('accountId', req.accountId);
        String json = JSON.serialize(evidence);
        if (String.isNotBlank(req.requestId)) {
            Live_Call_Insight__c row = new Live_Call_Insight__c(
                Request_Id__c = req.requestId.trim().left(80), Topic__c = topic, Action__c = action,
                Heard__c = req.heardPhrase == null ? null : req.heardPhrase.trim().left(255),
                Reason__c = req.reason == null ? null : req.reason.trim().left(255), Evidence__c = json.left(131072)
            );
            Database.upsert(row, Live_Call_Insight__c.Request_Id__c, true, AccessLevel.USER_MODE);
        }
        Response res = new Response();
        res.summary = summary;
        res.evidence = json;
        return res;
    }

    public static Response failed(String message) {
        Response res = new Response();
        res.summary = message;
        res.evidence = JSON.serialize(new Map<String, Object>{ 'error' => message });
        return res;
    }

    public static Decimal num(Object value) {
        if (value == null) return 0;
        try { return Decimal.valueOf(String.valueOf(value)); } catch (Exception e) { return 0; }
    }

    private static List<String> columns(Map<String, Object> root) {
        List<String> names = new List<String>();
        Object meta = getCi(root, 'metadata');
        if (!(meta instanceof Map<String, Object>)) return names;
        Map<Integer, String> byOrder = new Map<Integer, String>();
        Integer fallback = 0;
        for (String name : ((Map<String, Object>) meta).keySet()) {
            Object m = ((Map<String, Object>) meta).get(name);
            Object place = m instanceof Map<String, Object> ? getCi((Map<String, Object>) m, 'placeInOrder') : null;
            byOrder.put(place == null ? fallback : Integer.valueOf(String.valueOf(place)), name);
            fallback++;
        }
        List<Integer> keys = new List<Integer>(byOrder.keySet());
        keys.sort();
        for (Integer k : keys) names.add(byOrder.get(k));
        return names;
    }

    private static Object getCi(Map<String, Object> m, String want) {
        for (String key : m.keySet()) if (key != null && key.equalsIgnoreCase(want)) return m.get(key);
        return null;
    }
}
