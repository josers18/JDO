/**
 * The desk's per-line Live Call Assistant endpoint.
 *   POST /services/apexrest/livecall/assist  { accountId, text, sessionId? }
 *     -> { topic, heard, why, action, evidence, sessionId, agentMs }
 * Sends the caller line to the Live_Call_Assistant Agentforce agent. The agent picks a topic and runs that
 * topic's Data 360 lookup action, which saves its result as a Live_Call_Insight__c under this request's id.
 * The response carries that saved result, so the panel shows only what the action returned.
 */
@RestResource(urlMapping='/livecall/assist')
global with sharing class LiveCallAssistRest {
    private static final String AGENT = 'Live_Call_Assistant';
    private static final Set<String> TOPICS = new Set<String>{ 'payment_change', 'fee_overdraft', 'card_access', 'none' };

    /** Tests can't run an agent; they set the reply (and may insert the insight the action would have saved). */
    @TestVisible
    private static Map<String, Object> testReply;

    @HttpPost
    global static void assist() {
        Map<String, Object> input;
        try {
            input = (Map<String, Object>) JSON.deserializeUntyped(RestContext.request.requestBody.toString());
        } catch (Exception e) {
            respond(400, new Map<String, Object>{ 'error' => 'Send a JSON body.' }); return;
        }
        String accountId = input.get('accountId') instanceof String ? (String) input.get('accountId') : '';
        String text = input.get('text') instanceof String ? ((String) input.get('text')).trim() : '';
        String session = input.get('sessionId') instanceof String ? (String) input.get('sessionId') : null;
        if (String.isBlank(text) || text.length() > 2000) {
            respond(400, new Map<String, Object>{ 'error' => 'Send the caller line, up to 2,000 characters.' }); return;
        }
        try {
            LiveCallLookup.account(accountId);
        } catch (LiveCallLookup.LookupException e) {
            respond(403, new Map<String, Object>{ 'error' => e.getMessage() }); return;
        }

        String requestId = UUID.randomUUID().toString();
        Long start = System.currentTimeMillis();
        Map<String, Object> output = testReply;
        if (output == null) {
            Invocable.Action action = Invocable.Action.createCustomAction('generateAiAgentResponse', AGENT);
            action.setInvocationParameter('userMessage', 'Account Id: ' + accountId + '\nRequest Id: ' + requestId
                + '\nClient said: "' + text.replace('"', '\'') + '"');
            if (String.isNotBlank(session)) action.setInvocationParameter('sessionId', session);
            List<Invocable.Action.Result> replies = action.invoke();
            if (replies.isEmpty() || !replies[0].isSuccess()) {
                respond(502, new Map<String, Object>{ 'error' => 'Agentforce could not process this line.' }); return;
            }
            output = replies[0].getOutputParameters();
        } else if (testReply.containsKey('requestId')) {
            requestId = (String) testReply.get('requestId');
        }
        Map<String, String> reply = parse(output.get('agentResponse') instanceof String ? (String) output.get('agentResponse') : '');
        List<Live_Call_Insight__c> saved = saved(requestId);
        // The agent named a lookup topic but answered without running its action: ask once, in the same session.
        // A blank reply (no TOPIC at all) gets the same single retry.
        if (saved.isEmpty() && testReply == null && reply.get('TOPIC') != 'none'
                && output.get('sessionId') instanceof String) {
            Invocable.Action retry = Invocable.Action.createCustomAction('generateAiAgentResponse', AGENT);
            retry.setInvocationParameter('sessionId', (String) output.get('sessionId'));
            retry.setInvocationParameter('userMessage', 'Account Id: ' + accountId + '\nRequest Id: ' + requestId
                + '\nClient said: "' + text.replace('"', '\'') + '"\nYou replied without calling the lookup tool. Call it now, then reply with the one line.');
            List<Invocable.Action.Result> again = retry.invoke();
            if (!again.isEmpty() && again[0].isSuccess()) {
                Map<String, Object> second = again[0].getOutputParameters();
                if (second.get('agentResponse') instanceof String) reply = parse((String) second.get('agentResponse'));
                saved = saved(requestId);
            }
        }
        Long agentMs = System.currentTimeMillis() - start;
        Map<String, Object> out = new Map<String, Object>{ 'sessionId' => output.get('sessionId'), 'agentMs' => agentMs };
        if (!saved.isEmpty()) {
            Live_Call_Insight__c row = saved[0];
            out.put('topic', row.Topic__c);
            out.put('action', row.Action__c);
            out.put('heard', String.isNotBlank(row.Heard__c) ? row.Heard__c : reply.get('HEARD'));
            out.put('why', String.isNotBlank(row.Reason__c) ? row.Reason__c : reply.get('WHY'));
            out.put('evidence', JSON.deserializeUntyped(row.Evidence__c));
        } else {
            // No lookup ran: the agent chose "none" (or answered without its action), so nothing is shown as evidence.
            out.put('topic', 'none');
            out.put('why', reply.get('WHY'));
            out.put('claimed', TOPICS.contains(reply.get('TOPIC')) ? reply.get('TOPIC') : null);
        }
        respond(200, out);
    }

    private static List<Live_Call_Insight__c> saved(String requestId) {
        return [
            SELECT Topic__c, Action__c, Heard__c, Reason__c, Evidence__c FROM Live_Call_Insight__c
            WHERE Request_Id__c = :requestId WITH USER_MODE LIMIT 1
        ];
    }

    /** "TOPIC=x; HEARD=y; WHY=z" -> map. */
    @TestVisible
    private static Map<String, String> parse(String reply) {
        Map<String, String> out = new Map<String, String>();
        for (String part : (reply == null ? '' : reply.trim()).split(';')) {
            Integer eq = part.indexOf('=');
            if (eq > 0) out.put(part.left(eq).trim().toUpperCase(), part.substring(eq + 1).trim().removeStart('"').removeEnd('"').left(255));
        }
        return out;
    }

    private static void respond(Integer status, Object payload) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(payload));
    }
}
