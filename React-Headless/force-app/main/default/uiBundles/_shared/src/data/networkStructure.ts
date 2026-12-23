import { steps, type Connection } from './networkModel';

type Value<T = string> = { value: T | null };
type Named = { Id: string; Name?: Value };
type Person = Named & { Title?: Value; Account?: Named & { PersonContactId?: Value } };
type Page<T> = { edges: { node: T }[]; pageInfo?: { hasNextPage: boolean } };
export type StructureData = {
  uiapi: {
    query: {
      focus: Page<Named & { Parent?: Named; IsPersonAccount?: Value<boolean> }>;
      children?: Page<Named>;
      standardReverse?: StructureData['uiapi']['query']['standard'];
      standard?: Page<{ Account?: Named; RelatedAccount?: Named; PartyRoleRelation?: Named }>;
      fscReverse?: StructureData['uiapi']['query']['fsc'];
      fsc?: Page<{
        FinServ__Account__r?: Named;
        FinServ__RelatedAccount__r?: Named;
        FinServ__Role__r?: Named;
      }>;
      relations?: Page<{ Contact?: Person; IsActive?: Value<boolean>; Roles?: Value; StartDate?: Value }>;
      contacts?: Page<Person>;
    };
  };
};

export function structureFor(id: string, data?: StructureData) {
  const query = data?.uiapi?.query;
  const focus = query?.focus?.edges[0]?.node;
  const names = new Map<string, string>();
  const edges: Connection[] = [];
  if (!query || focus?.Id !== id || !focus.Name?.value) return { names, edges, partial: true };
  const partial = [query.children, query.standard, query.standardReverse, query.fsc, query.fscReverse, query.relations, query.contacts].some(
    page => !page || page.pageInfo?.hasNextPage
  );
  function add(
    account: Named | undefined,
    peer: Named | undefined,
    kind: Connection['kind'],
    role?: string,
    title?: string,
    period: string | null = null
  ) {
    if (
      !account?.Name?.value ||
      !peer?.Name?.value ||
      account.Id === peer.Id ||
      (account.Id !== id && peer.Id !== id)
    )
      return;
    names.set(account.Id, account.Name.value);
    names.set(peer.Id, peer.Name.value);
    edges.push({ src: account.Id, dst: peer.Id, kind, role, title, period, confidence: null });
  }
  // Orient reciprocal FSC roles in the same direction as Account.ParentId.
  function company(a?: Named, b?: Named, role?: string | null) {
    if (/^(holding company|parent( company)?)$/i.test(role || '')) add(b, a, 'SUBSIDIARY');
    else if (/^(subsidiary|child( company)?)$/i.test(role || '')) add(a, b, 'SUBSIDIARY');
    else add(a, b, 'RELATED_ACCOUNT', role || undefined);
  }
  add(focus.Parent, focus, 'SUBSIDIARY');
  for (const { node } of query.children?.edges ?? []) add(focus, node, 'SUBSIDIARY');
  for (const { node } of [...(query.standard?.edges ?? []), ...(query.standardReverse?.edges ?? [])])
    company(node.Account, node.RelatedAccount, node.PartyRoleRelation?.Name?.value);
  for (const { node } of [...(query.fsc?.edges ?? []), ...(query.fscReverse?.edges ?? [])])
    company(node.FinServ__Account__r, node.FinServ__RelatedAccount__r, node.FinServ__Role__r?.Name?.value);

  for (const { node } of query.relations?.edges ?? []) {
    const contact = node.Contact;
    if (node.IsActive?.value !== true || !contact) continue;
    const account = contact.Account;
    const person = account?.PersonContactId?.value === contact.Id ? account : contact;
    add(
      focus,
      person,
      'CONTACT',
      node.Roles?.value || undefined,
      contact.Title?.value || undefined,
      node.StartDate?.value
    );
  }
  // Only use direct contacts when no junctions exist. Never revive inactive
  // links, or add a Person Account's built-in contact as its own neighbor.
  if (focus.IsPersonAccount?.value === false && query.relations?.edges.length === 0)
    for (const { node } of query.contacts?.edges ?? [])
      add(focus, node, 'CONTACT', undefined, node.Title?.value || undefined);
  return { names, edges, partial };
}

// New CRM-only Accounts were outside the Data 360 two-hop prefetch. Load
// their outgoing links on demand, without treating Contacts as Accounts.
export function mergeStructure(id: string, existing: Connection[], extra: Connection[]) {
  const known = new Set(steps(id, existing).map(step => step.id));
  return [
    ...existing,
    ...steps(id, extra).map(({ id: peer, edge }) => ({
      ...edge,
      discover: peer.startsWith('001') && !known.has(peer),
    })),
  ];
}

// Expand all can encounter hundreds of companies. Limit concurrent reads per
// graph and let callers discard collapsed branches before doing any I/O.
export function expansionQueue() {
  const waiting: (() => void)[] = [];
  let active = 0;
  return async function run<T>(task: () => Promise<T>) {
    if (active >= 3) await new Promise<void>(resolve => waiting.push(resolve));
    else active++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
