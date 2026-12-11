/**
 * Invocable behind the CustomerData360 subagent's QueryCustomerData action. Runs one
 * read-only SELECT against allowlisted customer-ready tables and returns JSON in `result`.
 * Rejected SQL comes back as status ERROR with a message the agent can act on.
 *
 * Client scope: the token $CLIENT_IDS is replaced with the quoted source record IDs that
 * Data 360 identity resolution links to the account in context, limited to that account's
 * own Salesforce connector. Refuses when the profile links another account from the same
 * connector. Queries without the token are not limited to one client.
 *
 * When showTable is true and three or more rows come back, `table` also carries the rows as a
 * DC_QueryTable card, which the agent renders with the dcQueryTableCard widget.
 *
 * When customerName is set, the Account is found by that name (among Accounts the running
 * user can see) instead of using the current record, so questions work from any page.
 *
 * The allowlist keeps the agent on customer-ready data. It is a scope control, not a
 * security boundary: Data 360 SQL runs with the running user's Data Cloud permissions.
 */
public with sharing class DC_CustomerDataQuery {
    private static final String CLIENT_TOKEN = '$CLIENT_IDS';
    private static final String LINK_TABLE = 'UnifiedLinkssotAccountAcc__dlm';
    private static final Integer MAX_CLIENT_SOURCE_IDS = 200;
    // Two or fewer rows read better as sentences or a short list than as a card.
    private static final Integer MIN_TABLE_ROWS = 3;

    private static final Pattern STARTS_READ = Pattern.compile('(?i)^(select|with)\\s');
    private static final Pattern MUTATING = Pattern.compile('(?i)\\b(insert|update|delete|merge|drop|truncate|alter|create|exec|execute|call|grant|revoke)\\b');
    private static final Pattern SELECT_STAR = Pattern.compile('(?i)\\bselect\\s+(distinct\\s+)?\\*');
    // Whole identifiers containing a double underscore. Those not ending in __c are Data 360 tables.
    private static final Pattern DUNDER_NAME = Pattern.compile('(?i)\\b[a-z0-9_]*__[a-z0-9_]+\\b');
    private static final Pattern LIMIT_NUMBER = Pattern.compile('(?i)\\blimit\\s+(\\d+)');
    private static final Pattern ENDS_WITH_LIMIT = Pattern.compile('(?i)\\blimit\\s+\\d+(\\s+offset\\s+\\d+)?\\s*$');
    private static final Pattern RECORD_ID = Pattern.compile('^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$');

    public class Request {
        @InvocableVariable(label='SQL' description='One read-only SELECT over customer-ready tables found with DescribeCustomerData. Name the columns you need. Put $CLIENT_IDS in an IN filter to limit rows to the client in context. Returns up to 200 rows.' required=true)
        public String sql;

        @InvocableVariable(label='Current Record Id' description='Id of the record the user is viewing. Used to resolve $CLIENT_IDS.')
        public String currentRecordId;

        @InvocableVariable(label='Current Object API Name' description='Object API name of the current record, such as Account.')
        public String currentObjectApiName;

        @InvocableVariable(label='Customer Name' description='Name of the client the user asked about. When set, $CLIENT_IDS is resolved from the Account with this name instead of the current record.')
        public String customerName;

        @InvocableVariable(label='Show Table' description='True on the query whose rows you will present to the user; returns them as a table card. False for helper queries such as counts or name lookups.')
        public Boolean showTable;
    }

    public class Response {
        @InvocableVariable(label='Result' description='JSON with status, message, columns, rows, rowCount and truncated')
        public String result;

        @InvocableVariable(label='Table' description='The rows as a table card. Set only when showTable is true and the query returns two or more rows.')
        public DC_QueryTable.TableCard table;
    }

    public class Result {
        public String status;
        public String message;
        public Integer rowCount;
        public Boolean truncated;
        public List<String> columns;
        public List<List<Object>> rows;
    }

    public class QueryRejectedException extends Exception {}

    @InvocableMethod(label='Query Customer Data' description='Runs read-only Data 360 SQL over customer-ready tables, optionally limited to the client in context')
    public static List<Response> query(List<Request> requests) {
        List<Response> responses = new List<Response>();
        for (Request req : requests) {
            Response res = new Response();
            Result result = req == null
                ? failure('Missing request.')
                : run(req.sql, req.currentRecordId, req.currentObjectApiName, req.customerName);
            res.result = JSON.serialize(result);
            if (req != null && req.showTable == true && result.status == 'OK' && result.rowCount >= MIN_TABLE_ROWS) {
                res.table = DC_QueryTable.build(result.columns, result.rows, result.truncated);
            }
            responses.add(res);
        }
        return responses;
    }

    private static Result run(String sql, String currentRecordId, String currentObjectApiName, String customerName) {
        try {
            String statement = checkedStatement(sql);
            if (statement.contains(CLIENT_TOKEN)) {
                String clientIds = String.isBlank(customerName)
                    ? clientIdList(currentRecordId, currentObjectApiName)
                    : clientIdList(namedAccountId(customerName), 'Account');
                statement = statement.replace(CLIENT_TOKEN, clientIds);
            }
            return toResult(DC_CustomerDataSource.execute(statement));
        } catch (QueryRejectedException e) {
            return failure(e.getMessage());
        } catch (DC_CustomerDataSource.DataCloudException e) {
            return failure(e.getMessage());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'DC_CustomerDataQuery: ' + e.getTypeName() + ': ' + e.getMessage());
            return failure('The Data 360 query failed.');
        }
    }

    /** Validates the SQL and returns it with a LIMIT, or throws QueryRejectedException. */
    private static String checkedStatement(String sql) {
        if (String.isBlank(sql)) {
            throw new QueryRejectedException('Write a SQL statement.');
        }
        String stmt = sql.trim();
        if (stmt.endsWith(';')) {
            stmt = stmt.substring(0, stmt.length() - 1).trim();
        }
        if (!STARTS_READ.matcher(stmt).find() || MUTATING.matcher(stmt).find()) {
            throw new QueryRejectedException('Only read-only SELECT statements are allowed.');
        }
        if (stmt.contains(';') || stmt.contains('"') || stmt.contains('`') || stmt.contains('--') || stmt.contains('/*')) {
            throw new QueryRejectedException('Use one statement, with no quoted identifiers or comments.');
        }
        if (SELECT_STAR.matcher(stmt).find()) {
            throw new QueryRejectedException('Name the columns you need instead of SELECT *.');
        }
        Set<String> allowed = DC_CustomerDataSource.allowedNames();
        Matcher names = DUNDER_NAME.matcher(stmt);
        while (names.find()) {
            String name = names.group().toLowerCase();
            if (!name.endsWith('__c') && !allowed.contains(name)) {
                throw new QueryRejectedException(names.group() + ' is not a customer-ready table. Use DescribeCustomerData to find table names.');
            }
        }
        Matcher limits = LIMIT_NUMBER.matcher(stmt);
        while (limits.find()) {
            if (Integer.valueOf(limits.group(1)) > DC_CustomerDataSource.MAX_ROWS) {
                throw new QueryRejectedException('Use LIMIT ' + DC_CustomerDataSource.MAX_ROWS + ' or less.');
            }
        }
        return ENDS_WITH_LIMIT.matcher(stmt).find() ? stmt : stmt + ' LIMIT ' + DC_CustomerDataSource.MAX_ROWS;
    }

    /** Quoted, comma-separated source record IDs linked to the account's unified profile. */
    private static String clientIdList(String recordId, String objectApiName) {
        if (String.isBlank(recordId) || !'Account'.equalsIgnoreCase(objectApiName)) {
            throw new QueryRejectedException('Open a client account before asking about this client.');
        }
        String accountId = recordId.trim();
        if (!RECORD_ID.matcher(accountId).matches()) {
            throw new QueryRejectedException('The account Id in context is not valid.');
        }
        DC_CustomerDataSource.Output linked = DC_CustomerDataSource.execute(
            'SELECT UnifiedRecordId__c FROM ' + LINK_TABLE
            + ' WHERE SourceRecordId__c = ' + quote(accountId) + ' LIMIT 1'
        );
        if (linked.rows.isEmpty() || linked.rows[0].isEmpty() || linked.rows[0][0] == null) {
            throw new QueryRejectedException('No Data 360 profile is linked to this account.');
        }
        DC_CustomerDataSource.Output sources = DC_CustomerDataSource.execute(
            'SELECT SourceRecordId__c, ssot__DataSourceId__c FROM ' + LINK_TABLE
            + ' WHERE UnifiedRecordId__c = ' + quote(String.valueOf(linked.rows[0][0]))
            + ' LIMIT ' + MAX_CLIENT_SOURCE_IDS
        );
        // A full page may hide another account's link, so refuse rather than guess.
        if (sources.rows.size() >= MAX_CLIENT_SOURCE_IDS) {
            throw new QueryRejectedException('This client has too many linked records to scope to one account.');
        }
        // Identity resolution can merge accounts from other Salesforce connectors into this profile.
        // Only accounts from the open account's own connector belong to this client.
        String openAccountKey = accountId.left(15);
        String ownSource = null;
        for (List<Object> row : sources.rows) {
            if (!row.isEmpty() && row[0] != null && isAccountId(String.valueOf(row[0]))
                && String.valueOf(row[0]).left(15) == openAccountKey && row.size() > 1 && row[1] != null) {
                ownSource = String.valueOf(row[1]);
            }
        }
        if (ownSource == null) {
            throw new QueryRejectedException('No Data 360 profile is linked to this account.');
        }
        List<String> quoted = new List<String>();
        for (List<Object> row : sources.rows) {
            if (row.isEmpty() || row[0] == null) {
                continue;
            }
            String sourceId = String.valueOf(row[0]);
            String source = row.size() > 1 && row[1] != null ? String.valueOf(row[1]) : null;
            if (isAccountId(sourceId)) {
                if (sourceId.left(15) == openAccountKey) {
                    quoted.add(quote(sourceId));
                } else if (source == ownSource) {
                    throw new QueryRejectedException('This client\'s Data 360 profile links more than one account, so its data cannot be limited to this account.');
                }
                continue;
            }
            quoted.add(quote(sourceId));
        }
        if (quoted.isEmpty()) {
            throw new QueryRejectedException('No Data 360 profile is linked to this account.');
        }
        return String.join(quoted, ', ');
    }

    /** Finds the one Account the running user can see with this name, or asks which one is meant. */
    public static String namedAccountId(String customerName) {
        String name = customerName.trim();
        List<Account> found = [SELECT Id, Name FROM Account WHERE Name = :name ORDER BY Name LIMIT 6];
        if (found.isEmpty()) {
            found = personAccountsNamed(name);
        }
        if (found.isEmpty()) {
            String pattern = '%' + name + '%';
            found = [SELECT Id, Name FROM Account WHERE Name LIKE :pattern ORDER BY Name LIMIT 6];
        }
        if (found.isEmpty()) {
            throw new QueryRejectedException('No account named "' + name + '" was found. Ask the banker for the full client name.');
        }
        if (found.size() > 1) {
            List<String> names = new List<String>();
            for (Account a : found) {
                names.add(a.Name + ' (' + a.Id + ')');
            }
            throw new QueryRejectedException('More than one account matches "' + name + '": ' + String.join(names, '; ') + '. Ask the banker which one they mean.');
        }
        return found[0].Id;
    }

    /**
     * Person accounts with a middle name do not match their full name on Account.Name, so match
     * "First [Middle...] Last" on the name fields. Needs person accounts and middle names enabled.
     */
    private static List<Account> personAccountsNamed(String name) {
        List<String> parts = name.split('\\s+');
        if (parts.size() < 2) {
            return new List<Account>();
        }
        String first = parts[0];
        String last = parts[parts.size() - 1];
        if (parts.size() == 2) {
            return [SELECT Id, Name FROM Account WHERE FirstName = :first AND LastName = :last ORDER BY Name LIMIT 6];
        }
        List<String> middleParts = new List<String>();
        for (Integer i = 1; i < parts.size() - 1; i++) {
            middleParts.add(parts[i]);
        }
        String middle = String.join(middleParts, ' ');
        return [SELECT Id, Name FROM Account WHERE FirstName = :first AND MiddleName = :middle AND LastName = :last ORDER BY Name LIMIT 6];
    }

    private static Boolean isAccountId(String value) {
        return value.startsWith('001') && RECORD_ID.matcher(value).matches();
    }

    private static String quote(String value) {
        return '\'' + value.replace('\'', '\'\'') + '\'';
    }

    private static Result toResult(DC_CustomerDataSource.Output out) {
        Result r = new Result();
        r.status = 'OK';
        r.columns = new List<String>();
        for (DC_CustomerDataSource.ColumnInfo c : out.columns) {
            r.columns.add(c.name);
        }
        r.rows = out.rows;
        r.rowCount = out.rows.size();
        r.truncated = r.rowCount >= DC_CustomerDataSource.MAX_ROWS;
        if (r.truncated) {
            r.message = 'Showing the first ' + DC_CustomerDataSource.MAX_ROWS + ' rows. Narrow the query to see the rest.';
        }
        return r;
    }

    private static Result failure(String message) {
        Result r = new Result();
        r.status = 'ERROR';
        r.message = message;
        r.rowCount = 0;
        r.truncated = false;
        r.columns = new List<String>();
        r.rows = new List<List<Object>>();
        return r;
    }
}