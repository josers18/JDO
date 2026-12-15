@IsTest
private with sharing class AccountNetworkControllerTest {
  private static List<Account> createAccounts(Integer count) {
    List<Account> rows = new List<Account>();
    for (Integer i = 0; i < count; i++) {
      rows.add(new Account(Name = 'Network fixture ' + i));
    }
    insert as user rows;
    return rows;
  }
  private static Map<String, Object> edge(Account a, Account b, String kind) {
    return new Map<String, Object>{
      'src' => String.valueOf(a.Id),
      'dst' => String.valueOf(b.Id),
      'kind' => kind
    };
  }
  @IsTest
  static void visibleBranches() {
    List<Account> a = createAccounts(5);
    AccountNetworkController.testRows = new List<Map<String, Object>>{
      edge(a[1], a[2], 'SUPPLIES'),
      edge(a[0], a[1], 'REFERRAL'),
      edge(a[3], a[4], 'SERVICE_FOR'),
      edge(a[0], a[3], 'CONTACT'),
      edge(a[0], a[4], 'BUSINESS_OWNER'),
      edge(a[0], a[0], 'REFERRAL')
    };
    Test.startTest();
    Map<String, Object> result = AccountNetworkController.network(a[0].Id, false);
    Test.stopTest();
    Assert.areEqual(a[0].Id, result.get('root'), 'Keep original root');
    Assert.areEqual(
      2,
      ((List<Map<String, Object>>) result.get('edges')).size(),
      'Skip disconnected, stale, invalid and self links'
    );
    Assert.areEqual(
      new Set<Id>{ a[0].Id, a[1].Id, a[2].Id },
      ((Map<Id, String>) result.get('names')).keySet(),
      'Only reachable accounts'
    );
  }
  @IsTest
  static void bulkNeighbors() {
    List<Account> a = createAccounts(252);
    AccountNetworkController.testRows = new List<Map<String, Object>>();
    for (Integer i = 1; i < a.size(); i++) {
      AccountNetworkController.testRows.add(edge(a[i], a[0], 'REFERRAL'));
    }
    Test.startTest();
    Map<String, Object> result = AccountNetworkController.network(a[0].Id, true);
    Test.stopTest();
    Assert.areEqual(251, ((List<Map<String, Object>>) result.get('edges')).size(), 'Load every inbound link');
  }
  @IsTest
  static void deletedNeighbor() {
    List<Account> a = createAccounts(2);
    AccountNetworkController.testRows = new List<Map<String, Object>>{ edge(a[0], a[1], 'REFERRAL') };
    delete as user a[1];
    Test.startTest();
    Map<String, Object> result = AccountNetworkController.network(a[0].Id, true);
    Test.stopTest();
    Assert.areEqual(1, ((Map<Id, String>) result.get('names')).size(), 'Missing neighbor is never returned');
  }
  @IsTest
  static void rejectWrongRecordType() {
    Test.startTest();
    try {
      AccountNetworkController.network(UserInfo.getUserId(), false);
      Assert.fail('Expected an invalid record error');
    } catch (AuraHandledException expected) {
      Assert.areEqual(0, Limits.getQueries(), 'Reject non-accounts before querying');
    }
    Test.stopTest();
  }
  @IsTest
  static void rejectCappedResult() {
    List<Account> a = createAccounts(2);
    AccountNetworkController.testRows = new List<Map<String, Object>>();
    for (Integer i = 0; i < 2000; i++) {
      AccountNetworkController.testRows.add(edge(a[0], a[1], 'REFERRAL'));
    }
    Test.startTest();
    try {
      AccountNetworkController.network(a[0].Id, false);
      Assert.fail('Expected incomplete result error');
    } catch (AuraHandledException expected) {
      Assert.areEqual(1, Limits.getQueries(), 'No hydration of a truncated graph');
    }
    Test.stopTest();
  }

  @IsTest
  static void positionalRowsUseMetadataOrder() {
    List<Account> a = createAccounts(2);
    // Match the live ConnectApi array format and deliberately scramble key order.
    AccountNetworkController.testPayload = new Map<String, Object>{
      'done' => true,
      'rowCount' => 1,
      'metadata' => new Map<String, Object>{
        'relation_id' => new Map<String, Object>{ 'placeInOrder' => 5 },
        'confidence' => new Map<String, Object>{ 'placeInOrder' => 4 },
        'kind' => new Map<String, Object>{ 'placeInOrder' => 2 },
        'src' => new Map<String, Object>{ 'placeInOrder' => 0 },
        'dst' => new Map<String, Object>{ 'placeInOrder' => 1 },
        'period' => new Map<String, Object>{ 'placeInOrder' => 3 }
      },
      'data' => new List<Object>{
        new List<Object>{
          String.valueOf(a[1].Id),
          String.valueOf(a[0].Id),
          'REFERRAL',
          '2026-12-15',
          92.75,
          null
        }
      }
    };
    Test.startTest();
    Map<String, Object> result = AccountNetworkController.network(a[0].Id, false);
    Test.stopTest();
    List<Map<String, Object>> edges = (List<Map<String, Object>>) result.get('edges');
    Assert.areEqual(1, edges.size(), 'Visible inbound edge');
    Assert.areEqual(String.valueOf(a[1].Id), edges[0].get('src'), 'Keep the referring account');
    Assert.areEqual(String.valueOf(a[0].Id), edges[0].get('dst'), 'Keep the referred account');
    Assert.areEqual('REFERRAL', edges[0].get('kind'), 'Decode the role');
    Assert.areEqual(92.75, edges[0].get('confidence'), 'Preserve the confidence value');
    Assert.areEqual('2026-12-15', edges[0].get('period'), 'Preserve the date');
  }

  @IsTest
  static void rejectIncompleteMetadata() {
    List<Account> a = createAccounts(1);
    AccountNetworkController.testPayload = new Map<String, Object>{
      'done' => true,
      'data' => new List<Object>{ new List<Object>{ String.valueOf(a[0].Id) } }
    };
    Test.startTest();
    try {
      AccountNetworkController.network(a[0].Id, false);
      Assert.fail('Missing metadata must never guess relationship direction');
    } catch (AuraHandledException expected) {
      Assert.areEqual(1, Limits.getQueries(), 'No hydration for ambiguous data');
    }
    Test.stopTest();
  }
}
