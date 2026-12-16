import { executeGraphQL } from './graphqlClient';
import { structureQuery } from './networkStructureQuery';
import { structureFor, mergeStructure, type StructureData } from './networkStructure';
import {
  isAccount,
  predicate,
  read,
  records,
  field,
  relation,
  stringField as str,
  type RecordNode,
} from './networkSource';
import { networkProfiles } from './networkMetrics';
import { demoRoles } from './networkRoles';
import {
  filters,
  providers,
  workplaces,
  steps,
  uniqueLinks,
  canTraverse,
  branchesFor,
  type Candidate,
  type Connection,
  type Network,
  type Step,
} from './networkModel';

// Books must supply a banker. Individual records use the signed-in user's visibility.
type Scope = { owner?: string; ids: string[] };
function networkPredicate({ owner, ids }: Scope, column: string) {
  if (ids.length !== 1 || !isAccount(ids[0])) throw Error('Invalid network account');
  return owner === undefined ? column + " = '" + ids[0] + "'" : predicate({ owner, ids }, column);
}
const sqlList = (types: string[]) => types.map(k => "'" + k + "'").join(',');

const canFollow = (alias: string) =>
  `NOT ((${alias}.center_id=${alias}.src AND ${alias}.kind IN (${sqlList(providers)})) OR (${alias}.center_id=${alias}.dst AND ${alias}.kind IN (${sqlList(workplaces)})))`;
// Only traverse the account the advisor opened. Keep both directions so
// the evidence panel can show who referred or advised whom.
function candidates(scope: Scope, center?: string) {
  if (scope.ids.length !== 1) throw Error('Choose one network account');
  if (center !== undefined && !isAccount(center)) throw Error('Invalid network account');
  // Anchor deeper reads to the original book owner. Only the clicked account
  // becomes a traversal point, never a replacement root for follow-up.
  const focus = center
    ? `SELECT ssot__Id__c AS root_id, '${center}' AS focus_id
    FROM ssot__Account__dlm WHERE ${networkPredicate(scope, 'ssot__Id__c')}`
    : `
    SELECT center_id AS root_id, center_id AS focus_id FROM direct
    UNION SELECT center_id AS root_id, neighbor AS focus_id FROM direct`;
  return read<Candidate>(`WITH links AS (
    SELECT src_account_id__c src, dst_account_id__c dst, edge_type__c kind,
      CASE WHEN edge_type__c IN ('REFERRAL','BUSINESS_OWNER') THEN confidence_pct__c ELSE NULL END confidence, CAST(edge_discovered_date__c AS VARCHAR) period,
      CAST(NULL AS VARCHAR) relation_id
    FROM BT_Synth_Relationship_Graph__dlm
    WHERE (edge_type__c IN ('REFERRAL',${sqlList(Object.keys(demoRoles))}) OR (edge_type__c='BUSINESS_OWNER'
      AND dst_account_id__c NOT IN (SELECT ssot__Id__c FROM ssot__Account__dlm
        WHERE ssot__AccountTypeId__c='Household' AND ssot__Id__c IS NOT NULL)))
      AND src_account_id__c LIKE '001%' AND dst_account_id__c LIKE '001%'
      AND src_account_id__c <> dst_account_id__c
    UNION ALL
    SELECT ac.ssot__AccountId__c, m.ssot__Id__c, 'CONTACT', NULL, NULL, ac.ssot__Id__c
    FROM ssot__AccountContact__dlm ac
    JOIN ssot__Account__dlm m ON m.PersonContactId__c = ac.ssot__IndividualId__c
    WHERE ac.ssot__AccountId__c <> m.ssot__Id__c AND ac.ssot__IsActive__c=true
      AND ac.ssot__DataSourceObjectId__c='AccountContactRelation'
  ), arcs AS (
    SELECT src AS center_id, dst AS neighbor, links.* FROM links
    UNION ALL SELECT dst, src, links.* FROM links
  ), direct AS (
    SELECT center_id, neighbor FROM arcs WHERE ${networkPredicate(scope, 'center_id')}
  ), focus_ids AS (${focus})
  SELECT DISTINCT f.root_id, l.src, l.dst, l.kind, l.period, l.relation_id, l.confidence
  FROM focus_ids f JOIN arcs l ON f.focus_id=l.center_id
  WHERE f.focus_id=f.root_id OR ${canFollow('l')} LIMIT 2000`);
}

async function lookup(object: 'Account' | 'AccountContactRelation', ids: string[], fields: string) {
  const unique = [...new Set(ids)];
  const rows = new Map<string, RecordNode>();
  for (let i = 0; i < unique.length; i += 50) {
    const batch = await records(object, 'Id:{in:' + JSON.stringify(unique.slice(i, i + 50)) + '}', fields);
    for (const row of batch) rows.set(row.Id, row);
  }
  return rows;
}

