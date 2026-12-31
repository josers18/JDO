// Invocable action behind Customer_Context_Agent's get_customer_context: reads Agent Memory context for one customer
// (the default context, or one named context pack) and returns it as text the agent answers from.
public with sharing class AgentMemoryContext {

    private static final Integer MAX_TEXT = 12000;
    // Result.status values. UNAVAILABLE means Agent Memory failed; EMPTY means it answered and has nothing for this customer.
    private static final String OK = 'OK';
    private static final String EMPTY = 'EMPTY';
    private static final String UNAVAILABLE = 'UNAVAILABLE';
    private static final String INVALID_INPUT = 'INVALID_INPUT';
    private static final String UNAVAILABLE_TEXT = 'Agent Memory is unavailable right now, so this customer\'s context could not be loaded. This is a service problem, not an empty record.';

    @InvocableMethod(label='Get Customer Context' description='Returns what Agent Memory knows about a customer (by Individual Id), from the default context or one named context pack')
    public static List<Result> getContext(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request req : requests) {
            results.add(load(req));
        }
        return results;
    }

    private static Result load(Request req) {
        Result res = new Result();
        res.hasContext = false;
        res.status = UNAVAILABLE;
        res.contextText = UNAVAILABLE_TEXT;
        // The session's own id (if safe) is handed back on every outcome, including an outage, so the agent keeps it.
        // Notes are kept off by the agent through status, not by clearing the id.
        String passedId = String.isBlank(req.conversationId) ? null : req.conversationId.trim();
        if (!AgentMemoryClient.isSafeId(passedId)) {
            passedId = null;
        }
        res.conversationId = passedId;
        try {
            String pack = String.isBlank(req.contextPack) ? null : req.contextPack.trim();
            if (pack != null && !AgentMemoryClient.isSafeId(pack)) {
                res.status = INVALID_INPUT;
                res.contextText = 'That context pack name is not valid.';
                return res;
            }
            AgentMemoryClient.Session session = AgentMemoryClient.open(req.individualId);
            // Reuse the id from an earlier load in this session so the session stays one Agent Memory conversation.
            String conversationId = passedId != null ? passedId : AgentMemoryClient.newConversationId();
            Map<String, Object> body = new Map<String, Object>{
                'conversation_id' => conversationId,
                'owner_id' => session.ownerId,
                'agent_id' => AgentMemoryClient.AGENT_API_NAME,
                'owner_type' => 'individual'
            };
            if (pack != null) {
                body.put('context_pack', pack);
                body.put('params', packParams(req.individualId));
            }
            HttpResponse http = AgentMemoryClient.send(session, 'POST', '/context', AgentMemoryClient.Plane.CONTEXT, body);
            Boolean reached = AgentMemoryClient.ok(http);
            String text = reached ? format(http.getBody()) : null;
            List<String> failed = reached ? failedSources(http.getBody()) : new List<String>{ 'conversationSummary' };
            // Recorded notes extract into the custom Customer_Memory category, which the default /context leaves out.
            String notes = pack == null ? recordedNotes(req.individualId) : null;
            if (String.isNotBlank(notes)) {
                text = (String.isBlank(text) ? '' : text + '\n\n') + 'Recorded notes:\n' + notes;
            }
            if (String.isNotBlank(text)) {
                res.status = OK;
                res.hasContext = true;
                res.conversationId = conversationId;
                res.contextText = (failed.isEmpty() || !reached
                    ? text
                    : text + '\n\nNote: Agent Memory could not load ' + String.join(failed, ', ') + ' right now, so that part may be missing.').abbreviate(MAX_TEXT);
            } else if (reached && !failed.contains('conversationSummary')) {
                // An unknown customer comes back HTTP 200 with the summary SUCCESS and preferences/facts FAILED, so only a failed summary marks an outage.
                res.status = EMPTY;
                res.conversationId = conversationId;
                res.contextText = 'Agent Memory is working but has no context for this customer yet.';
            }
            // else: HTTP 200 with no text and a FAILED conversationSummary is an outage, not an empty record. Keep the UNAVAILABLE defaults.
        } catch (Exception e) {
            // Keep the generic text: errors here can come from the token flow and must not reach the agent.
            // MemoryException messages carry only a status or a fixed phrase, never a body or token.
            System.debug(LoggingLevel.WARN, 'AgentMemoryContext failed: ' + e.getTypeName() + (e instanceof AgentMemoryClient.MemoryException ? ' ' + e.getMessage() : ''));
        }
        return res;
    }

    // The customer's recorded notes, or null when there are none or the read failed (the summary still stands on its own).
    private static String recordedNotes(String customerId) {
        String id = String.isBlank(customerId) ? '' : customerId.trim();
        if (!id.startsWith('001')) {
            return null;
        }
        AgentMemoryRead.Request req = new AgentMemoryRead.Request();
        req.accountId = id;
        AgentMemoryRead.Result out = AgentMemoryRead.recall(new List<AgentMemoryRead.Request>{ req })[0];
        return out.status == OK ? out.memoriesText : null;
    }

    // Packs key their data needs on the CRM Account Id (parameter account_id). The customer Id the agent holds is that 001
    // Account Id; without it every data need comes back SKIPPED. Any other Id sends no parameter, as before.
    @TestVisible
    private static Map<String, Object> packParams(String customerId) {
        String id = String.isBlank(customerId) ? '' : customerId.trim();
        return id.startsWith('001') ? new Map<String, Object>{ 'account_id' => id } : new Map<String, Object>();
    }

    // The default context reports summary/preferences/facts; a pack reports one entry per data need.
    @TestVisible
    private static String format(String rawBody) {
        Object parsed = JSON.deserializeUntyped(rawBody);
        if (!(parsed instanceof Map<String, Object>)) {
            return '';
        }
        Object items = ((Map<String, Object>) parsed).get('userContext');
        if (!(items instanceof List<Object>)) {
            return '';
        }
        List<String> lines = new List<String>();
        for (Object item : (List<Object>) items) {
            if (!(item instanceof Map<String, Object>)) {
                continue;
            }
            Map<String, Object> fields = (Map<String, Object>) item;
            String source = String.valueOf(fields.get('sourceType'));
            Object entry = fields.get('entry');
            String text;
            if (entry instanceof String) {
                text = (String) entry;
            } else {
                Map<String, Object> rest = fields.clone();
                rest.remove('entry');
                rest.remove('sourceType');
                rest.remove('status');
                text = rest.isEmpty() ? '' : JSON.serialize(rest);
            }
            if (String.isNotBlank(text)) {
                lines.add((source == null ? 'Context' : source) + ': ' + text.trim());
            }
        }
        String joined = String.join(lines, '\n\n');
        return joined.length() > MAX_TEXT ? joined.substring(0, MAX_TEXT) : joined;
    }

    // Sources the default context reports as FAILED (for example conversationSummary during an Agent Memory problem).
    @TestVisible
    private static List<String> failedSources(String rawBody) {
        List<String> failed = new List<String>();
        Object parsed = JSON.deserializeUntyped(rawBody);
        if (!(parsed instanceof Map<String, Object>)) {
            return failed;
        }
        Object items = ((Map<String, Object>) parsed).get('userContext');
        if (!(items instanceof List<Object>)) {
            return failed;
        }
        for (Object item : (List<Object>) items) {
            if (item instanceof Map<String, Object>) {
                Map<String, Object> fields = (Map<String, Object>) item;
                if ('FAILED'.equalsIgnoreCase(String.valueOf(fields.get('status')))) {
                    failed.add(String.valueOf(fields.get('sourceType')));
                }
            }
        }
        return failed;
    }

    public class Request {
        @InvocableVariable(label='Individual Id' description='Id of the customer (Individual record)' required=true)
        public String individualId;
        @InvocableVariable(label='Context Pack' description='Optional name of one context pack; leave blank for the default context')
        public String contextPack;
        @InvocableVariable(label='Conversation Id' description='Optional Agent Memory conversation Id from an earlier load in this session; reused so the session keeps one conversation. Leave blank on the first load.')
        public String conversationId;
    }

    public class Result {
        @InvocableVariable(label='Context Text' description='What Agent Memory knows about the customer')
        public String contextText;
        @InvocableVariable(label='Conversation Id' description='Id to pass to the note action so notes attach to this conversation. On UNAVAILABLE or INVALID_INPUT it is the id that was passed in (null if none), never a new one')
        public String conversationId;
        @InvocableVariable(label='Has Context' description='True when Agent Memory returned any context')
        public Boolean hasContext;
        @InvocableVariable(label='Status' description='OK, EMPTY (Agent Memory has nothing for this customer), UNAVAILABLE (Agent Memory failed) or INVALID_INPUT')
        public String status;
    }
}