@IsTest
private class DC_CustomerContentSearchTest {
    private static final String ACCOUNT_ID = '001000000000001AAA';
    private static final String LOCAL_SOURCE = 'Salesforce_Home';

    private static DC_Agent_Search_Source__mdt source(String name, String index, String type, String dmo, String clientKey) {
        return new DC_Agent_Search_Source__mdt(
            DeveloperName = name, Index_Name__c = index, Search_Type__c = type,
            Source_DMO__c = dmo, Client_Key_Field__c = clientKey);
    }

    private static void useSources() {
        DC_CustomerContentSearch.testSources = new List<DC_Agent_Search_Source__mdt>{
            source('Client_Conversations', 'InteractionSummary_Home', 'Vector', 'InteractionSummary_Home__dlm', 'AccountId__c'),
            source('Product_Catalog', 'Cumulus_Products', 'Hybrid', 'Cumulus_Products__dlm', null)
        };
    }

    private static DC_CustomerDataSource.Output output(List<String> columns, List<List<Object>> rows) {
        DC_CustomerDataSource.Output out = new DC_CustomerDataSource.Output();
        Integer position = 0;
        for (String name : columns) {
            DC_CustomerDataSource.ColumnInfo c = new DC_CustomerDataSource.ColumnInfo();
            c.name = name;
            c.position = position++;
            out.columns.add(c);
        }
        out.rows = rows;
        return out;
    }

    private static void stubClientLinks() {
        DC_CustomerDataSource.testOutputsBySql.put('SELECT UnifiedRecordId__c',
            output(new List<String>{ 'UnifiedRecordId__c' }, new List<List<Object>>{ new List<Object>{ 'U-1' } }));
        DC_CustomerDataSource.testOutputsBySql.put('SELECT SourceRecordId__c',
            output(new List<String>{ 'SourceRecordId__c', 'ssot__DataSourceId__c' }, new List<List<Object>>{
                new List<Object>{ ACCOUNT_ID, LOCAL_SOURCE }, new List<Object>{ 'device-9', 'CumulusWeb' }
            }));
    }

    private static Map<String, Object> search(String sourceName, String query, String recordId, String objectApiName) {
        DC_CustomerContentSearch.Request req = new DC_CustomerContentSearch.Request();
        req.source = sourceName;
        req.query = query;
        req.currentRecordId = recordId;
        req.currentObjectApiName = objectApiName;
        String json = DC_CustomerContentSearch.search(new List<DC_CustomerContentSearch.Request>{ req })[0].result;
        return (Map<String, Object>) System.JSON.deserializeUntyped(json);
    }

    @IsTest
    static void documentSourceRunsHybridSearchWithoutClientFilter() {
        useSources();
        DC_CustomerDataSource.testOutputsBySql.put('AS reference', output(
            new List<String>{ 'text', 'score', 'reference' },
            new List<List<Object>>{ new List<Object>{ 'Intro APR 6.99%', 0.88081872463, 'rag_files/cumulus_products/Cumulus_HELOC.pdf' } }));

        Map<String, Object> result = search('product_catalog', 'HELOC intro APR', null, null);

        Assert.areEqual('OK', result.get('status'), String.valueOf(result));
        Assert.areEqual('Product_Catalog', result.get('source'));
        Assert.areEqual(
            'SELECT c.Chunk__c AS text, v.hybrid_score__c AS score, c.SourceRecordId__c AS reference'
            + ' FROM hybrid_search(TABLE(Cumulus_Products_index__dlm), \'HELOC intro APR\', \'\', 50) v'
            + ' JOIN Cumulus_Products_chunk__dlm c ON v.RecordId__c = c.RecordId__c ORDER BY score DESC LIMIT 5',
            DC_CustomerDataSource.testLastSql);
        Map<String, Object> hit = (Map<String, Object>) ((List<Object>) result.get('results'))[0];
        Assert.areEqual('Intro APR 6.99%', hit.get('text'));
        Assert.areEqual(0.881, hit.get('score'));
        Assert.areEqual('Cumulus_HELOC.pdf', hit.get('reference'), 'File paths are shortened to the file name');
    }

