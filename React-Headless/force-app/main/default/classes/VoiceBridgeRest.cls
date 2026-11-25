/**
 * SPIKE (throwaway): lets the React desk answer a real Omni-Channel voice call and read its live transcript.
 *   GET  /services/apexrest/voice/state   -> { work: {id, status, voiceCallId} | null, lines: [{role, name, text, at}] }
 *   POST /services/apexrest/voice/answer  -> publishes Voice_Desk_Command__e; the console voiceDeskBridge utility accepts the work.
 *   saveLine (@AuraEnabled)               -> the console bridge stores each SCV TRANSCRIPT event as a Voice_Desk_Line__c.
 * The UI-bundle session can't call the Connect conversation API (401), so lines come from the console toolkit instead.
 */
@RestResource(urlMapping='/voicespike/*')
global with sharing class VoiceBridgeRest {
    @HttpGet
    global static void state() {
        Map<String, Object> out = new Map<String, Object>();
        List<AgentWork> works = [
            SELECT Id, Status, WorkItemId FROM AgentWork
            WHERE UserId = :UserInfo.getUserId() AND Status IN ('Assigned', 'Opened')
            ORDER BY CreatedDate DESC LIMIT 5
        ];
        AgentWork work = null;
        for (AgentWork w : works) {
            if (w.WorkItemId != null && w.WorkItemId.getSObjectType() == VoiceCall.SObjectType) { work = w; break; }
        }
        List<Object> lines = new List<Object>();
        if (work != null) {
            out.put('work', new Map<String, Object>{ 'id' => work.Id, 'status' => work.Status, 'voiceCallId' => work.WorkItemId });
            List<VoiceCall> calls = [SELECT VendorCallKey FROM VoiceCall WHERE Id = :work.WorkItemId];
            Set<String> keys = new Set<String>{ String.valueOf(work.WorkItemId), String.valueOf(work.WorkItemId).substring(0, 15) };
            if (!calls.isEmpty() && calls[0].VendorCallKey != null) keys.add(calls[0].VendorCallKey);
            for (Voice_Desk_Line__c l : [
                SELECT Role__c, Line_Text__c, At__c FROM Voice_Desk_Line__c
                WHERE Voice_Call_Id__c IN :keys ORDER BY At__c ASC, CreatedDate ASC LIMIT 200
            ]) {
                lines.add(new Map<String, Object>{ 'role' => l.Role__c, 'text' => l.Line_Text__c, 'at' => l.At__c });
            }
        }
        out.put('lines', lines);
        respond(200, out);
    }

    /** Called by the console voiceDeskBridge (Aura) for each SCV TRANSCRIPT event. */
    @AuraEnabled
    public static void saveLine(String voiceCallId, String role, String text, Long at) {
        if (String.isBlank(text) || String.isBlank(voiceCallId)) throw new AuraHandledException('voiceCallId and text are required');
        insert new Voice_Desk_Line__c(
            Voice_Call_Id__c = voiceCallId.left(80),
            Role__c = role == null ? null : role.left(40),
            Line_Text__c = text.left(32000),
            At__c = at == null ? System.currentTimeMillis() : at
        );
    }

    @HttpPost
    global static void answer() {
        List<AgentWork> works = [
            SELECT Id FROM AgentWork
            WHERE UserId = :UserInfo.getUserId() AND Status = 'Assigned'
            ORDER BY CreatedDate DESC LIMIT 1
        ];
        Voice_Desk_Command__e cmd = new Voice_Desk_Command__e(
            Action__c = 'accept',
            Work_Id__c = works.isEmpty() ? null : works[0].Id,
            User_Id__c = UserInfo.getUserId()
        );
        Database.SaveResult r = EventBus.publish(cmd);
        respond(r.isSuccess() ? 200 : 500, new Map<String, Object>{ 'success' => r.isSuccess(), 'workId' => cmd.Work_Id__c });
    }

    static void respond(Integer status, Object payload) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(payload));
    }
}
