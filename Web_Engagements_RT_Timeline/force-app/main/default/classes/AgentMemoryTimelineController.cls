// Read-only source for the Memories section of the Real Time Engagements card: what the customer told Customer Context
// Agent, newest first, read through AgentMemoryRead (AFD360_Utilities project; it must be in the org). Never writes.
public with sharing class AgentMemoryTimelineController {

    public class MemoryNote {
        @AuraEnabled public String day;
        @AuraEnabled public String text;
    }

    public class MemoriesResult {
        // OK, EMPTY, UNAVAILABLE (Agent Memory failed) or INVALID_INPUT (not a readable Account; the card hides the section)
        @AuraEnabled public String status;
        @AuraEnabled public Integer count;
        @AuraEnabled public List<MemoryNote> notes = new List<MemoryNote>();
    }

    @AuraEnabled(cacheable=false)
    public static MemoriesResult getMemories(Id recordId) {
        MemoriesResult out = new MemoriesResult();
        out.count = 0;
        // Memories are keyed by the person account; the user must be able to see that account.
        if (recordId == null || recordId.getSobjectType() != Account.SObjectType
            || [SELECT Id FROM Account WHERE Id = :recordId WITH USER_MODE LIMIT 1].isEmpty()) {
            out.status = 'INVALID_INPUT';
            return out;
        }
        AgentMemoryRead.Request req = new AgentMemoryRead.Request();
        req.accountId = String.valueOf(recordId);
        AgentMemoryRead.Result read = AgentMemoryRead.recall(new List<AgentMemoryRead.Request>{ req })[0];
        out.status = read.status;
        out.count = read.count;
        if (read.status == 'OK') {
            for (Integer i = 0; i < read.days.size() && i < read.texts.size(); i++) {
                MemoryNote n = new MemoryNote();
                n.day = read.days[i];
                n.text = read.texts[i];
                out.notes.add(n);
            }
        }
        return out;
    }
}