    @IsTest
    static void clientSourceFiltersToTheClientsLinkedIds() {
        useSources();
        stubClientLinks();

        Map<String, Object> result = search('Client_Conversations', 'loan', ACCOUNT_ID, 'Account');

        Assert.areEqual('OK', result.get('status'), String.valueOf(result));
        String sql = DC_CustomerDataSource.testLastSql;
        Assert.isTrue(sql.contains('vector_search(TABLE(InteractionSummary_Home_index__dlm), \'loan\', \'\', 5000) v'), sql);
        Assert.isTrue(sql.contains(' JOIN InteractionSummary_Home__dlm s ON c.SourceRecordId__c = s.Id__c'
            + ' WHERE s.AccountId__c IN (\'' + ACCOUNT_ID + '\', \'device-9\')'), sql);
        Assert.areEqual('No matching passages were found in Client_Conversations.', result.get('message'));
    }

    @IsTest
    static void clientSourceNeedsAClient() {
        useSources();
        Map<String, Object> result = search('Client_Conversations', 'loan', null, null);
        Assert.areEqual('ERROR', result.get('status'));
        Assert.isNull(DC_CustomerDataSource.testLastSql, 'No client must not reach Data 360');
    }

    @IsTest
    static void queryIsEscapedAndResultsAreCapped() {
        useSources();
        DC_CustomerContentSearch.Request req = new DC_CustomerContentSearch.Request();
        req.source = 'Product_Catalog';
        req.query = 'it\'s a\n card';
        req.maxResults = 50;
        DC_CustomerContentSearch.search(new List<DC_CustomerContentSearch.Request>{ req });
        String sql = DC_CustomerDataSource.testLastSql;
        Assert.isTrue(sql.contains('\'it\'\'s a card\''), sql);
        Assert.isTrue(sql.endsWith('LIMIT 10'), sql);
    }

    @IsTest
    static void unknownSourceListsTheValidNames() {
        useSources();
        Map<String, Object> result = search('Emails', 'anything', null, null);
        Assert.areEqual('ERROR', result.get('status'));
        Assert.isTrue(((String) result.get('message')).contains('Client_Conversations, Product_Catalog'), (String) result.get('message'));
    }

    @IsTest
    static void blankQueryAndBadConfigAreRejected() {
        useSources();
        Assert.areEqual('ERROR', search('Product_Catalog', '  ', null, null).get('status'));
        DC_CustomerContentSearch.testSources = new List<DC_Agent_Search_Source__mdt>{
            source('Broken', 'Bad Index; DROP', 'Vector', null, null)
        };
        Assert.areEqual('ERROR', search('Broken', 'x', null, null).get('status'));
        Assert.isNull(DC_CustomerDataSource.testLastSql, 'Rejected requests must not reach Data 360');
    }

    @IsTest
    static void dataCloudErrorIsPassedThrough() {
        useSources();
        DC_CustomerDataSource.testFailure = 'index not found';
        Map<String, Object> result = search('Product_Catalog', 'cards', null, null);
        Assert.areEqual('ERROR', result.get('status'));
        Assert.areEqual('index not found', result.get('message'));
    }

    @IsTest
    static void deployedSourcesLoad() {
        DC_CustomerContentSearch.Request req = new DC_CustomerContentSearch.Request();
        req.source = 'Product_Catalog';
        req.query = 'checking fees';
        DC_CustomerContentSearch.search(new List<DC_CustomerContentSearch.Request>{ req });
        Assert.isTrue(DC_CustomerDataSource.testLastSql.contains('Cumulus_Products_index__dlm'), DC_CustomerDataSource.testLastSql);
    }
}