// A CRM account, client category or simulated CUSTOMER_OF edge alone doesn't
// establish a banking relationship. Confirm an open product under sharing/FLS.
async function activeProducts(ids: string[]) {
  const products: RecordNode[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const holdings = await records(
      'FinServ__FinancialAccount__c',
      'FinServ__PrimaryOwner__c:{in:' +
        JSON.stringify(ids.slice(i, i + 50)) +
        '},FinServ__Status__c:{in:["Open","Active"]}',
      'FinServ__PrimaryOwner__c FinServ__Status__c FinServ__Balance__c CurrencyIsoCode'
    );
    products.push(...holdings);
  }
  return products;
}

async function readLinks(scope: Scope, center?: string) {
  const rows = await candidates(scope, center);
  const rootId = scope.ids[0];
  const id = center ?? rootId;
  const structure = structureFor(
    id,
    await executeGraphQL<StructureData>(structureQuery, { id }).catch(() => undefined)
  );
  const ids = [
    ...new Set([
      rootId,
      id,
      ...rows.flatMap(r => [r.src, r.dst]).filter(isAccount),
      ...[...structure.names.keys()].filter(isAccount),
    ]),
  ];
  const [accounts, contacts, products] = await Promise.all([
    lookup(
      'Account',
      ids,
      (scope.owner ? 'OwnerId ' : '') +
        'Name PersonContactId IsPersonAccount RecordType! FinServ__ClientCategory__c'
    ),
    lookup(
      'AccountContactRelation',
      rows.flatMap(r =>
        r.relation_id && /^07k[a-z0-9]{12}([a-z0-9]{3})?$/i.test(r.relation_id) ? [r.relation_id] : []
      ),
      'AccountId ContactId IsActive Roles StartDate'
    ),
    activeProducts(ids).catch(() => null),
  ]);
  const customers = networkProfiles(accounts.values(), products ?? []);
  const names = new Map<string, string>();
  for (const [id, row] of accounts) if (str(row, 'Name')) names.set(id, str(row, 'Name'));
  const edges: Connection[] = [];
  for (const { root_id: root, src, dst, kind, confidence, period, relation_id } of rows) {
    if (
      !names.has(root) ||
      !names.has(src) ||
      !names.has(dst) ||
      (scope.owner !== undefined && str(accounts.get(root), 'OwnerId') !== scope.owner) ||
      (scope.ids.length && !scope.ids.includes(root))
    )
      continue;
    // The synthetic owner pool also contains household accounts.
    if (
      kind === 'BUSINESS_OWNER' &&
      (field(accounts.get(src), 'IsPersonAccount') !== true ||
        str(relation(accounts.get(dst), 'RecordType'), 'DeveloperName') !== 'IndustriesBusiness')
    )
      continue;
    if (kind === 'CONTACT') {
      // Recheck the current relation, both endpoints and the role under CRM permissions.
      const record = contacts.get(relation_id ?? '');
      const person = str(accounts.get(dst), 'PersonContactId');
      if (
        !person ||
        field(record, 'IsActive') !== true ||
        str(record, 'AccountId') !== src ||
        str(record, 'ContactId') !== person
      )
        continue;
      edges.push({
        src,
        dst,
        kind,
        confidence: null,
        role: str(record, 'Roles'),
        period: str(record, 'StartDate'),
      });
    } else if (
      kind === 'REFERRAL' ||
      kind === 'BUSINESS_OWNER' ||
      Object.prototype.hasOwnProperty.call(demoRoles, kind)
    )
      edges.push({ src, dst, kind, confidence, period });
  }
  const visible =
    names.has(rootId) &&
    names.has(id) &&
    (scope.owner === undefined || str(accounts.get(rootId), 'OwnerId') === scope.owner);
  const extra = visible
    ? structure.edges.filter(e => [e.src, e.dst].every(peer => names.has(peer) || peer.startsWith('003')))
    : [];
  for (const edge of extra)
    if (edge.dst.startsWith('003')) names.set(edge.dst, structure.names.get(edge.dst)!);
  return {
    names,
    edges: mergeStructure(id, edges, extra),
    customers,
    unavailable: products === null,
    partial: structure.partial,
  };
}

export async function expandConnection(scope: Scope, path: Step[]) {
  const center = path[path.length - 1]?.id;
  if (!center || !isAccount(center) || path.length < 1) throw Error('Missing network path');
  const { names, edges, customers, unavailable, partial } = await readLinks(scope, center);
  const neighbors = steps(center, uniqueLinks(edges)).filter(
    step => canTraverse(center, step) && step.id !== scope.ids[0] && !path.some(p => p.id === step.id)
  );
  return { neighbors, names, customers, unavailable, partial };
}

export async function loadNetwork(scope: Scope) {
  const { names, edges, customers, unavailable, partial } = await readLinks(scope);
  const root = scope.ids[0];
  return {
    names,
    customers,
    unavailable,
    partial,
    forFilter(filter: string): Network {
      const kinds = filters.get(filter);
      if (!kinds) throw Error('Unknown relationship filter');
      return { root, branches: branchesFor(root, edges, kinds) };
    },
  };
}
