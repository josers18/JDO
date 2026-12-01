public with sharing class VoiceTranscriptCleanup implements Schedulable, Database.Batchable<SObject> {
    public static final String JOB_NAME = 'Voice transcript cleanup';

    public static String scheduleDaily() {
        return scheduleDaily(JOB_NAME);
    }

    public static String scheduleDaily(String jobName) {
        return System.schedule(jobName, '0 0 3 * * ?', new VoiceTranscriptCleanup());
    }

    public void execute(SchedulableContext sc) {
        Database.executeBatch(new VoiceTranscriptCleanup(), 200);
    }

    public Database.QueryLocator start(Database.BatchableContext bc) {
        return Database.getQueryLocator([SELECT Id FROM Voice_Transcript_Line__c WHERE CreatedDate < LAST_N_DAYS:7]);
    }

    public void execute(Database.BatchableContext bc, List<SObject> scope) {
        delete scope;
    }

    public void finish(Database.BatchableContext bc) {}
}
