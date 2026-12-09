/**
 * Shared Data 360 access for the CustomerData360 actions: the allowlist of customer-ready
 * tables (DC_Agent_Data_Source__mdt) and the one place that runs Data Cloud SQL. Tests
 * replace both through the @TestVisible hooks below.
 */
public with sharing class DC_CustomerDataSource {
    public static final Integer MAX_ROWS = 200;

    public class DataCloudException extends Exception {}

    public class AllowedTable {
        public String dmoName;
        public String label;
        public String category;
        public String connectors;
    }

    public class ColumnInfo implements Comparable {
        public String name;
        public String sqlType;
        public Integer position;

        public Integer compareTo(Object other) {
            return position - ((ColumnInfo) other).position;
        }
    }

    public class Output {
        public List<ColumnInfo> columns = new List<ColumnInfo>();
        public List<List<Object>> rows = new List<List<Object>>();
    }

    @TestVisible private static List<AllowedTable> testAllowlist;
    @TestVisible private static Map<String, Output> testOutputsBySql = new Map<String, Output>();
    @TestVisible private static String testFailure;
    @TestVisible private static String testLastSql;

    public static List<AllowedTable> allowlist() {
        if (Test.isRunningTest() && testAllowlist != null) {
            return testAllowlist;
        }
        List<AllowedTable> tables = new List<AllowedTable>();
        for (DC_Agent_Data_Source__mdt rec : [
            SELECT DMO_API_Name__c, Label, Category__c, Connector_Types__c
            FROM DC_Agent_Data_Source__mdt
            ORDER BY DMO_API_Name__c
        ]) {
            AllowedTable t = new AllowedTable();
            t.dmoName = rec.DMO_API_Name__c;
            t.label = rec.Label;
            t.category = rec.Category__c;
            t.connectors = rec.Connector_Types__c;
            tables.add(t);
        }
        return tables;
    }

    /** Lower-cased DMO names, for case-insensitive checks against SQL. */
    public static Set<String> allowedNames() {
        Set<String> names = new Set<String>();
        for (AllowedTable t : allowlist()) {
            names.add(t.dmoName.toLowerCase());
        }
        return names;
    }

    /** Runs Data Cloud SQL. Throws DataCloudException with the platform's message on failure. */
    public static Output execute(String sql) {
        if (Test.isRunningTest()) {
            testLastSql = sql;
            if (testFailure != null) {
                throw new DataCloudException(testFailure);
            }
            for (String fragment : testOutputsBySql.keySet()) {
                if (sql.contains(fragment)) {
                    return testOutputsBySql.get(fragment);
                }
            }
            return new Output();
        }
        ConnectApi.CdpQueryInput input = new ConnectApi.CdpQueryInput();
        input.sql = sql;
        try {
            return parseResponse(JSON.serialize(ConnectApi.CdpQuery.queryAnsiSqlV2(input)));
        } catch (ConnectApi.ConnectApiException e) {
            throw new DataCloudException(e.getMessage());
        }
    }

    /**
     * Reads column metadata and rows from the serialized query response. Keys are matched
     * case-insensitively because JSON.serialize of ConnectApi types can emit camelCase or
     * PascalCase names.
     */
    @TestVisible
    private static Output parseResponse(String body) {
        Output out = new Output();
        Map<String, Object> root = (Map<String, Object>) JSON.deserializeUntyped(body);
        Map<String, Object> meta = asMap(pick(root, 'metadata'));
        if (meta != null) {
            for (String name : meta.keySet()) {
                Map<String, Object> col = asMap(meta.get(name));
                if (col == null) {
                    continue;
                }
                ColumnInfo c = new ColumnInfo();
                c.name = name;
                Object sqlType = pick(col, 'type');
                c.sqlType = sqlType == null ? null : String.valueOf(sqlType);
                Object place = pick(col, 'placeInOrder');
                c.position = place == null ? 0 : Integer.valueOf(String.valueOf(place));
                out.columns.add(c);
            }
            out.columns.sort();
        }
        List<Object> data = asList(pick(root, 'data'));
        if (data != null) {
            for (Object rowObj : data) {
                List<Object> cells = rowObj instanceof List<Object>
                    ? (List<Object>) rowObj
                    : asList(pick(asMap(rowObj), 'rowData'));
                out.rows.add(cells == null ? new List<Object>() : cells);
            }
        }
        return out;
    }

    private static Object pick(Map<String, Object> m, String key) {
        if (m == null) {
            return null;
        }
        for (String k : m.keySet()) {
            if (k != null && k.equalsIgnoreCase(key)) {
                return m.get(k);
            }
        }
        return null;
    }

    private static Map<String, Object> asMap(Object o) {
        return o instanceof Map<String, Object> ? (Map<String, Object>) o : null;
    }

    private static List<Object> asList(Object o) {
        return o instanceof List<Object> ? (List<Object>) o : null;
    }
}
