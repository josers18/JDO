/**
 * Invocable behind the CustomerData360 subagent's GetClientContactPoints action. Reads the client's
 * email addresses and phone numbers from Data 360, removes duplicates, and returns them as one typed
 * object, so Agentforce renders the dcContactPointsCard widget. Client scope and the table allowlist
 * come from DC_CustomerDataQuery. Problems come back as found = false with a message.
 */
global with sharing class DC_ContactPoints {
    private static final String DASH = '—';
    private static final String SEPARATOR = '  ·  ';
    private static final Integer MAX_SHOWN = 10;

    global class Request {
        @InvocableVariable(label='Customer Name' description='Full name of the client the banker asked about. Leave empty to use the Account in context.')
        global String customerName;
        @InvocableVariable(label='Current Record Id' description='Id of the record the user is viewing')
        global String currentRecordId;
        @InvocableVariable(label='Current Object API Name' description='Object API name of the current record, such as Account')
        global String currentObjectApiName;
    }

    global class Response {
        @InvocableVariable(label='Contact Points')
        global Summary summary;
    }

    global class Summary {
        @InvocableVariable global Boolean found;
        @InvocableVariable global String message;
        @InvocableVariable global String clientName;
        @InvocableVariable global String emailCount;
        @InvocableVariable global String emails;
        @InvocableVariable global String phoneCount;
        @InvocableVariable global String phones;
        @InvocableVariable global String recordUrl;
    }

    @InvocableMethod(label='Get Client Contact Points' description='Returns the client\'s deduplicated email addresses and phone numbers from Data 360')
    global static List<Response> getContactPoints(List<Request> requests) {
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

            List<String> emails = dedupeEmails(values('ssot__EmailAddress__c', 'ssot__ContactPointEmail__dlm', a.Id));
            List<String> phones = dedupePhones(values('ssot__TelephoneNumber__c', 'ssot__ContactPointPhone__dlm', a.Id));
            s.emailCount = count(emails.size(), 'email');
            s.emails = shown(emails);
            s.phoneCount = count(phones.size(), 'phone number');
            s.phones = shown(phones);
            s.found = true;
        } catch (DC_CustomerDataQuery.QueryRejectedException e) {
            s.message = e.getMessage();
        } catch (QueryException e) {
            s.message = 'That account was not found or you cannot see it.';
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'DC_ContactPoints: ' + e.getTypeName() + ': ' + e.getMessage());
            s.message = 'The contact points could not be retrieved.';
        }
        if (!s.found) {
            s.clientName = String.isBlank(s.clientName) ? 'Contact points unavailable' : s.clientName;
            s.emailCount = DASH;
            s.emails = DASH;
            s.phoneCount = DASH;
            s.phones = DASH;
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

    /** Distinct non-blank values of one column for the client; a failed query gives an empty list. */
    private static List<String> values(String column, String table, Id accountId) {
        DC_CustomerDataQuery.Request q = new DC_CustomerDataQuery.Request();
        q.sql = 'SELECT DISTINCT ' + column + ' FROM ' + table + ' WHERE ssot__PartyId__c IN ($CLIENT_IDS)';
        q.currentRecordId = accountId;
        q.currentObjectApiName = 'Account';
        Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(
            DC_CustomerDataQuery.query(new List<DC_CustomerDataQuery.Request>{ q })[0].result);
        List<String> found = new List<String>();
        List<Object> rows = (List<Object>) result.get('rows');
        if ('OK'.equals((String) result.get('status')) && rows != null) {
            for (Object row : rows) {
                List<Object> cells = (List<Object>) row;
                if (!cells.isEmpty() && cells[0] != null && String.isNotBlank(String.valueOf(cells[0]))) {
                    found.add(String.valueOf(cells[0]).trim());
                }
            }
        }
        return found;
    }

    private static List<String> dedupeEmails(List<String> raw) {
        Map<String, String> byKey = new Map<String, String>();
        for (String email : raw) {
            String key = email.toLowerCase();
            if (!byKey.containsKey(key)) {
                byKey.put(key, key);
            }
        }
        List<String> out = new List<String>(byKey.values());
        out.sort();
        return out;
    }

    /**
     * The same number arrives as 8635841901, 863-584-1901 and +1 863-584-1901. Group by digits without a
     * leading US country code and show the most formatted version of each.
     */
    private static List<String> dedupePhones(List<String> raw) {
        Map<String, String> byDigits = new Map<String, String>();
        for (String phone : raw) {
            String digits = phone.replaceAll('[^0-9]', '');
            if (digits.length() == 11 && digits.startsWith('1')) {
                digits = digits.substring(1);
            }
            if (String.isBlank(digits)) {
                continue;
            }
            String kept = byDigits.get(digits);
            if (kept == null || phone.replaceAll('[0-9]', '').length() > kept.replaceAll('[0-9]', '').length()) {
                byDigits.put(digits, phone);
            }
        }
        List<String> out = byDigits.values();
        out.sort();
        return out;
    }

    private static String shown(List<String> items) {
        if (items.isEmpty()) {
            return 'None on file';
        }
        List<String> head = new List<String>();
        for (Integer i = 0; i < items.size() && i < MAX_SHOWN; i++) {
            head.add(items[i]);
        }
        String text = String.join(head, SEPARATOR);
        return items.size() > MAX_SHOWN ? text + SEPARATOR + '+' + (items.size() - MAX_SHOWN) + ' more' : text;
    }

    private static String count(Integer n, String noun) {
        return n + ' ' + noun + (n == 1 ? '' : 's');
    }
}