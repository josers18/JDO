import { executeGraphQL } from '@shared/data/graphqlClient';
import {
  accountFilter,
  isAccount,
  type Scope,
  field,
  relation,
  stringField as str,
  type RecordNode,
} from '@shared/data/networkSource';

export type BookAccount = {
  id: string;
  name: string;
  city: string;
  kind: 'Households' | 'People' | 'Businesses' | 'Other accounts';
};
type Page = {
  totalCount: number;
  pageInfo: { hasNextPage: boolean };
  edges: { node: RecordNode }[];
};

// Books can exceed UI API's standard cursor window. Seek from the last
// Salesforce ID and verify the first total before presenting the universe.
export async function loadBook(scope: Scope) {
  const where = accountFilter(scope);
  const book = new Map<string, BookAccount>();
  let expected: number | undefined;
  let after = '';
  for (;;) {
    const result = await executeGraphQL<{ uiapi: { query: { items: Page } } }>(`query WealthGraphBook {
      uiapi { query { items: Account(first:1000, where:{${where}${after}}, orderBy:{Id:{order:ASC}}) {
        totalCount pageInfo { hasNextPage }
        edges { node { Id Name @optional { value } BillingCity @optional { value }
          IsPersonAccount @optional { value } RecordType @optional { Id DeveloperName @optional { value } }
        } }
      } } }
    }`);
    const page = result.uiapi.query.items;
    expected ??= page.totalCount;
    for (const { node } of page.edges) {
      if (!isAccount(node.Id) || book.has(node.Id) || (scope.ids.length && !scope.ids.includes(node.Id)))
        throw Error('Unexpected book account');
      book.set(node.Id, {
        id: node.Id,
        name: str(node, 'Name') || node.Id,
        city: str(node, 'BillingCity'),
        kind:
          str(relation(node, 'RecordType'), 'DeveloperName') === 'IndustriesHousehold'
            ? 'Households'
            : field(node, 'IsPersonAccount') === true
              ? 'People'
              : str(relation(node, 'RecordType'), 'DeveloperName') === 'IndustriesBusiness'
                ? 'Businesses'
                : 'Other accounts',
      });
    }
    if (!page.pageInfo.hasNextPage) break;
    const last = page.edges[page.edges.length - 1]?.node.Id;
    if (!last || scope.ids.length || book.size >= expected) throw Error('Incomplete book');
    after = ',Id:{gt:"' + last + '"}';
  }
  if (book.size !== expected) throw Error('Incomplete book');
  return [...book.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
