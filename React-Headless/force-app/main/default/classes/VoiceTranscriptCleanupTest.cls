@IsTest
private class VoiceTranscriptCleanupTest {
    @IsTest
    static void deletesOldKeepsNew() {
        VoiceCall vc = new VoiceCall(
            VendorType = 'ContactCenter',
            CallType = 'Inbound',
            FromPhoneNumber = '+15555550100',
            ToPhoneNumber = '+15555550101',
            CallStartDateTime = System.now(),
            CallEndDateTime = System.now().addMinutes(1)
        );
        insert vc;
        Voice_Transcript_Line__c oldLine = new Voice_Transcript_Line__c(
            Voice_Call__c = vc.Id, Event_Id__c = 'old1', Role__c = 'EndUser', Line_Text__c = 'old', Spoken_At__c = 1000);
        Voice_Transcript_Line__c newLine = new Voice_Transcript_Line__c(
            Voice_Call__c = vc.Id, Event_Id__c = 'new1', Role__c = 'Agent', Line_Text__c = 'new', Spoken_At__c = 2000);
        insert new List<Voice_Transcript_Line__c>{ oldLine, newLine };
        Test.setCreatedDate(oldLine.Id, System.now().addDays(-8));

        Test.startTest();
        Database.executeBatch(new VoiceTranscriptCleanup());
        Test.stopTest();

        List<Voice_Transcript_Line__c> left = [SELECT Event_Id__c FROM Voice_Transcript_Line__c];
        System.assertEquals(1, left.size());
        System.assertEquals('new1', left[0].Event_Id__c);
    }

    @IsTest
    static void scheduleDailyReturnsJobId() {
        Test.startTest();
        String jobId = VoiceTranscriptCleanup.scheduleDaily('Voice transcript cleanup test ' + System.currentTimeMillis());
        Test.stopTest();
        System.assertNotEquals(null, jobId);
        CronTrigger ct = [SELECT CronExpression FROM CronTrigger WHERE Id = :jobId];
        System.assertEquals('0 0 3 * * ?', ct.CronExpression);
    }
}
