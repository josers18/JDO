// UC-16 triage seed: checking + savings + debit card for Maureen, Erin and Sean (jdo-oe0sdd).
// Idempotent: skips a client whose seeded checking account already exists (matched by FinServ__FinancialAccountNumber__c).
// Bulk DML: FinServ triggers burn ~40 SOQL per insert call, so one insert per object.
Id bank = Schema.SObjectType.FinServ__FinancialAccount__c.getRecordTypeInfosByDeveloperName().get('BankingAccount').getRecordTypeId();
Id ownerUser = '005am000003PbCLAA0';
List<Map<String, Object>> clients = new List<Map<String, Object>>{
  new Map<String, Object>{ 'acct' => '001am00002A8XjXAAV', 'name' => 'Maureen T House', 'chk' => 'Cumulus Everyday Checking', 'chkNo' => '4417', 'chkBal' => 4812.37, 'savNo' => '8832', 'savBal' => 12950.00, 'open' => Date.newInstance(2019, 3, 11), 'card' => 4485221903372291L, 'product' => 'Everyday Checking Debit', 'network' => 'Visa', 'issued' => Date.newInstance(2024, 6, 3), 'until' => Date.newInstance(2028, 6, 30) },
  new Map<String, Object>{ 'acct' => '001am00002A8XjZAAV', 'name' => 'Erin M Gonzalez', 'chk' => 'Cumulus Everyday Checking', 'chkNo' => '5160', 'chkBal' => 2146.90, 'savNo' => '7704', 'savBal' => 8300.00, 'open' => Date.newInstance(2021, 8, 23), 'card' => 5412759026645508L, 'product' => 'Everyday Checking Debit', 'network' => 'Mastercard', 'issued' => Date.newInstance(2025, 1, 14), 'until' => Date.newInstance(2029, 1, 31) },
  new Map<String, Object>{ 'acct' => '001am00002A8XjaAAF', 'name' => 'Sean R Bowers', 'chk' => 'Cumulus Premier Checking', 'chkNo' => '2739', 'chkBal' => 6390.15, 'savNo' => '9145', 'savBal' => 21400.00, 'open' => Date.newInstance(2018, 11, 5), 'card' => 4485390871152739L, 'product' => 'Premier Checking Debit', 'network' => 'Visa', 'issued' => Date.newInstance(2024, 9, 19), 'until' => Date.newInstance(2028, 9, 30) }
};
Set<Id> owners = new Set<Id>();
for (Map<String, Object> c : clients) owners.add((Id) c.get('acct'));
Set<String> done = new Set<String>();
for (FinServ__FinancialAccount__c fa : [SELECT FinServ__PrimaryOwner__c, FinServ__FinancialAccountNumber__c FROM FinServ__FinancialAccount__c WHERE FinServ__PrimaryOwner__c IN :owners])
  done.add(fa.FinServ__PrimaryOwner__c + fa.FinServ__FinancialAccountNumber__c);
List<Map<String, Object>> todo = new List<Map<String, Object>>();
for (Map<String, Object> c : clients) if (!done.contains((String) c.get('acct') + '****' + c.get('chkNo'))) todo.add(c);
List<FinServ__FinancialAccount__c> fas = new List<FinServ__FinancialAccount__c>();
for (Map<String, Object> c : todo) {
  fas.add(new FinServ__FinancialAccount__c(RecordTypeId = bank, OwnerId = ownerUser,
    Name = 'Cumulus Statement Savings - ' + c.get('savNo'), FinServ__PrimaryOwner__c = (Id) c.get('acct'),
    FinServ__FinancialAccountType__c = 'Deposits', FinServ__Status__c = 'Open', FinServ__Ownership__c = 'Individual',
    FinServ__FinancialAccountNumber__c = '****' + c.get('savNo'), FinServ__Balance__c = (Decimal) c.get('savBal'),
    FinServ__OpenDate__c = (Date) c.get('open'), FinServ__InterestRate__c = 0.5));
  fas.add(new FinServ__FinancialAccount__c(RecordTypeId = bank, OwnerId = ownerUser,
    Name = c.get('chk') + ' - ' + c.get('chkNo'), FinServ__PrimaryOwner__c = (Id) c.get('acct'),
    FinServ__FinancialAccountType__c = 'Deposits', FinServ__Status__c = 'Open', FinServ__Ownership__c = 'Individual',
    FinServ__FinancialAccountNumber__c = '****' + c.get('chkNo'), FinServ__Balance__c = (Decimal) c.get('chkBal'),
    FinServ__OpenDate__c = (Date) c.get('open'), FinServ__InterestRate__c = 0.01,
    FinServ__OverdraftProtection__c = true)); // OverdraftLinkedAccount__c references Account, not an FA
}
insert fas;
List<FinServ__Card__c> cards = new List<FinServ__Card__c>();
for (Integer i = 0; i < todo.size(); i++) {
  Map<String, Object> c = todo[i];
  Long num = (Long) c.get('card');
  cards.add(new FinServ__Card__c(Name = 'Debit Card ****' + String.valueOf(num).right(4), FinServ__AccountHolder__c = (Id) c.get('acct'),
    FinServ__FinancialAccount__c = fas[i * 2 + 1].Id, Card_Type__c = 'Debit', Card_Status__c = 'Active', FinServ__Active__c = true,
    Card_Product__c = (String) c.get('product'), Payment_Network__c = (String) c.get('network'), Card_Number__c = num,
    Name_On_Card__c = ((String) c.get('name')).replace(' T ', ' ').replace(' M ', ' ').replace(' R ', ' '),
    Issued_Date__c = (Date) c.get('issued'), FinServ__ValidUntil__c = (Date) c.get('until'),
    Card_Format__c = 'Physical', Contactless_Enabled__c = true, Daily_Spend_Limit__c = 1000));
}
insert cards;
for (FinServ__FinancialAccount__c fa : fas) System.debug('SEED FA ' + fa.Id + ' ' + fa.Name + ' ' + fa.FinServ__PrimaryOwner__c);
for (FinServ__Card__c cd : cards) System.debug('SEED CARD ' + cd.Id + ' ' + cd.Name);
System.debug('SEED SOQL used ' + Limits.getQueries());
