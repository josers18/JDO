@IsTest
private class DC_CustomerDataTest {
    private static final String TABLE = 'Test_Web_Engagement__dlm';
    private static final String ACCOUNT_ID = '001000000000001AAA';
    private static final String OTHER_ACCOUNT_ID = '001000000000002AAA';
    private static final String LOCAL_SOURCE = 'Salesforce_Home';
    private static final String OTHER_SOURCE = 'Salesforce_FinsDC1';

    private static void allowTable() {
        DC_CustomerDataSource.AllowedTable t = new DC_CustomerDataSource.AllowedTable();
        t.dmoName = TABLE;
        t.label = 'Test Web Engagement';
        t.category = 'Engagement';
        t.connectors = 'SalesforceDotCom';
        DC_CustomerDataSource.testAllowlist = new List<DC_CustomerDataSource.AllowedTable>{ t };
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

    private static Map<String, Object> describe(String keyword) {
        DC_CustomerDataDescribe.Request req = new DC_CustomerDataDescribe.Request();
        req.keyword = keyword;
        String json = DC_CustomerDataDescribe.describe(new List<DC_CustomerDataDescribe.Request>{ req })[0].catalog;
        return (Map<String, Object>) System.JSON.deserializeUntyped(json);
    }

    private static Map<String, Object> query(String sql, String recordId, String objectApiName) {
        DC_CustomerDataQuery.Request req = new DC_CustomerDataQuery.Request();
        req.sql = sql;
        req.currentRecordId = recordId;
        req.currentObjectApiName = objectApiName;
        String json = DC_CustomerDataQuery.query(new List<DC_CustomerDataQuery.Request>{ req })[0].result;
        return (Map<String, Object>) System.JSON.deserializeUntyped(json);
    }

    private static Map<String, Object> query(String sql) {
        return query(sql, null, null);
    }

    private static Map<String, Object> queryNamed(String sql, String customerName, String recordId, String objectApiName) {
        DC_CustomerDataQuery.Request req = new DC_CustomerDataQuery.Request();
        req.sql = sql;
        req.customerName = customerName;
        req.currentRecordId = recordId;
        req.currentObjectApiName = objectApiName;
        String json = DC_CustomerDataQuery.query(new List<DC_CustomerDataQuery.Request>{ req })[0].result;
        return (Map<String, Object>) System.JSON.deserializeUntyped(json);
    }

    private static void assertRejected(String sql, String messagePart) {
        Map<String, Object> result = query(sql);
        Assert.areEqual('ERROR', result.get('status'), sql);
        Assert.isTrue(((String) result.get('message')).contains(messagePart), (String) result.get('message'));
        Assert.isNull(DC_CustomerDataSource.testLastSql, 'Rejected SQL must not reach Data 360');
    }

    private static void stubClientLinks(List<List<Object>> sourceRows) {
        DC_CustomerDataSource.testOutputsBySql.put('SELECT UnifiedRecordId__c',
            output(new List<String>{ 'UnifiedRecordId__c' }, new List<List<Object>>{ new List<Object>{ 'U-1' } }));
        DC_CustomerDataSource.testOutputsBySql.put('SELECT SourceRecordId__c',
            output(new List<String>{ 'SourceRecordId__c' }, sourceRows));
    }

    // --- allowlist ---

    @IsTest
    static void allowlistLoadsDeployedCustomMetadata() {
        List<DC_CustomerDataSource.AllowedTable> tables = DC_CustomerDataSource.allowlist();
        Assert.isFalse(tables.isEmpty(), 'Deploy the DC_Agent_Data_Source__mdt records with the classes');
        for (DC_CustomerDataSource.AllowedTable t : tables) {
            Assert.isTrue(t.dmoName.endsWith('__dlm'), t.dmoName);
        }
    }

    // --- describe ---

    @IsTest
    static void describeReturnsMatchingTableWithColumns() {
        allowTable();
        DC_CustomerDataSource.testOutputsBySql.put('SELECT * FROM ' + TABLE,
            output(new List<String>{ 'deviceId__c', 'pageUrl__c' }, new List<List<Object>>()));

        Map<String, Object> cat = describe('Web engagement');

        Assert.areEqual('OK', cat.get('status'));
        List<Object> tables = (List<Object>) cat.get('tables');
        Assert.areEqual(1, tables.size());
        Map<String, Object> entry = (Map<String, Object>) tables[0];
        Assert.areEqual(TABLE, entry.get('name'));
        Assert.areEqual(2, ((List<Object>) entry.get('columns')).size());
        Assert.areEqual('SELECT * FROM ' + TABLE + ' LIMIT 1', DC_CustomerDataSource.testLastSql);
    }

    @IsTest
    static void describeFallsBackToAnyTermMatch() {
        allowTable();
        Map<String, Object> cat = describe('web mortgage');
        Assert.areEqual(1, ((List<Object>) cat.get('tables')).size());
    }

    @IsTest
    static void describeMatchesPluralKeywordsToSingularTableNames() {
        List<DC_CustomerDataSource.AllowedTable> tables = new List<DC_CustomerDataSource.AllowedTable>();
        for (String[] def : new List<String[]>{
            new String[]{ 'ssot__Case__dlm', 'Case' },
            new String[]{ 'PERSONAL_PRODUCT_RECOMMENDATION_INPU__dlm', 'PERSONAL PRODUCT RECOMMENDATION INPU' },
            new String[]{ 'Customer_Activity__dlm', 'Customer Activity' }
        }) {
            DC_CustomerDataSource.AllowedTable t = new DC_CustomerDataSource.AllowedTable();
            t.dmoName = def[0];
            t.label = def[1];
            t.category = 'Related';
            t.connectors = 'SalesforceDotCom';
            tables.add(t);
        }
        DC_CustomerDataSource.testAllowlist = tables;

        Assert.areEqual('ssot__Case__dlm', firstTableName(describe('cases')));
        Assert.areEqual('PERSONAL_PRODUCT_RECOMMENDATION_INPU__dlm', firstTableName(describe('recommendations')));
        Assert.areEqual('Customer_Activity__dlm', firstTableName(describe('activities')));
    }

    private static String firstTableName(Map<String, Object> cat) {
        List<Object> tables = (List<Object>) cat.get('tables');
        Assert.areEqual(1, tables.size(), String.valueOf(cat));
        return (String) ((Map<String, Object>) tables[0]).get('name');
    }

    @IsTest
    static void describeSaysWhenNothingMatches() {
        allowTable();
        Map<String, Object> cat = describe('trades');
        Assert.areEqual('OK', cat.get('status'));
        Assert.isTrue(((List<Object>) cat.get('tables')).isEmpty());
        Assert.isTrue(((String) cat.get('message')).contains('No customer data tables match'));
    }

    @IsTest
    static void describeRejectsBlankKeyword() {
        allowTable();
        Assert.areEqual('ERROR', describe('   ').get('status'));
    }

    @IsTest
    static void describeReportsPerTableFailure() {
        allowTable();
        DC_CustomerDataSource.testFailure = 'Insufficient permissions';
        Map<String, Object> entry = (Map<String, Object>) ((List<Object>) describe('web').get('tables'))[0];
        Assert.areEqual('Insufficient permissions', entry.get('error'));
    }

    // --- query: guards ---

    @IsTest
    static void queryRejectsUnsafeOrUnknownSql() {
        allowTable();
        assertRejected('   ', 'Write a SQL statement');
        assertRejected('DELETE FROM ' + TABLE, 'read-only');
        assertRejected('SELECT deviceId__c FROM ' + TABLE + ' WHERE x IN (SELECT 1); DROP TABLE ' + TABLE, 'read-only');
        assertRejected('SELECT deviceId__c FROM ' + TABLE + '; SELECT 1', 'one statement');
        assertRejected('SELECT "deviceId__c" FROM ' + TABLE, 'quoted identifiers');
        assertRejected('SELECT deviceId__c FROM ' + TABLE + ' -- note', 'comments');
        assertRejected('SELECT * FROM ' + TABLE, 'SELECT *');
        assertRejected('SELECT deviceId__c FROM Secret_Table__dlm', 'Secret_Table__dlm is not a customer-ready table');
        assertRejected('SELECT deviceId__c FROM Test_Web_Engagement__dll', 'Test_Web_Engagement__dll');
        assertRejected('SELECT deviceId__c FROM ' + TABLE + ' LIMIT 500', 'LIMIT 200 or less');
    }

    @IsTest
    static void queryAllowsCustomFieldNamesWithNamespaces() {
        allowTable();
        Map<String, Object> result = query('SELECT ssot__Id__c, deviceId__c FROM ' + TABLE);
        Assert.areEqual('OK', result.get('status'), 'Expected the query to succeed');
    }

    @IsTest
    static void queryAppendsLimitWhenMissing() {
        allowTable();
        query('SELECT deviceId__c FROM ' + TABLE + ';');
        Assert.areEqual('SELECT deviceId__c FROM ' + TABLE + ' LIMIT 200', DC_CustomerDataSource.testLastSql);
    }

    @IsTest
    static void queryKeepsTrailingLimit() {
        allowTable();
        query('select deviceId__c from ' + TABLE + ' limit 25');
        Assert.isTrue(DC_CustomerDataSource.testLastSql.endsWith('limit 25'), DC_CustomerDataSource.testLastSql);
    }

    // --- query: results ---

    @IsTest
    static void queryReturnsColumnsAndRows() {
        allowTable();
        DC_CustomerDataSource.testOutputsBySql.put('FROM ' + TABLE, output(
            new List<String>{ 'deviceId__c', 'pageUrl__c' },
            new List<List<Object>>{ new List<Object>{ 'd1', '/home' }, new List<Object>{ 'd2', '/loans' } }
        ));

        Map<String, Object> result = query('SELECT deviceId__c, pageUrl__c FROM ' + TABLE);

        Assert.areEqual('OK', result.get('status'));
        Assert.areEqual(2, result.get('rowCount'));
        Assert.areEqual(false, result.get('truncated'));
        Assert.areEqual('deviceId__c', ((List<Object>) result.get('columns'))[0]);
    }

    private static DC_CustomerDataQuery.Response queryWithTable(String sql, Boolean showTable) {
        DC_CustomerDataQuery.Request req = new DC_CustomerDataQuery.Request();
        req.sql = sql;
        req.showTable = showTable;
        return DC_CustomerDataQuery.query(new List<DC_CustomerDataQuery.Request>{ req })[0];
    }

    private static void stubPages(Integer rowCount) {
        List<List<Object>> rows = new List<List<Object>>();
        for (Integer i = 0; i < rowCount; i++) {
            rows.add(new List<Object>{ '2026-11-0' + (i + 1), '/page' + i });
        }
        DC_CustomerDataSource.testOutputsBySql.put('FROM ' + TABLE,
            output(new List<String>{ 'ssot__EngagementDateTm__c', 'pageUrl__c' }, rows));
    }

    @IsTest
    static void queryReturnsTableCardWhenAsked() {
        allowTable();
        stubPages(3);

        DC_CustomerDataQuery.Response res = queryWithTable('SELECT ssot__EngagementDateTm__c, pageUrl__c FROM ' + TABLE, true);

        Assert.isNotNull(res.table, 'Expected a table card');
        Assert.areEqual('Engagement Date Tm', res.table.columns[0].header);
        Assert.areEqual('/page1', res.table.rows[1].fields[1].value);
        Assert.isTrue(res.result.contains('"rowCount":3'), 'The agent still gets the rows as JSON');
    }

    @IsTest
    static void queryOmitsTableCardWhenNotAskedOrTooFewRows() {
        allowTable();
        stubPages(2);
        Assert.isNull(queryWithTable('SELECT pageUrl__c FROM ' + TABLE, false).table);
        Assert.isNull(queryWithTable('SELECT pageUrl__c FROM ' + TABLE, null).table);

        Assert.isNull(queryWithTable('SELECT pageUrl__c FROM ' + TABLE, true).table, 'Two rows are a sentence or a short list, not a card');

        stubPages(1);
        Assert.isNull(queryWithTable('SELECT pageUrl__c FROM ' + TABLE, true).table, 'One row is answered in a sentence');

        Assert.isNull(queryWithTable('DELETE FROM ' + TABLE, true).table, 'Rejected SQL has no table');
    }

    @IsTest
    static void queryReturnsDataCloudError() {
        allowTable();
        DC_CustomerDataSource.testFailure = 'Unknown column foo';
        Map<String, Object> result = query('SELECT foo FROM ' + TABLE);
        Assert.areEqual('ERROR', result.get('status'));
        Assert.areEqual('Unknown column foo', result.get('message'));
    }

    // --- query: client scope ---

    @IsTest
    static void queryReplacesClientTokenWithLinkedSourceIds() {
        allowTable();
        stubClientLinks(new List<List<Object>>{
            new List<Object>{ ACCOUNT_ID, LOCAL_SOURCE }, new List<Object>{ 'device-9', 'CumulusWeb' }
        });

        Map<String, Object> result = query(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', ACCOUNT_ID, 'Account');

        Assert.areEqual('OK', result.get('status'), 'Expected the query to succeed');
        Assert.areEqual(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN (\'' + ACCOUNT_ID + '\', \'device-9\') LIMIT 200',
            DC_CustomerDataSource.testLastSql);
    }

    @IsTest
    static void queryEscapesQuotesInLinkedIds() {
        allowTable();
        stubClientLinks(new List<List<Object>>{
            new List<Object>{ ACCOUNT_ID, LOCAL_SOURCE }, new List<Object>{ 'o\'brien', 'CumulusWeb' }
        });
        query('SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', ACCOUNT_ID, 'Account');
        Assert.isTrue(DC_CustomerDataSource.testLastSql.contains('\'o\'\'brien\''), DC_CustomerDataSource.testLastSql);
    }

    @IsTest
    static void queryClientTokenNeedsAnAccount() {
        allowTable();
        String sql = 'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)';
        Assert.areEqual('ERROR', query(sql, null, null).get('status'));
        Assert.areEqual('ERROR', query(sql, '006000000000001AAA', 'Opportunity').get('status'));
        Assert.areEqual('ERROR', query(sql, '001\' OR 1=1', 'Account').get('status'));
        Assert.isNull(DC_CustomerDataSource.testLastSql, 'Invalid context must not reach Data 360');
    }

    @IsTest
    static void queryClientTokenResolvesANamedAccountFromAnyPage() {
        allowTable();
        Account named = new Account(Name = 'Named Test Client');
        insert named;
        stubClientLinks(new List<List<Object>>{
            new List<Object>{ named.Id, LOCAL_SOURCE }, new List<Object>{ 'device-7', 'CumulusWeb' }
        });

        Map<String, Object> result = queryNamed(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', 'Named Test Client', null, null);

        Assert.areEqual('OK', result.get('status'), String.valueOf(result));
        Assert.isTrue(DC_CustomerDataSource.testLastSql.contains('\'device-7\''), DC_CustomerDataSource.testLastSql);
        Assert.isTrue(DC_CustomerDataSource.testLastSql.contains('\'' + named.Id + '\''), DC_CustomerDataSource.testLastSql);
    }

    // Salesforce does not match a person account's full name with a middle name against Name,
    // so the name is split into first, middle and last name instead.
    @IsTest
    static void queryNamedAccountFindsAPersonAccountWithAMiddleName() {
        List<RecordType> personTypes = [SELECT Id FROM RecordType WHERE SobjectType = 'Account' AND IsPersonType = true LIMIT 1];
        if (personTypes.isEmpty()) {
            return;
        }
        allowTable();
        Account julie = new Account(RecordTypeId = personTypes[0].Id, FirstName = 'Julie', MiddleName = 'E', LastName = 'Morris');
        Account otherJulie = new Account(RecordTypeId = personTypes[0].Id, FirstName = 'Julie', LastName = 'Morris');
        insert new List<Account>{ julie, otherJulie };
        stubClientLinks(new List<List<Object>>{
            new List<Object>{ julie.Id, LOCAL_SOURCE }, new List<Object>{ 'device-9', 'CumulusWeb' }
        });

        Map<String, Object> result = queryNamed(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', 'Julie E Morris', null, null);

        Assert.areEqual('OK', result.get('status'), String.valueOf(result));
        Assert.isTrue(DC_CustomerDataSource.testLastSql.contains('\'' + julie.Id + '\''), DC_CustomerDataSource.testLastSql);
        Assert.isTrue(DC_CustomerDataSource.testLastSql.contains('\'device-9\''), DC_CustomerDataSource.testLastSql);
    }

    @IsTest
    static void queryNamedAccountAsksWhichOneWhenNamesRepeat() {
        allowTable();
        insert new List<Account>{ new Account(Name = 'Twin Client'), new Account(Name = 'Twin Client') };

        Map<String, Object> result = queryNamed(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', 'Twin Client', ACCOUNT_ID, 'Account');

        Assert.areEqual('ERROR', result.get('status'));
        Assert.isTrue(((String) result.get('message')).contains('More than one account'), (String) result.get('message'));
        Assert.isNull(DC_CustomerDataSource.testLastSql, 'An ambiguous name must not reach Data 360');
    }

    @IsTest
    static void queryNamedAccountThatDoesNotExistIsError() {
        allowTable();
        Map<String, Object> result = queryNamed(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', 'No Such Client', ACCOUNT_ID, 'Account');
        Assert.areEqual('ERROR', result.get('status'));
        Assert.isTrue(((String) result.get('message')).contains('No account named'), (String) result.get('message'));
        Assert.isNull(DC_CustomerDataSource.testLastSql, 'An unknown name must not reach Data 360');
    }

    @IsTest
    static void queryClientTokenWithoutProfileIsError() {
        allowTable();
        Map<String, Object> result = query(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', ACCOUNT_ID, 'Account');
        Assert.areEqual('ERROR', result.get('status'));
        Assert.isTrue(((String) result.get('message')).contains('No Data 360 profile'));
    }

    @IsTest
    static void queryRefusesProfileLinkedToAnotherAccount() {
        // Same shape as a live profile linking two accounts: the open account, another account, and a device.
        allowTable();
        stubClientLinks(new List<List<Object>>{
            new List<Object>{ ACCOUNT_ID, LOCAL_SOURCE },
            new List<Object>{ OTHER_ACCOUNT_ID, LOCAL_SOURCE },
            new List<Object>{ 'device-9', 'CumulusWeb' }
        });

        Map<String, Object> result = query(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', ACCOUNT_ID, 'Account');

        Assert.areEqual('ERROR', result.get('status'));
        Assert.isTrue(((String) result.get('message')).contains('more than one account'), (String) result.get('message'));
        Assert.isFalse(DC_CustomerDataSource.testLastSql.contains(TABLE), 'Client data must not be queried');
    }

    @IsTest
    static void queryRefusesWhenLinkedRecordsMayBeTruncated() {
        allowTable();
        List<List<Object>> rows = new List<List<Object>>{ new List<Object>{ ACCOUNT_ID, LOCAL_SOURCE } };
        for (Integer i = 0; i < 199; i++) {
            rows.add(new List<Object>{ 'device-' + i, 'CumulusWeb' });
        }
        stubClientLinks(rows);

        Map<String, Object> result = query(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', ACCOUNT_ID, 'Account');

        Assert.areEqual('ERROR', result.get('status'));
        Assert.isFalse(DC_CustomerDataSource.testLastSql.contains(TABLE), 'Client data must not be queried');
    }

    @IsTest
    static void queryIgnoresAccountsFromOtherSalesforceConnectors() {
        // Identity resolution can merge accounts from other connectors into this profile.
        allowTable();
        stubClientLinks(new List<List<Object>>{
            new List<Object>{ ACCOUNT_ID, LOCAL_SOURCE },
            new List<Object>{ OTHER_ACCOUNT_ID, OTHER_SOURCE },
            new List<Object>{ 'device-9', 'CumulusWeb' }
        });

        Map<String, Object> result = query(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN ($CLIENT_IDS)', ACCOUNT_ID, 'Account');

        Assert.areEqual('OK', result.get('status'), 'Expected the query to succeed');
        Assert.areEqual(
            'SELECT pageUrl__c FROM ' + TABLE + ' WHERE deviceId__c IN (\'' + ACCOUNT_ID + '\', \'device-9\') LIMIT 200',
            DC_CustomerDataSource.testLastSql);
    }

    // --- response parsing ---

    @IsTest
    static void parseResponseOrdersColumnsAndReadsRowData() {
        DC_CustomerDataSource.Output out = DC_CustomerDataSource.parseResponse(
            '{"Metadata":{"b__c":{"type":"VARCHAR","placeInOrder":1},"a__c":{"type":"NUMBER","placeInOrder":0}},'
            + '"data":[{"rowData":["1","x"]},["2","y"]]}');

        Assert.areEqual('a__c', out.columns[0].name);
        Assert.areEqual('NUMBER', out.columns[0].sqlType);
        Assert.areEqual('b__c', out.columns[1].name);
        Assert.areEqual(2, out.rows.size());
        Assert.areEqual('x', out.rows[0][1]);
        Assert.areEqual('y', out.rows[1][1]);
    }
}
