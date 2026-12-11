/**
 * Invocable behind the CustomerData360 subagent's GetClientFinancialSummary action. Totals the client's
 * newest deposit, loan, investment and credit line snapshots from Data 360 and returns them as one typed
 * object, so Agentforce renders the dcClientFinancialCard widget. Client scope and the table allowlist
 * come from DC_CustomerDataQuery. Problems come back as found = false with a message.
 */
global with sharing class DC_ClientFinancialSummary {
    private static final String DASH = '—';

    global class Request {
        @InvocableVariable(label='Customer Name' description='Full name of the client the banker asked about. Leave empty to use the Account in context.')
        global String customerName;
        @InvocableVariable(label='Current Record Id' description='Id of the record the user is viewing')
        global String currentRecordId;
        @InvocableVariable(label='Current Object API Name' description='Object API name of the current record, such as Account')
        global String currentObjectApiName;
    }

    global class Response {
        @InvocableVariable(label='Financial Summary')
        global Summary summary;
    }

    global class Summary {
        @InvocableVariable global Boolean found;
        @InvocableVariable global String message;
        @InvocableVariable global String clientName;
        @InvocableVariable global String depositsTotal;
        @InvocableVariable global String depositsDetail;
        @InvocableVariable global String loansTotal;
        @InvocableVariable global String loansDetail;
        @InvocableVariable global String investmentsTotal;
        @InvocableVariable global String investmentsDetail;
        @InvocableVariable global String creditLinesTotal;
        @InvocableVariable global String creditLinesDetail;
        @InvocableVariable global String recordUrl;
    }

    private class Figure {
        Integer count;
        Decimal total;
        Decimal limitAmount;
        String asOf;
    }

    @InvocableMethod(label='Get Client Financial Summary' description='Totals the client\'s newest deposit, loan, investment and credit line balances from Data 360')
    global static List<Response> summarize(List<Request> requests) {
        List<Response> responses = new List<Response>();
        for (Request req : requests) {
            Response res = new Response();
            res.summary = build(req);
            responses.add(res);
        }
        return responses;
    }

    private static Summary build(Request req) {
        Summary s = new Summary();
        s.found = false;
        try {
            Id accountId = accountIdFor(req);
            Account a = [SELECT Id, Name FROM Account WHERE Id = :accountId WITH USER_MODE LIMIT 1];
            s.clientName = a.Name;
            s.recordUrl = URL.getOrgDomainUrl().toExternalForm() + '/lightning/r/Account/' + a.Id + '/view';

            Figure deposits = figure('ssot__FinancialAccount__dlm', 'CustomerID__c', false, a.Id);
            Figure loans = figure('Loans__dlm', 'Customer_ID__c', false, a.Id);
            Figure investments = figure('Investments__dlm', 'Customer_ID__c', false, a.Id);
            Figure lines = figure('Lines__dlm', 'CustomerID__c', true, a.Id);

            s.depositsTotal = money(deposits.total);
            s.depositsDetail = detail(deposits, 'account', null);
            s.loansTotal = money(loans.total);
            s.loansDetail = detail(loans, 'loan', null);
            s.investmentsTotal = money(investments.total);
            s.investmentsDetail = detail(investments, 'investment', null);
            s.creditLinesTotal = money(lines.limitAmount);
            s.creditLinesDetail = detail(lines, 'line', lines.total == null ? null : money(lines.total) + ' drawn');
            s.found = true;
        } catch (DC_CustomerDataQuery.QueryRejectedException e) {
            s.message = e.getMessage();
        } catch (QueryException e) {
            s.message = 'That account was not found or you cannot see it.';
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'DC_ClientFinancialSummary: ' + e.getTypeName() + ': ' + e.getMessage());
            s.message = 'The financial summary could not be retrieved.';
        }
        if (!s.found) {
            s.clientName = String.isBlank(s.clientName) ? 'Financial summary unavailable' : s.clientName;
            s.depositsTotal = DASH;
            s.depositsDetail = DASH;
            s.loansTotal = DASH;
            s.loansDetail = DASH;
            s.investmentsTotal = DASH;
            s.investmentsDetail = DASH;
            s.creditLinesTotal = DASH;
            s.creditLinesDetail = DASH;
        }
        return s;
    }

    private static Id accountIdFor(Request req) {
        if (String.isNotBlank(req.customerName)) {
            return DC_CustomerDataQuery.namedAccountId(req.customerName);
        }
        if (String.isNotBlank(req.currentRecordId) && 'Account'.equalsIgnoreCase(req.currentObjectApiName)) {
            return req.currentRecordId.trim();
        }
        throw new DC_CustomerDataQuery.QueryRejectedException('Open a client account or name the client first.');
    }

    /** Sums the client's newest snapshot in one table; a failed or empty query gives a Figure with no total. */
    private static Figure figure(String table, String clientKey, Boolean withLimit, Id accountId) {
        String latest = '(SELECT MAX(Snapshot_Date__c) FROM ' + table + ' WHERE ' + clientKey + ' IN ($CLIENT_IDS))';
        String balance = table == 'Investments__dlm' ? 'Investment_Balance__c'
            : table == 'ssot__FinancialAccount__dlm' ? 'Current_Balance__c' : 'Loan_Balance__c';
        String sql = 'SELECT COUNT(*) AS n, SUM(' + balance + ') AS total'
            + (withLimit ? ', SUM(Credit_Limit__c) AS limit_total' : '')
            + ', MAX(Snapshot_Date__c) AS as_of FROM ' + table
            + ' WHERE ' + clientKey + ' IN ($CLIENT_IDS) AND Snapshot_Date__c = ' + latest;

        DC_CustomerDataQuery.Request q = new DC_CustomerDataQuery.Request();
        q.sql = sql;
        q.currentRecordId = accountId;
        q.currentObjectApiName = 'Account';
        Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(
            DC_CustomerDataQuery.query(new List<DC_CustomerDataQuery.Request>{ q })[0].result);

        Figure f = new Figure();
        List<Object> columns = (List<Object>) result.get('columns');
        List<Object> rows = (List<Object>) result.get('rows');
        if ('OK'.equals((String) result.get('status')) && rows != null && !rows.isEmpty()) {
            List<Object> row = (List<Object>) rows[0];
            Map<String, Object> byName = new Map<String, Object>();
            for (Integer i = 0; i < columns.size() && i < row.size(); i++) {
                byName.put(String.valueOf(columns[i]).toLowerCase(), row[i]);
            }
            f.count = byName.get('n') == null ? 0 : Integer.valueOf(String.valueOf(byName.get('n')));
            f.total = decimalOf(byName.get('total'));
            f.limitAmount = decimalOf(byName.get('limit_total'));
            f.asOf = byName.get('as_of') == null ? null : dateLabel(String.valueOf(byName.get('as_of')));
        }
        return f;
    }

    // Indirect through String: Decimal.valueOf(Double) keeps float artifacts.
    private static Decimal decimalOf(Object value) {
        return value == null ? null : Decimal.valueOf(String.valueOf(value));
    }

    private static String dateLabel(String timestamp) {
        Date d = Date.valueOf(timestamp.left(10));
        return DateTime.newInstance(d, Time.newInstance(0, 0, 0, 0)).format('MMM d, yyyy');
    }

    private static String money(Decimal amount) {
        return amount == null ? DASH : '$' + amount.setScale(0).format();
    }

    private static String detail(Figure f, String noun, String extra) {
        if (f.count == null || f.count == 0) {
            return 'No rows returned';
        }
        List<String> parts = new List<String>{ f.count + ' ' + noun + (f.count == 1 ? '' : 's') };
        if (extra != null) {
            parts.add(extra);
        }
        if (f.asOf != null) {
            parts.add('as of ' + f.asOf);
        }
        return String.join(parts, ' · ');
    }
}