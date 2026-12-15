import { executeGraphQL } from '@shared/data/graphqlClient';
import { bookAccountFilter, queryDataCloud } from '@shared/data/dataCloudClient';
type Scalar = string | number | boolean | null;
type Field = { value?: Scalar };
export type RecordNode = { Id: string; [key: string]: unknown };
export function field(node: RecordNode | undefined, key: string): Scalar {
  const value = node?.[key];
  return typeof value === 'object' && value !== null && 'value' in value
    ? ((value as Field).value ?? null)
    : null;
}

export function stringField(node: RecordNode | undefined, key: string): string {
  return String(field(node, key) ?? '');
}

export function relation(node: RecordNode | undefined, key: string): RecordNode | undefined {
  const value = node?.[key];
  if (value && typeof value === 'object' && 'Id' in value && typeof value.Id === 'string')
    return value as RecordNode;
}

export const isAccount = (id: string) => /^001[a-z0-9]{12}([a-z0-9]{3})?$/i.test(id);
export type Scope = { owner: string; ids: string[] };
export function validate({ owner, ids }: Scope) {
  if (!/^005[a-z0-9]{12}([a-z0-9]{3})?$/i.test(owner) || ids.length > 50 || !ids.every(isAccount))
    throw Error('Invalid practice selection');
}
type Connection = {
  edges: { node: RecordNode }[];
  pageInfo: { hasNextPage: boolean; endCursor: string };
  totalCount: number;
};
export async function records(object: string, where: string, fields: string) {
  const rows = new Map<string, RecordNode>();
  let after = '';
  for (;;) {
    const result = await executeGraphQL<{
      uiapi: { query: { items: Connection } };
    }>(`query Practice { uiapi { query { items: ${object}(first:200, where:{${where}} ${after}) {
 totalCount pageInfo{ hasNextPage endCursor } edges {node{ Id ${fields
   .split(' ')
   .map(f =>
     f === 'RecordType!'
       ? 'RecordType @optional { Id DeveloperName @optional { value } }'
       : f.endsWith('!')
         ? f.slice(0, -1) + ' @optional { Id Name @optional { value } }'
         : f + ' @optional { value }'
   )
   .join(' ')} }}
 } } } }`);
    const page = result.uiapi.query.items;
    const before = rows.size;
    page.edges.forEach(({ node }) => rows.set(node.Id, node));
    if (!page.pageInfo.hasNextPage) {
      if (rows.size !== page.totalCount) throw Error('Incomplete source');
      return [...rows.values()];
    }
    if (before === rows.size || !page.pageInfo.endCursor) throw Error('Pagination stalled');
    after = 'after:' + JSON.stringify(page.pageInfo.endCursor);
  }
}
export function accountFilter(s: Scope) {
  validate(s);
  return `OwnerId:{eq:"${s.owner}"}` + (s.ids.length ? ',Id:{in:' + JSON.stringify(s.ids) + '}' : '');
}
export function predicate(s: Scope, col: string) {
  validate(s);
  return (
    col +
    ' ' +
    bookAccountFilter(s.owner).accountFilter +
    (s.ids.length ? ' AND ' + col + " IN ('" + s.ids.join("','") + "')" : '')
  );
}
export async function read<T>(sql: string) {
  const result = await queryDataCloud<T>(sql, 2000);
  if (result.warning || result.rows.length >= 2000 || result.rowCount !== result.rows.length)
    throw Error('Incomplete data');
  return result.rows;
}
