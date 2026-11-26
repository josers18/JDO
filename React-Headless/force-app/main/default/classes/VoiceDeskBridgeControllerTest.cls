@IsTest
private class VoiceDeskBridgeControllerTest {
    static Id makeCall() {
        VoiceCall vc = new VoiceCall(
            VendorType = 'ContactCenter',
            CallType = 'Inbound',
            FromPhoneNumber = '+15555550100',
            ToPhoneNumber = '+15555550101',
            CallStartDateTime = System.now(),
            CallEndDateTime = System.now().addMinutes(1)
        );
        insert vc;
        return vc.Id;
    }

    static String lineJson(String eventId, Id callId, String text) {
        return JSON.serialize(new List<Map<String, Object>>{
            new Map<String, Object>{ 'eventId' => eventId, 'voiceCallId' => callId, 'role' => 'EndUser', 'text' => text, 'at' => 1000 }
        });
    }

    @IsTest
    static void saveLinesStores() {
        Id callId = makeCall();
        Integer n = VoiceDeskBridgeController.saveLines(lineJson('e1', callId, 'Hi &amp; hello'));
        System.assertEquals(1, n);
        Voice_Transcript_Line__c l = [SELECT Line_Text__c, Role__c, Spoken_At__c, Voice_Call__c FROM Voice_Transcript_Line__c];
        System.assertEquals('Hi & hello', l.Line_Text__c);
        System.assertEquals('EndUser', l.Role__c);
        System.assertEquals(1000, l.Spoken_At__c);
        System.assertEquals(callId, l.Voice_Call__c);
    }

    @IsTest
    static void saveLinesIsIdempotent() {
        Id callId = makeCall();
        VoiceDeskBridgeController.saveLines(lineJson('e1', callId, 'Hello'));
        VoiceDeskBridgeController.saveLines(lineJson('e1', callId, 'Hello'));
        System.assertEquals(1, [SELECT COUNT() FROM Voice_Transcript_Line__c]);
    }

    @IsTest
    static void saveLinesSkipsBlank() {
        Id callId = makeCall();
        Integer n = VoiceDeskBridgeController.saveLines(lineJson('e1', callId, ''));
        System.assertEquals(0, n);
        System.assertEquals(0, [SELECT COUNT() FROM Voice_Transcript_Line__c]);
    }

    @IsTest
    static void saveLinesRejectsUnreadableCall() {
        Id callId = Id.valueOf(VoiceCall.SObjectType.getDescribe().getKeyPrefix() + '000000000001');
        try {
            VoiceDeskBridgeController.saveLines(lineJson('e1', callId, 'Hello'));
            System.assert(false, 'expected an error');
        } catch (AuraHandledException e) {
            System.assertEquals(0, [SELECT COUNT() FROM Voice_Transcript_Line__c]);
        }
    }

    @IsTest
    static void heartbeatSetsLastSeen() {
        VoiceDeskBridgeController.heartbeat();
        System.assertNotEquals(null, Voice_Desk_Presence__c.getInstance(UserInfo.getUserId()).Last_Seen__c);
    }
}
