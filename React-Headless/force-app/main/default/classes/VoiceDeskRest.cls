/**
 * The React desk's voice endpoint.
 *   GET  /services/apexrest/voice/state?after=<epoch ms> -> { work, ended, consoleAlive, lines, caller }
 *        caller = { accountId, name, caseId, caseNumber } for the Account whose phone matches the call's From number, else null.
 *   POST /services/apexrest/voice/answer                 -> publishes Voice_Desk_Command__e; the console utility accepts the work.
 */
@RestResource(urlMapping='/voice/*')
global with sharing class VoiceDeskRest {
    /** Tests can't create AgentWork, so they inject the work state() would otherwise look up. */
    @TestVisible
    private static AgentWork testWork;

    @HttpGet
    global static void state() {
        Long after = 0;
        String raw = RestContext.request.params.get('after');
        if (String.isNotBlank(raw) && raw.isNumeric()) after = Long.valueOf(raw);

        Id userId = UserInfo.getUserId();
        AgentWork work = testWork != null ? testWork : currentWork(userId);
        Boolean ended = work != null && work.Status == 'Closed';

        List<Object> lines = new List<Object>();
        Object workOut = null;
        if (work != null) {
            workOut = new Map<String, Object>{ 'id' => work.Id, 'status' => work.Status, 'voiceCallId' => work.WorkItemId };
            for (Voice_Transcript_Line__c l : [
                SELECT Id, Role__c, Line_Text__c, Spoken_At__c FROM Voice_Transcript_Line__c
                WHERE Voice_Call__c = :work.WorkItemId AND OwnerId = :userId AND Spoken_At__c > :after
                ORDER BY Spoken_At__c ASC LIMIT 200
            ]) {
                lines.add(new Map<String, Object>{ 'id' => l.Id, 'role' => l.Role__c, 'text' => l.Line_Text__c, 'at' => l.Spoken_At__c });
            }
        }

        Datetime seen = Voice_Desk_Presence__c.getInstance(userId).Last_Seen__c;
        Boolean alive = seen != null && seen >= System.now().addSeconds(-10);
        Object caller = work == null ? null : callerFor(work.WorkItemId);
        respond(200, new Map<String, Object>{ 'work' => workOut, 'ended' => ended, 'consoleAlive' => alive, 'lines' => lines, 'caller' => caller });
    }

    @HttpPost
    global static void answer() {
        Id userId = UserInfo.getUserId();
        List<AgentWork> works = [
            SELECT Id, WorkItemId FROM AgentWork WHERE UserId = :userId AND Status = 'Assigned' ORDER BY CreatedDate DESC LIMIT 5
        ];
        AgentWork work = newestVoiceWork(works);
        Voice_Desk_Command__e cmd = new Voice_Desk_Command__e(
            Action__c = 'accept',
            Work_Id__c = work == null ? null : String.valueOf(work.Id),
            User_Id__c = userId
        );
        Database.SaveResult r = EventBus.publish(cmd);
        respond(r.isSuccess() ? 200 : 500, new Map<String, Object>{ 'success' => r.isSuccess(), 'workId' => cmd.Work_Id__c });
    }

    /** The user's live voice work, else the one that closed within the last 10 minutes. Opened work left behind by a call that ended earlier is skipped. */
    private static AgentWork currentWork(Id userId) {
        List<AgentWork> open = [SELECT Id, Status, WorkItemId FROM AgentWork WHERE UserId = :userId AND Status IN ('Assigned', 'Opened') ORDER BY CreatedDate DESC LIMIT 5];
        Set<Id> callIds = new Set<Id>();
        for (AgentWork w : open) if (w.WorkItemId != null) callIds.add(w.WorkItemId);
        Map<Id, VoiceCall> calls = new Map<Id, VoiceCall>([SELECT Id, CallEndDateTime FROM VoiceCall WHERE Id IN :callIds]);
        List<AgentWork> fresh = new List<AgentWork>();
        for (AgentWork w : open) {
            VoiceCall vc = calls.get(w.WorkItemId);
            if (!isStale(w, vc == null ? null : vc.CallEndDateTime)) fresh.add(w);
        }
        AgentWork work = newestVoiceWork(fresh);
        if (work != null) return work;
        Datetime since = System.now().addMinutes(-10);
        return newestVoiceWork(
            [SELECT Id, Status, WorkItemId FROM AgentWork WHERE UserId = :userId AND Status = 'Closed' AND CloseDateTime >= :since ORDER BY CloseDateTime DESC LIMIT 5]
        );
    }

    /** An Opened work whose call ended over 10 minutes ago was never wrapped up in the console; treat it like old Closed work. */
    @TestVisible
    private static Boolean isStale(AgentWork work, Datetime callEnd) {
        return work.Status == 'Opened' && callEnd != null && callEnd < System.now().addMinutes(-10);
    }

    /** Who is calling: the one Account whose phone matches the call's From number (SOSL normalizes formats), and its newest open Case. */
    @TestVisible
    private static Map<String, Object> callerFor(Id voiceCallId) {
        List<VoiceCall> calls = [SELECT FromPhoneNumber FROM VoiceCall WHERE Id = :voiceCallId LIMIT 1];
        String digits = calls.isEmpty() || calls[0].FromPhoneNumber == null ? '' : calls[0].FromPhoneNumber.replaceAll('[^0-9]', '');
        if (digits.length() < 10) return null;
        String phone = digits.right(10);
        List<Account> matches = (List<Account>) [FIND :phone IN PHONE FIELDS RETURNING Account(Id, Name) LIMIT 2][0];
        if (matches.size() != 1) return null;
        Account acct = matches[0];
        List<Case> open = [SELECT Id, CaseNumber FROM Case WHERE AccountId = :acct.Id AND IsClosed = false ORDER BY CreatedDate DESC LIMIT 1];
        return new Map<String, Object>{
            'accountId' => acct.Id, 'name' => acct.Name,
            'caseId' => open.isEmpty() ? null : open[0].Id, 'caseNumber' => open.isEmpty() ? null : open[0].CaseNumber
        };
    }

    private static AgentWork newestVoiceWork(List<AgentWork> works) {
        for (AgentWork w : works) {
            if (w.WorkItemId != null && w.WorkItemId.getSObjectType() == VoiceCall.SObjectType) return w;
        }
        return null;
    }

    private static void respond(Integer status, Object payload) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(payload));
    }
}
