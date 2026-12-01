/**
 * Called by the Service Console voice utility (Aura) to hand SCV transcript events and a presence heartbeat
 * to the platform, where the React desk's /voice REST endpoint reads them back.
 */
public with sharing class VoiceDeskBridgeController {
    private class Line {
        String eventId;
        String voiceCallId;
        String role;
        String text;
        Long at;
    }

    /** Upserts transcript lines on Event_Id__c. Returns the number of rows saved. */
    @AuraEnabled
    public static Integer saveLines(String linesJson) {
        List<Line> lines = (List<Line>) JSON.deserialize(String.isBlank(linesJson) ? '[]' : linesJson, List<Line>.class);
        List<Voice_Transcript_Line__c> rows = new List<Voice_Transcript_Line__c>();
        Set<Id> callIds = new Set<Id>();
        for (Line l : lines) {
            if (String.isBlank(l.text) || String.isBlank(l.eventId) || String.isBlank(l.voiceCallId)) continue;
            Id callId = (Id) l.voiceCallId;
            callIds.add(callId);
            rows.add(new Voice_Transcript_Line__c(
                Event_Id__c = l.eventId.left(80),
                Voice_Call__c = callId,
                Role__c = l.role == null ? null : l.role.left(40),
                Line_Text__c = l.text.unescapeHtml4().left(32000),
                Spoken_At__c = l.at == null ? System.currentTimeMillis() : l.at
            ));
        }
        if (rows.isEmpty()) return 0;
        Set<Id> readable = readableCallIds(callIds);
        for (Id callId : callIds) {
            if (!readable.contains(callId)) throw new AuraHandledException('Voice call is not accessible: ' + callId);
        }
        upsert rows Voice_Transcript_Line__c.Event_Id__c;
        return rows.size();
    }

    @AuraEnabled
    public static void heartbeat() {
        Voice_Desk_Presence__c p = Voice_Desk_Presence__c.getInstance(UserInfo.getUserId());
        p.SetupOwnerId = UserInfo.getUserId();
        p.Last_Seen__c = System.now();
        upsert p;
    }

    private static Set<Id> readableCallIds(Set<Id> callIds) {
        return new Map<Id, VoiceCall>([SELECT Id FROM VoiceCall WHERE Id IN :callIds WITH USER_MODE]).keySet();
    }
}
