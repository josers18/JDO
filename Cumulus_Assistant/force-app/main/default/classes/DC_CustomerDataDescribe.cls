/**
 * Invocable behind the CustomerData360 subagent's DescribeCustomerData action. Finds
 * allowlisted customer-ready tables by keyword and returns their columns, so the agent
 * writes SQL with real table and column names. Problems come back as status ERROR
 * instead of exceptions.
 */
public with sharing class DC_CustomerDataDescribe {
    private static final Integer MAX_TABLES = 8;
    private static final Integer MAX_TERMS = 5;

    public class Request {
        @InvocableVariable(label='Keyword' description='One or two words describing the data, such as web, trades, transactions, profile or activity' required=true)
        public String keyword;
    }

    public class Response {
        @InvocableVariable(label='Catalog' description='JSON with status, message and the matching tables with their columns')
        public String catalog;
    }

    public class TableInfo {
        public String name;
        public String label;
        public String category;
        public String connectors;
        public List<DC_CustomerDataSource.ColumnInfo> columns;
        public String error;
    }

    public class Catalog {
        public String status;
        public String message;
        public List<TableInfo> tables = new List<TableInfo>();
    }

    @InvocableMethod(label='Describe Customer Data' description='Finds customer-ready Data 360 tables matching a keyword and returns their columns')
    public static List<Response> describe(List<Request> requests) {
        List<Response> responses = new List<Response>();
        for (Request req : requests) {
            Response res = new Response();
            res.catalog = JSON.serialize(catalogFor(req == null ? null : req.keyword));
            responses.add(res);
        }
        return responses;
    }

    private static Catalog catalogFor(String keyword) {
        Catalog cat = new Catalog();
        List<String> terms = searchTerms(keyword);
        if (terms.isEmpty()) {
            cat.status = 'ERROR';
            cat.message = 'Give a keyword, such as web, trades, transactions or profile.';
            return cat;
        }
        cat.status = 'OK';
        // Prefer tables matching every term; fall back to tables matching any term.
        List<DC_CustomerDataSource.AllowedTable> matches = matching(terms, true);
        if (matches.isEmpty()) {
            matches = matching(terms, false);
        }
        if (matches.isEmpty()) {
            cat.message = 'No customer data tables match "' + keyword.trim() + '". Try a broader keyword.';
            return cat;
        }
        if (matches.size() > MAX_TABLES) {
            cat.message = matches.size() + ' tables match; showing the first ' + MAX_TABLES + '. Use a narrower keyword to see the rest.';
        }
        for (Integer i = 0; i < matches.size() && i < MAX_TABLES; i++) {
            cat.tables.add(describeTable(matches[i]));
        }
        return cat;
    }

    private static List<String> searchTerms(String keyword) {
        List<String> terms = new List<String>();
        if (String.isBlank(keyword)) {
            return terms;
        }
        for (String part : keyword.toLowerCase().split('\\s+')) {
            if (String.isNotBlank(part) && terms.size() < MAX_TERMS) {
                terms.add(part);
            }
        }
        return terms;
    }

    private static List<DC_CustomerDataSource.AllowedTable> matching(List<String> terms, Boolean requireAll) {
        List<DC_CustomerDataSource.AllowedTable> found = new List<DC_CustomerDataSource.AllowedTable>();
        for (DC_CustomerDataSource.AllowedTable t : DC_CustomerDataSource.allowlist()) {
            String haystack = (t.dmoName + ' ' + t.label + ' ' + t.category + ' ' + t.connectors).toLowerCase();
            Integer hits = 0;
            for (String term : terms) {
                if (haystack.contains(term) || haystack.contains(singular(term))) {
                    hits++;
                }
            }
            if (requireAll ? hits == terms.size() : hits > 0) {
                found.add(t);
            }
        }
        return found;
    }

    // Table names are mostly singular ("ssot__Case__dlm"), but users ask in plurals ("cases").
    private static String singular(String term) {
        if (term.length() > 4 && term.endsWith('ies')) {
            return term.left(term.length() - 3) + 'y';
        }
        if (term.length() > 3 && term.endsWith('s') && !term.endsWith('ss')) {
            return term.left(term.length() - 1);
        }
        return term;
    }

    private static TableInfo describeTable(DC_CustomerDataSource.AllowedTable t) {
        TableInfo info = new TableInfo();
        info.name = t.dmoName;
        info.label = t.label;
        info.category = t.category;
        info.connectors = t.connectors;
        try {
            // One row is enough to read the column list; the row itself is discarded.
            info.columns = DC_CustomerDataSource.execute('SELECT * FROM ' + t.dmoName + ' LIMIT 1').columns;
        } catch (DC_CustomerDataSource.DataCloudException e) {
            info.error = e.getMessage();
        }
        return info;
    }
}
