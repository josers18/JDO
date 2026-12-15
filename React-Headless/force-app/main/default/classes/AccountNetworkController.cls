/** Read-only Data 360 relationships for the current Account record. */
public with sharing class AccountNetworkController {
  @TestVisible
  private static List<Map<String, Object>> testRows;
  @TestVisible
  private static Map<String, Object> testPayload;
  private static final Integer ROW_LIMIT = 2000;

  /**
   * Returns paths reachable through CRM records visible to this viewer.
   * @param recordId Account at the center of this read
   * @param directOnly Request one hop when expanding a deeper node
   * @return Root ID, visible names and verified links
   */
  @AuraEnabled(cacheable=true)
  public static Map<String, Object> network(Id recordId, Boolean directOnly) {
    if (recordId == null || recordId.getSObjectType() != Account.SObjectType) {
      throw new AuraHandledException('Choose an Account record.');
    }
    try {
      Account root = [SELECT Id, Name FROM Account WHERE Id = :recordId WITH USER_MODE LIMIT 1];
      List<Map<String, Object>> rows = readLinks(root.Id, directOnly == true);
      if (rows.size() >= ROW_LIMIT) {
        throw new AuraHandledException('The network exceeds the query limit.');
      }
      return visibleNetwork(root, rows);
    } catch (AuraHandledException handled) {
      throw handled;
    } catch (Exception ex) {
      throw new AuraHandledException(
        'Unable to load account connections. Try again or contact your Salesforce administrator.'
      );
    }
  }

  // The query is fixed. Only the canonical Salesforce ID from the user-mode read is interpolated.
  private static List<Map<String, Object>> readLinks(Id accountId, Boolean directOnly) {
    String key = String.escapeSingleQuotes(String.valueOf(accountId));
    String focus = directOnly ? '' : ' UNION SELECT neighbor FROM arcs WHERE center_id=\'' + key + '\'';
    ConnectApi.CdpQueryInput input = new ConnectApi.CdpQueryInput();
    input.sql =
      'WITH links AS (' +
      ' SELECT src_account_id__c src, dst_account_id__c dst, edge_type__c kind,' +
      ' CAST(edge_discovered_date__c AS VARCHAR) period, CASE WHEN edge_type__c IN (\'REFERRAL\',\'BUSINESS_OWNER\') THEN confidence_pct__c ELSE NULL END confidence,' +
      ' CAST(NULL AS VARCHAR) relation_id FROM BT_Synth_Relationship_Graph__dlm' +
      ' WHERE src_account_id__c LIKE \'001%\' AND dst_account_id__c LIKE \'001%\'' +
      ' AND src_account_id__c <> dst_account_id__c AND edge_type__c IN (' +
      ' \'REFERRAL\',\'BUSINESS_OWNER\',\'EMPLOYED_BY\',\'FORMER_EMPLOYEE\',\'CUSTOMER_OF\',\'SUPPLIES\',\'LOGISTICS_FOR\',\'SERVICE_FOR\',' +
      ' \'PARENT_OF\',\'TRUSTEE_OF\',\'BENEFICIARY_OF\',\'CPA_FOR\',\'ATTORNEY_FOR\',\'ESTATE_PLANNER_FOR\',\'BUSINESS_PARTNER\',\'EXECUTIVE_AT\')' +
      ' UNION ALL SELECT ac.ssot__AccountId__c, m.ssot__Id__c, \'CONTACT\', NULL, NULL, ac.ssot__Id__c' +
      ' FROM ssot__AccountContact__dlm ac JOIN ssot__Account__dlm m ON m.PersonContactId__c=ac.ssot__IndividualId__c' +
      ' WHERE ac.ssot__IsActive__c=true AND ac.ssot__AccountId__c<>m.ssot__Id__c' +
      ' AND ac.ssot__DataSourceObjectId__c=\'AccountContactRelation\'),' +
      ' arcs AS (SELECT src center_id,dst neighbor,links.* FROM links UNION ALL SELECT dst,src,links.* FROM links),' +
      ' focus AS (SELECT center_id FROM arcs WHERE center_id=\'' +
      key +
      '\'' +
      focus +
      ')' +
      ' SELECT DISTINCT a.src,a.dst,a.kind,a.period,a.confidence,a.relation_id FROM arcs a JOIN focus f ON a.center_id=f.center_id' +
      ' WHERE a.center_id=\'' +
      key +
      '\' OR NOT ((a.center_id=a.src AND a.kind IN (\'CPA_FOR\',\'ATTORNEY_FOR\',\'ESTATE_PLANNER_FOR\',\'SUPPLIES\',\'LOGISTICS_FOR\',\'SERVICE_FOR\'))' +
      ' OR (a.center_id=a.dst AND a.kind IN (\'EMPLOYED_BY\',\'FORMER_EMPLOYEE\',\'CUSTOMER_OF\'))) LIMIT ' +
      ROW_LIMIT;
    if (testPayload != null) {
      return decodeRows(testPayload);
    }
    Object response = testRows != null
      ? (Object) new Map<String, Object>{ 'done' => true, 'data' => testRows }
      : (Object) ConnectApi.CdpQuery.queryAnsiSqlV2(input);
    Map<String, Object> payload = (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(response));
    return decodeRows(payload);
  }

  // Data 360 may return positional arrays or named objects. Its metadata map
  // is unordered, so only placeInOrder determines which cell holds each field.
  private static List<Map<String, Object>> decodeRows(Map<String, Object> payload) {
    if (payload.get('done') == false || !(payload.get('data') instanceof List<Object>)) {
      throw new AuraHandledException('Data 360 returned an incomplete network.');
    }
    List<Object> data = (List<Object>) payload.get('data');
    if (
      payload.get('rowCount') != null &&
      Integer.valueOf(String.valueOf(payload.get('rowCount'))) != data.size()
    ) {
      throw new AuraHandledException('Data 360 returned an incomplete network.');
    }
    List<Map<String, Object>> rows = new List<Map<String, Object>>();
    List<String> columns;
    for (Object raw : data) {
      Map<String, Object> fields = new Map<String, Object>();
      if (raw instanceof List<Object>) {
        List<Object> cells = (List<Object>) raw;
        if (columns == null) {
          columns = orderedColumns((Map<String, Object>) payload.get('metadata'));
        }
        if (cells.size() != columns.size()) {
          throw new AuraHandledException('Data 360 returned an incomplete relationship.');
        }
        for (Integer i = 0; i < columns.size(); i++) {
          fields.put(columns[i], cells[i]);
        }
      } else {
        Map<String, Object> row = (Map<String, Object>) raw;
        for (String field : row.keySet()) {
          fields.put(field.toLowerCase(), row.get(field));
        }
      }
      rows.add(fields);
    }
    return rows;
  }

  private static List<String> orderedColumns(Map<String, Object> metadata) {
    if (metadata == null || metadata.size() != 6) {
      throw new AuraHandledException('Data 360 returned unexpected relationship columns.');
    }
    List<String> columns = new List<String>(metadata.size());
    for (String key : metadata.keySet()) {
      Map<String, Object> field = (Map<String, Object>) metadata.get(key);
      Integer slot = Integer.valueOf(String.valueOf(field.get('placeInOrder')));
      if (slot < 0 || slot >= columns.size() || columns[slot] != null) {
        throw new AuraHandledException('Data 360 returned invalid column positions.');
      }
      columns[slot] = key.toLowerCase();
    }
    return columns;
  }

  private static Map<String, Object> visibleNetwork(Account root, List<Map<String, Object>> rows) {
    Set<Id> ids = new Set<Id>();
    Set<Id> relationIds = new Set<Id>();
    for (Map<String, Object> row : rows) {
      ids.add((Id) row.get('src'));
      ids.add((Id) row.get('dst'));
      if (row.get('relation_id') != null) {
        relationIds.add((Id) row.get('relation_id'));
      }
    }
    Map<Id, Account> peers = new Map<Id, Account>(
      [SELECT Id, Name FROM Account WHERE Id IN :ids WITH USER_MODE]
    );
    Map<Id, AccountContactRelation> contacts = visibleContacts(relationIds);
    Map<Id, Account> ownership = ownershipTypes(ids);
    List<Map<String, Object>> verified = new List<Map<String, Object>>();
    Set<Id> direct = new Set<Id>{ root.Id };
    for (Map<String, Object> row : rows) {
      Id src = (Id) row.get('src');
      Id dst = (Id) row.get('dst');
      if (src == dst || !peers.containsKey(src) || !peers.containsKey(dst)) {
        continue;
      }
      if (
        row.get('kind') == 'BUSINESS_OWNER' &&
        (ownership.get(src)?.IsPersonAccount != true ||
        ownership.get(dst)?.RecordType?.DeveloperName != 'IndustriesBusiness')
      ) {
        continue;
      }
      if (row.get('kind') == 'CONTACT') {
        AccountContactRelation link = contacts.get((Id) row.get('relation_id'));
        if (
          link == null ||
          link.AccountId != src ||
          link.Contact?.AccountId != dst ||
          link.Contact?.Account?.PersonContactId != link.ContactId
        ) {
          continue;
        }
        row.put('role', link.Roles);
        row.put('period', link.StartDate);
      }
      row.remove('relation_id');
      if (src == root.Id) {
        direct.add(dst);
      }
      if (dst == root.Id) {
        direct.add(src);
      }
      verified.add(row);
    }
    return connectedPaths(root, peers, verified, direct);
  }

  private static Map<Id, AccountContactRelation> visibleContacts(Set<Id> relationIds) {
    Map<Id, AccountContactRelation> contacts = new Map<Id, AccountContactRelation>();
    if (!relationIds.isEmpty()) {
      try {
        contacts = new Map<Id, AccountContactRelation>(
          [
            SELECT
              Id,
              AccountId,
              Contact.AccountId,
              Contact.Account.PersonContactId,
              ContactId,
              Roles,
              StartDate
            FROM AccountContactRelation
            WHERE Id IN :relationIds AND IsActive = TRUE
            WITH USER_MODE
          ]
        );
      } catch (QueryException denied) {
        // Omit inaccessible contact roles while preserving unrelated paths.
        contacts.clear();
      }
    }
    return contacts;
  }

  private static Map<Id, Account> ownershipTypes(Set<Id> ids) {
    if (
      !Account.IsPersonAccount.getDescribe().isAccessible() ||
      !Account.RecordTypeId.getDescribe().isAccessible()
    ) {
      return new Map<Id, Account>();
    }
    return new Map<Id, Account>(
      [SELECT Id, IsPersonAccount, RecordType.DeveloperName FROM Account WHERE Id IN :ids WITH USER_MODE]
    );
  }

  private static Map<String, Object> connectedPaths(
    Account root,
    Map<Id, Account> peers,
    List<Map<String, Object>> verified,
    Set<Id> direct
  ) {
    Map<Id, String> names = new Map<Id, String>{ root.Id => root.Name };
    List<Map<String, Object>> edges = new List<Map<String, Object>>();
    for (Map<String, Object> row : verified) {
      Id src = (Id) row.get('src');
      Id dst = (Id) row.get('dst');
      if (!direct.contains(src) && !direct.contains(dst)) {
        continue;
      }
      names.put(src, peers.get(src).Name);
      names.put(dst, peers.get(dst).Name);
      edges.add(row);
    }
    return new Map<String, Object>{ 'root' => root.Id, 'names' => names, 'edges' => edges };
  }
}
