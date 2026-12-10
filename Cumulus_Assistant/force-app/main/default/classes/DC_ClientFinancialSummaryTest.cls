@IsTest
private class DC_ClientFinancialSummaryTest {
    private static void allowTables() {
        List<DC_CustomerDataSource.AllowedTable> tables = new List<DC_CustomerDataSource.AllowedTable>();
        for (String name : new List<String>{ 'ssot__FinancialAccount__dlm', 'Loans__dlm', 'Investments__dlm', 'Lines__dlm' }) {
            DC_CustomerDataSource.AllowedTable t = new DC_CustomerDataSource.AllowedTable();
            t.dmoName = name;
            t.label = name;
            t.category = 'Financial';
            t.connectors = 'SalesforceDotCom';
            tables.add(t);
        }
        DC_CustomerDataSource.testAllowlist = tables;
    }

    private static DC_CustomerDataSource.Output output(List<String> columns, List<Object> row) {
        DC_CustomerDataSource.Output out = new DC_CustomerDataSource.Output();
        Integer position = 0;
        for (String name : columns) {
            DC_CustomerDataSource.ColumnInfo c = new DC_CustomerDataSource.ColumnInfo();
            c.name = name;
            c.sqlType = 'VARCHAR';
            c.position = position++;
            out.columns.add(c);
        }
        out.rows = new List<List<Object>>{ row };
        return out;
    }

    private static void stubLinks(Id accountId) {
        DC_CustomerDataSource.testOutputsBySql.put('SELECT UnifiedRecordId__c', output(
            new List<String>{ 'UnifiedRecordId__c' }, new List<Object>{ 'U-1' }));
        DC_CustomerDataSource.testOutputsBySql.put('SELECT SourceRecordId__c', output(
            new List<String>{ 'SourceRecordId__c', 'ssot__DataSourceId__c' }, new List<Object>{ String.valueOf(accountId), 'Salesforce_Home' }));
    }

    private static DC_ClientFinancialSummary.Summary summarize(DC_ClientFinancialSummary.Request req) {
        return DC_ClientFinancialSummary.summarize(new List<DC_ClientFinancialSummary.Request>{ req })[0].summary;
    }

    @IsTest
    static void totalsEachFamilyFromTheNewestSnapshot() {
        allowTables();
        Account a = new Account(Name = 'Summary Test Client');
        insert a;
        stubLinks(a.Id);
        DC_CustomerDataSource.testOutputsBySql.put('FROM ssot__FinancialAccount__dlm', output(
            new List<String>{ 'n', 'total', 'as_of' }, new List<Object>{ 5, 1316573.35, '2026-10-01T00:00:00+00:00' }));
        DC_CustomerDataSource.testOutputsBySql.put('FROM Loans__dlm', output(
            new List<String>{ 'n', 'total', 'as_of' }, new List<Object>{ 1, 771639.74, '2025-01-15T00:00:00+00:00' }));
        DC_CustomerDataSource.testOutputsBySql.put('FROM Investments__dlm', output(
            new List<String>{ 'n', 'total', 'as_of' }, new List<Object>{ 3, 2884000.0, '2026-10-01T00:00:00+00:00' }));
        DC_CustomerDataSource.testOutputsBySql.put('FROM Lines__dlm', output(
            new List<String>{ 'n', 'total', 'limit_total', 'as_of' }, new List<Object>{ 2, 0.0, 85000.0, '2025-01-01T05:00:00+00:00' }));

        DC_ClientFinancialSummary.Request req = new DC_ClientFinancialSummary.Request();
        req.currentRecordId = a.Id;
        req.currentObjectApiName = 'Account';
        DC_ClientFinancialSummary.Summary s = summarize(req);

        Assert.isTrue(s.found, s.message == null ? 'no message' : s.message);
        Assert.areEqual('Summary Test Client', s.clientName);
        Assert.areEqual('$1,316,573', s.depositsTotal);
        Assert.areEqual('5 accounts · as of Oct 1, 2026', s.depositsDetail);
        Assert.areEqual('$771,640', s.loansTotal);
        Assert.areEqual('1 loan · as of Jan 15, 2025', s.loansDetail);
        Assert.areEqual('$2,884,000', s.investmentsTotal);
        Assert.areEqual('$85,000', s.creditLinesTotal);
        Assert.areEqual('2 lines · $0 drawn · as of Jan 1, 2025', s.creditLinesDetail);
        Assert.isTrue(s.recordUrl.contains('/lightning/r/Account/' + a.Id));
    }

    @IsTest
    static void reportsAMissingClient() {
        allowTables();
        DC_ClientFinancialSummary.Request req = new DC_ClientFinancialSummary.Request();
        req.customerName = 'No Such Client';
        DC_ClientFinancialSummary.Summary s = summarize(req);
        Assert.isFalse(s.found);
        Assert.isTrue(s.message.contains('No account named'), s.message);
        Assert.areEqual('—', s.depositsTotal);
    }

    @IsTest
    static void needsAClientOrAnAccountInContext() {
        allowTables();
        DC_ClientFinancialSummary.Summary s = summarize(new DC_ClientFinancialSummary.Request());
        Assert.isFalse(s.found);
        Assert.isTrue(s.message.contains('Open a client account'), s.message);
    }

    @IsTest
    static void leavesDashesWhenATableReturnsNothing() {
        allowTables();
        Account a = new Account(Name = 'Empty Summary Client');
        insert a;
        stubLinks(a.Id);
        DC_ClientFinancialSummary.Request req = new DC_ClientFinancialSummary.Request();
        req.currentRecordId = a.Id;
        req.currentObjectApiName = 'Account';
        DC_CustomerDataSource.testFailure = null;
        DC_ClientFinancialSummary.Summary s = summarize(req);
        Assert.isTrue(s.found, s.message == null ? 'no message' : s.message);
        Assert.areEqual('—', s.depositsTotal);
        Assert.areEqual('No rows returned', s.depositsDetail);
    }
}
