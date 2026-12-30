// Read-only invocable for Cumulus Assistant: lists the Customer_Memory notes that Customer_Context_Agent recorded for one
// customer, newest first. Never writes. The customer is the person account (001) Id, the same owner id the Memory tab uses.
public with sharing class AgentMemoryRead {

    private static final Integer MAX_NOTES = 10;
    private static final Integer MAX_TEXT = 6000;
    private static final String CATEGORY = 'Customer_Memory';
    // Status values. UNAVAILABLE means Agent Memory failed; EMPTY means it answered and has no notes for this customer.
    private static final String OK = 'OK';
    private static final String EMPTY = 'EMPTY';
    private static final String UNAVAILABLE = 'UNAVAILABLE';
    private static final String INVALID_INPUT = 'INVALID_INPUT';

    @InvocableMethod(label='Recall Customer Memories' description='Lists what the customer told Customer Context Agent in earlier conversations, newest first. Read-only.')
    public static List<Result> recall(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request req : requests) {
            results.add(load(req));
        }
        return results;
    }

    private static Result load(Request req) {
        Result res = new Result();
        res.status = UNAVAILABLE;
        res.count = 0;
        res.days = new List<String>();
        res.texts = new List<String>();
        res.memoriesText = 'Customer memories are unavailable right now. This is a service problem, not an empty record.';
        String owner = req.accountId == null ? null : req.accountId.trim();
        if (!AgentMemoryClient.isSafeId(owner) || !owner.startsWith('001')) {
            res.status = INVALID_INPUT;
            res.memoriesText = 'Memories are looked up by an Account Id, and this was not one.';
            return res;
        }
        try {
            AgentMemoryClient.Session session = AgentMemoryClient.open(owner);
            String path = '/memory?profile_id=' + EncodingUtil.urlEncode(owner, 'UTF-8')
                + '&profile_type=Individual&category=' + CATEGORY + '&is_unified=false&include_metadata=true&page_size=50';
            HttpResponse http = AgentMemoryClient.send(session, 'GET', path, AgentMemoryClient.Plane.READ, null);
            if (!AgentMemoryClient.ok(http)) {
                return res;
            }
            List<Note> notes = parse(http.getBody());
            res.count = notes.size();
            if (notes.isEmpty()) {
                res.status = EMPTY;
                res.memoriesText = 'No memories are recorded for this customer yet.';
            } else {
                res.status = OK;
                res.memoriesText = format(notes);
                for (Integer i = 0; i < notes.size() && i < MAX_NOTES; i++) {
                    res.days.add(dayOf(notes[i]));
                    res.texts.add(notes[i].content);
                }
            }
        } catch (Exception e) {
            // Errors here can come from the token flow, so only the type (and a fixed MemoryException phrase) is logged.
            System.debug(LoggingLevel.WARN, 'AgentMemoryRead failed: ' + e.getTypeName() + (e instanceof AgentMemoryClient.MemoryException ? ' ' + e.getMessage() : ''));
        }
        return res;
    }

    private class Note {
        String content;
        String created;
    }

    @TestVisible
    private static List<Note> parse(String rawBody) {
        List<Note> notes = new List<Note>();
        Object parsed = JSON.deserializeUntyped(rawBody);
        Object items = parsed instanceof Map<String, Object> ? ((Map<String, Object>) parsed).get('memories') : null;
        if (!(items instanceof List<Object>)) {
            return notes;
        }
        for (Object item : (List<Object>) items) {
            if (!(item instanceof Map<String, Object>)) {
                continue;
            }
            Map<String, Object> fields = (Map<String, Object>) item;
            String content = fields.get('content') instanceof String ? ((String) fields.get('content')).trim() : '';
            if (String.isBlank(content)) {
                continue;
            }
            Note n = new Note();
            n.content = content;
            Object meta = fields.get('metadata');
            Object created = meta instanceof Map<String, Object> ? ((Map<String, Object>) meta).get('created_date') : null;
            n.created = created instanceof String ? (String) created : '';
            notes.add(n);
        }
        // created_date is ISO 8601 in UTC, so a string sort is a date sort; notes with no date go last.
        for (Integer i = 1; i < notes.size(); i++) {
            Note key = notes[i];
            Integer j = i - 1;
            while (j >= 0 && notes[j].created < key.created) {
                notes[j + 1] = notes[j];
                j--;
            }
            notes[j + 1] = key;
        }
        return notes;
    }

    private static String dayOf(Note n) {
        return n.created.length() >= 10 ? n.created.substring(0, 10) : 'undated';
    }

    @TestVisible
    private static String format(List<Note> notes) {
        List<String> lines = new List<String>();
        for (Integer i = 0; i < notes.size() && i < MAX_NOTES; i++) {
            lines.add('- (' + dayOf(notes[i]) + ') ' + notes[i].content);
        }
        String text = String.join(lines, '\n');
        return text.length() > MAX_TEXT ? text.substring(0, MAX_TEXT) : text;
    }

    public class Request {
        @InvocableVariable(label='Account Id' description='Id of the customer person account (001...)' required=true)
        public String accountId;
    }

    public class Result {
        @InvocableVariable(label='Memories Text' description='One dated line per memory, newest first')
        public String memoriesText;
        @InvocableVariable(label='Count' description='How many memories were returned')
        public Integer count;
        @InvocableVariable(label='Status' description='OK, EMPTY (no memories for this customer), UNAVAILABLE (Agent Memory failed) or INVALID_INPUT')
        public String status;
        // The same notes as separate values (YYYY-MM-DD or 'undated', and the text), for AgentMemoryCard. Not exposed to flows.
        public List<String> days;
        public List<String> texts;
    }
}
