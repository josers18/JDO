/**
 * Invocable behind the SearchCustomerContent action of the Data360Search and CustomerData360 subagents.
 * Runs a vector or hybrid search on one Data 360 search index from the DC_Agent_Search_Source__mdt
 * allowlist and returns the best matching chunks as one JSON string. A source with a client key is
 * limited to the client in scope, resolved the same way as $CLIENT_IDS in DC_CustomerDataQuery. The
 * agent never writes the SQL. Problems come back as status ERROR with a message.
 */
public with sharing class DC_CustomerContentSearch {
    private static final Integer DEFAULT_RESULTS = 5;
    private static final Integer MAX_RESULTS = 10;
    private static final Integer MAX_QUERY_LENGTH = 500;
    // The client filter runs after the search, so client sources search wide enough to reach the client's chunks.
    private static final Integer CLIENT_CANDIDATES = 5000;
    private static final Integer DOCUMENT_CANDIDATES = 50;
    private static final Pattern IDENTIFIER = Pattern.compile('^[A-Za-z0-9_]+$');

    public class Request {
        @InvocableVariable(label='Source' description='Name of the content to search, such as Client_Conversations or Product_Catalog' required=true)
        public String source;

        @InvocableVariable(label='Query' description='What to look for, in the banker\'s own words' required=true)
        public String query;

        @InvocableVariable(label='Customer Name' description='Full name of the client the banker asked about. Leave empty to use the Account in context. Used only by client sources.')
        public String customerName;

        @InvocableVariable(label='Current Record Id' description='Id of the record the user is viewing')
        public String currentRecordId;

        @InvocableVariable(label='Current Object API Name' description='Object API name of the current record, such as Account')
        public String currentObjectApiName;

        @InvocableVariable(label='Max Results' description='How many passages to return, 1 to 10. Defaults to 5.')
        public Integer maxResults;
    }

    public class Response {
        @InvocableVariable(label='Search Result' description='JSON with status, message, source and results, each with text, score and reference (file name or record Id)')
        public String result;
    }

    public class Hit {
        public String text;
        public Decimal score;
        public String reference;
    }

    public class Result {
        public String status;
        public String message;
        public String source;
        public List<Hit> results = new List<Hit>();
    }

    private class SearchException extends Exception {}

    @TestVisible private static List<DC_Agent_Search_Source__mdt> testSources;

    @InvocableMethod(label='Search Customer Content' description='Searches one Data 360 search index, such as client conversation summaries, KYC forms, product sheets or bank documents, and returns the best matching passages')
    public static List<Response> search(List<Request> requests) {
        List<Response> responses = new List<Response>();
        for (Request req : requests) {
            Response res = new Response();
            res.result = JSON.serialize(run(req));
            responses.add(res);
        }
        return responses;
    }

    private static Result run(Request req) {
        Result r = new Result();
        r.source = req.source;
        try {
            DC_Agent_Search_Source__mdt src = sourceNamed(req.source);
            r.source = src.DeveloperName;
            r.results = hits(DC_CustomerDataSource.execute(statement(src, req)));
            r.status = 'OK';
            if (r.results.isEmpty()) {
                r.message = 'No matching passages were found in ' + src.DeveloperName + '.';
            }
        } catch (SearchException e) {
            r.status = 'ERROR';
            r.message = e.getMessage();
        } catch (DC_CustomerDataQuery.QueryRejectedException e) {
            r.status = 'ERROR';
            r.message = e.getMessage();
        } catch (DC_CustomerDataSource.DataCloudException e) {
            r.status = 'ERROR';
            r.message = e.getMessage();
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'DC_CustomerContentSearch: ' + e.getTypeName() + ': ' + e.getMessage());
            r.status = 'ERROR';
            r.message = 'The Data 360 search failed.';
        }
        return r;
    }

    private static DC_Agent_Search_Source__mdt sourceNamed(String name) {
        List<DC_Agent_Search_Source__mdt> sources = Test.isRunningTest() && testSources != null
            ? testSources
            : [
                SELECT DeveloperName, Index_Name__c, Search_Type__c, Source_DMO__c, Client_Key_Field__c
                FROM DC_Agent_Search_Source__mdt
                ORDER BY DeveloperName
            ];
        List<String> names = new List<String>();
        for (DC_Agent_Search_Source__mdt src : sources) {
            if (String.isNotBlank(name) && src.DeveloperName.equalsIgnoreCase(name.trim())) {
                return src;
            }
            names.add(src.DeveloperName);
        }
        throw new SearchException('Unknown source "' + name + '". Use one of: ' + String.join(names, ', ') + '.');
    }

    @TestVisible
    private static String statement(DC_Agent_Search_Source__mdt src, Request req) {
        String query = req.query == null ? '' : req.query.normalizeSpace();
        if (String.isBlank(query)) {
            throw new SearchException('Say what to search for.');
        }
        query = query.left(MAX_QUERY_LENGTH);
        String index = identifier(src.Index_Name__c);
        Boolean hybrid = 'Hybrid'.equalsIgnoreCase(src.Search_Type__c);
        Boolean clientScoped = String.isNotBlank(src.Client_Key_Field__c);
        Integer n = req.maxResults == null || req.maxResults < 1 ? DEFAULT_RESULTS : Math.min(req.maxResults, MAX_RESULTS);

        String sql = 'SELECT c.Chunk__c AS text, v.' + (hybrid ? 'hybrid_score__c' : 'score__c')
            + ' AS score, c.SourceRecordId__c AS reference FROM ' + (hybrid ? 'hybrid_search' : 'vector_search')
            + '(TABLE(' + index + '_index__dlm), ' + quote(query) + ', \'\', '
            + (clientScoped ? CLIENT_CANDIDATES : DOCUMENT_CANDIDATES) + ') v'
            + ' JOIN ' + index + '_chunk__dlm c ON v.RecordId__c = c.RecordId__c';
        if (clientScoped) {
            String clientIds = DC_CustomerDataQuery.clientIds(req.customerName, req.currentRecordId, req.currentObjectApiName);
            sql += ' JOIN ' + identifier(src.Source_DMO__c) + ' s ON c.SourceRecordId__c = s.Id__c'
                + ' WHERE s.' + identifier(src.Client_Key_Field__c) + ' IN (' + clientIds + ')';
        }
        return sql + ' ORDER BY score DESC LIMIT ' + n;
    }

    private static List<Hit> hits(DC_CustomerDataSource.Output out) {
        Map<String, Integer> position = new Map<String, Integer>();
        for (Integer i = 0; i < out.columns.size(); i++) {
            position.put(out.columns[i].name.toLowerCase(), i);
        }
        List<Hit> found = new List<Hit>();
        for (List<Object> row : out.rows) {
            Hit h = new Hit();
            // Interaction summaries are stored HTML-escaped.
            String text = cell(row, position.get('text'));
            h.text = text == null ? null : text.unescapeHtml4();
            String score = cell(row, position.get('score'));
            // Indirect through String: Decimal.valueOf(Double) keeps float artifacts.
            h.score = score == null ? null : Decimal.valueOf(score).setScale(3);
            String reference = cell(row, position.get('reference'));
            // Document chunks carry a file path; keep only the file name for citations.
            h.reference = reference != null && reference.contains('/') ? reference.substringAfterLast('/') : reference;
            found.add(h);
        }
        return found;
    }

    private static String cell(List<Object> row, Integer i) {
        return i == null || i >= row.size() || row[i] == null ? null : String.valueOf(row[i]);
    }

    private static String identifier(String value) {
        if (String.isBlank(value) || !IDENTIFIER.matcher(value).matches()) {
            throw new SearchException('The search source is not configured correctly.');
        }
        return value;
    }

    private static String quote(String value) {
        return '\'' + value.replace('\'', '\'\'') + '\'';
    }
}
