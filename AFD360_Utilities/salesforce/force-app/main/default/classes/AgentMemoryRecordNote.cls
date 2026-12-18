// Invocable action behind Customer_Context_Agent's record_customer_note: writes an employee's note about a customer into the
// conversation Agent Memory is holding, so Agent Memory can extract it as memory.
public with sharing class AgentMemoryRecordNote {

    private static final Integer MAX_NOTE = 2000;

    @InvocableMethod(label='Record Customer Note' description='Records an employee note about a customer (by Individual Id) in Agent Memory')
    public static List<Result> recordNote(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request req : requests) {
            Result res = new Result();
            res.recorded = record(req);
            results.add(res);
        }
        return results;
    }

    private static Boolean record(Request req) {
        try {
            if (!AgentMemoryClient.isSafeId(req.conversationId) || String.isBlank(req.noteText)) {
                return false;
            }
            String note = req.noteText.trim();
            if (note.length() > MAX_NOTE) {
                note = note.substring(0, MAX_NOTE);
            }
            AgentMemoryClient.Session session = AgentMemoryClient.open(req.individualId);
            String cid = req.conversationId;
            // A conversation that already has a note takes the entry straight away; otherwise start it, then retry once.
            if (addEntry(session, cid, note)) {
                return true;
            }
            start(session, cid);
            return addEntry(session, cid, note);
        } catch (Exception e) {
            return false;
        }
    }

    private static Boolean addEntry(AgentMemoryClient.Session session, String cid, String note) {
        String now = AgentMemoryClient.nowIso();
        Map<String, Object> entry = new Map<String, Object>{
            'participantId' => session.ownerId,
            'type' => 'user_message',
            'role' => 'owner',
            'timestamp' => now,
            'category' => 'Message',
            'interactionId' => cid + '-i' + String.valueOf(Datetime.now().getTime()),
            'content' => note,
            'contentType' => 'text'
        };
        Map<String, Object> body = new Map<String, Object>{
            'sessionId' => cid,
            'conversationOwnerId' => session.ownerId,
            'entries' => new List<Object>{ entry }
        };
        return AgentMemoryClient.ok(AgentMemoryClient.send(session, 'POST', '/conversations/' + cid + '/entries', AgentMemoryClient.Plane.INGEST, body));
    }

    // Conversation, session and the agent as a participant. The session uses the conversation id, as the SDK does.
    private static void start(AgentMemoryClient.Session session, String cid) {
        String now = AgentMemoryClient.nowIso();
        String name = 'AFD360 employee note ' + now.substring(0, 16);
        AgentMemoryClient.send(session, 'POST', '/conversations', AgentMemoryClient.Plane.INGEST, new Map<String, Object>{
            'conversationId' => cid,
            'conversationOwnerId' => session.ownerId,
            'ownerType' => 'individual',
            'name' => name,
            'channel' => new Map<String, Object>{ 'type' => 'web', 'id' => 'agent-sdk' },
            'variable' => new Map<String, Object>{
                'Name' => name,
                'ConversationState' => 'ACTIVE',
                'ExternalRecordId' => 'ext-' + cid,
                'MessageDeliveryShortCodeText' => 'sdk-default',
                'ConversationExpirationDateTime' => '2099-01-01T00:00:00Z'
            }
        });
        AgentMemoryClient.send(session, 'POST', '/conversations/' + cid + '/sessions', AgentMemoryClient.Plane.INGEST, new Map<String, Object>{
            'sessionId' => cid,
            'conversationOwnerId' => session.ownerId,
            'ownerType' => 'individual',
            'participants' => new List<Object>{ participant(session.ownerId, 'individual', 'owner', now, new Map<String, Object>()) }
        });
        AgentMemoryClient.send(session, 'POST', '/conversations/' + cid + '/sessions/' + cid + '/participants', AgentMemoryClient.Plane.INGEST, new Map<String, Object>{
            'participants' => new List<Object>{
                participant(AgentMemoryClient.AGENT_API_NAME, 'agent', 'participant', now, new Map<String, Object>{
                    'AiAgentType' => 'Custom',
                    'AiAgentApiName' => AgentMemoryClient.AGENT_API_NAME,
                    'AiAgentVersionApiName' => 'v1',
                    'AiAgentTemplateApiName' => 'default'
                })
            }
        });
    }

    private static Map<String, Object> participant(String id, String kind, String role, String startTime, Map<String, Object> variable) {
        return new Map<String, Object>{
            'id' => id,
            'type' => kind,
            'role' => role,
            'startTime' => startTime,
            'endTime' => null,
            'orgId' => 'default',
            'variable' => variable
        };
    }

    public class Request {
        @InvocableVariable(label='Individual Id' description='Id of the customer (Individual record)' required=true)
        public String individualId;
        @InvocableVariable(label='Conversation Id' description='Conversation id returned by Get Customer Context' required=true)
        public String conversationId;
        @InvocableVariable(label='Note Text' description='The employee note about the customer' required=true)
        public String noteText;
    }

    public class Result {
        @InvocableVariable(label='Recorded' description='True when Agent Memory accepted the note')
        public Boolean recorded;
    }
}