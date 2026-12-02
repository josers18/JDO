// Removes the UC-16 triage seed from Salesforce: 3 debit cards, then the 6 FAs.
delete [SELECT Id FROM FinServ__Card__c WHERE Id IN ('a7bam000000YXnxAAG','a7bam000000YXnyAAG','a7bam000000YXnzAAG')];
delete [SELECT Id FROM FinServ__FinancialAccount__c WHERE Id IN ('a7kam00000YcCpNAAV','a7kam00000YcCpOAAV','a7kam00000YcCpPAAV','a7kam00000YcCpQAAV','a7kam00000YcCpRAAV','a7kam00000YcCpSAAV')];
