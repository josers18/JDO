@IsTest
private class DC_ContactPointsTest {
    private static void allowTables() {
        List<DC_CustomerDataSource.AllowedTable> tables = new List<DC_CustomerDataSource.AllowedTable>();
        for (String name : new List<String>{ 'ssot__ContactPointEmail__dlm', 'ssot__ContactPointPhone__dlm' }) {
            DC_CustomerDataSource.AllowedTable t = new DC_CustomerDataSource.AllowedTable();
            t.dmoName = name;
            t.label = name;
            t.category = 'Profile';
            t.connectors = 'SalesforceDotCom';
            tables.add(t);
        }
        DC_CustomerDataSource.testAllowlist = tables;
    }

    private static DC_CustomerDataSource.Output output(List<String> columns, List<List<Object>> rows) {
        DC_CustomerDataSource.Output out = new DC_CustomerDataSource.Output();
        Integer position = 0;
        for (String name : columns) {
            DC_CustomerDataSource.ColumnInfo c = new DC_CustomerDataSource.ColumnInfo();
            c.name = name;
            c.sqlType = 'VARCHAR';
            c.position = position++;
            out.columns.add(c);
        }
        out.rows = rows;
        return out;
    }

    private static List<List<Object>> singleColumn(List<String> values) {
        List<List<Object>> rows = new List<List<Object>>();
        for (String v : values) {
            rows.add(new List<Object>{ v });
        }
        return rows;
    }

    private static void stubLinks(Id accountId) {
        DC_CustomerDataSource.testOutputsBySql.put('SELECT UnifiedRecordId__c', output(
            new List<String>{ 'UnifiedRecordId__c' }, singleColumn(new List<String>{ 'U-1' })));
        DC_CustomerDataSource.testOutputsBySql.put('SELECT SourceRecordId__c', output(
            new List<String>{ 'SourceRecordId__c', 'ssot__DataSourceId__c' },
            new List<List<Object>>{ new List<Object>{ String.valueOf(accountId), 'Salesforce_Home' } }));
    }

    private static DC_ContactPoints.Summary run(DC_ContactPoints.Request req) {
        return DC_ContactPoints.getContactPoints(new List<DC_ContactPoints.Request>{ req })[0].summary;
    }

    @IsTest
    static void dedupesEmailsAndPhoneFormats() {
        allowTables();
        Account a = new Account(Name = 'Contact Test Client');
        insert a;
        stubLinks(a.Id);
        DC_CustomerDataSource.testOutputsBySql.put('FROM ssot__ContactPointEmail__dlm', output(
            new List<String>{ 'ssot__EmailAddress__c' },
            singleColumn(new List<String>{ 'Jmorris@example.com', 'jmorris@example.com', 'admin@cumulusbank.com', ' ' })));
        DC_CustomerDataSource.testOutputsBySql.put('FROM ssot__ContactPointPhone__dlm', output(
            new List<String>{ 'ssot__TelephoneNumber__c' },
            singleColumn(new List<String>{ '8635841901', '+1 863-584-1901', '863-584-1901', '555-0100' })));

        DC_ContactPoints.Request req = new DC_ContactPoints.Request();
        req.currentRecordId = a.Id;
        req.currentObjectApiName = 'Account';
        DC_ContactPoints.Summary s = run(req);

        Assert.isTrue(s.found, s.message == null ? 'no message' : s.message);
        Assert.areEqual('Contact Test Client', s.clientName);
        Assert.areEqual('2 emails', s.emailCount);
        Assert.areEqual('admin@cumulusbank.com  ·  jmorris@example.com', s.emails);
        Assert.areEqual('2 phone numbers', s.phoneCount);
        Assert.isTrue(s.phones.contains('555-0100'), s.phones);
        Assert.isTrue(s.phones.contains('863-584-1901') || s.phones.contains('1 863-584-1901'), s.phones);
        Assert.isFalse(s.phones.contains('8635841901'), 'The unformatted duplicate must be dropped: ' + s.phones);
        Assert.isTrue(s.recordUrl.contains('/lightning/r/Account/' + a.Id));
    }

    @IsTest
    static void saysNoneOnFileWhenTablesAreEmpty() {
        allowTables();
        Account a = new Account(Name = 'No Contact Client');
        insert a;
        stubLinks(a.Id);
        DC_ContactPoints.Request req = new DC_ContactPoints.Request();
        req.currentRecordId = a.Id;
        req.currentObjectApiName = 'Account';
        DC_ContactPoints.Summary s = run(req);
        Assert.isTrue(s.found);
        Assert.areEqual('0 emails', s.emailCount);
        Assert.areEqual('None on file', s.emails);
        Assert.areEqual('None on file', s.phones);
    }

    @IsTest
    static void capsLongListsWithAMoreCount() {
        allowTables();
        Account a = new Account(Name = 'Many Contacts Client');
        insert a;
        stubLinks(a.Id);
        List<String> many = new List<String>();
        for (Integer i = 10; i < 22; i++) {
            many.add('person' + i + '@example.com');
        }
        DC_CustomerDataSource.testOutputsBySql.put('FROM ssot__ContactPointEmail__dlm', output(
            new List<String>{ 'ssot__EmailAddress__c' }, singleColumn(many)));
        DC_ContactPoints.Request req = new DC_ContactPoints.Request();
        req.currentRecordId = a.Id;
        req.currentObjectApiName = 'Account';
        DC_ContactPoints.Summary s = run(req);
        Assert.areEqual('12 emails', s.emailCount);
        Assert.isTrue(s.emails.endsWith('+2 more'), s.emails);
    }

    @IsTest
    static void reportsAMissingClient() {
        allowTables();
        DC_ContactPoints.Request req = new DC_ContactPoints.Request();
        req.customerName = 'No Such Client';
        DC_ContactPoints.Summary s = run(req);
        Assert.isFalse(s.found);
        Assert.isTrue(s.message.contains('No account named'), s.message);
        Assert.areEqual('—', s.emails);
    }

    @IsTest
    static void needsAClientOrAnAccountInContext() {
        allowTables();
        DC_ContactPoints.Summary s = run(new DC_ContactPoints.Request());
        Assert.isFalse(s.found);
        Assert.isTrue(s.message.contains('Open a client account'), s.message);
    }
}
