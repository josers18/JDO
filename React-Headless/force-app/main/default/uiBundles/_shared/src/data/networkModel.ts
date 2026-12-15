import { demoRoles, networkPrompt } from './networkRoles';
type Kind = 'REFERRAL' | 'BUSINESS_OWNER' | 'CONTACT' | keyof typeof demoRoles;
export function demoRole(kind: Kind) {
  return kind === 'REFERRAL' || kind === 'BUSINESS_OWNER' || kind === 'CONTACT' ? undefined : demoRoles[kind];
}
export const filters = new Map<string, Kind[]>([
  ['All paths', []],
  ['Family', ['PARENT_OF']],
  ['Trusts', ['TRUSTEE_OF', 'BENEFICIARY_OF']],
  ['Advisors', ['CPA_FOR', 'ATTORNEY_FOR', 'ESTATE_PLANNER_FOR']],
  ['Partners & executives', ['BUSINESS_PARTNER', 'EXECUTIVE_AT']],
  ['Employment', ['EMPLOYED_BY', 'FORMER_EMPLOYEE']],
  ['Trade', ['CUSTOMER_OF', 'SUPPLIES', 'LOGISTICS_FOR', 'SERVICE_FOR']],
  ['Referrals', ['REFERRAL']],
  ['Business owners', ['BUSINESS_OWNER']],
  ['CRM contacts', ['CONTACT']],
]);
export const networkFilters = [...filters.keys()];
export type Candidate = {
  root_id: string;

  src: string;
  dst: string;
  period: string | null;
  kind: Kind;
  confidence: number | string | null;
  relation_id: string | null;
};
export type Connection = Pick<Candidate, 'src' | 'dst' | 'period' | 'kind' | 'confidence'> & {
  role?: string;
};
export type Step = { id: string; edge: Connection };
export type Branch = Step & { further: Step[] };
export type Network = { root: string; branches: Branch[] };

// Reaching a common provider does not imply a personal relationship between
// its clients or employees. Keep direct links on the provider's own network.
export const providers = [
  'CPA_FOR',
  'ATTORNEY_FOR',
  'ESTATE_PLANNER_FOR',
  'SUPPLIES',
  'LOGISTICS_FOR',
  'SERVICE_FOR',
];
export const workplaces = ['EMPLOYED_BY', 'FORMER_EMPLOYEE', 'CUSTOMER_OF'];
export function steps(id: string, edges: Connection[]): Step[] {
  return edges.flatMap(edge => {
    if (edge.src === id) return [{ id: edge.dst, edge }];
    if (edge.dst === id) return [{ id: edge.src, edge }];
    return [];
  });
}

export function uniqueLinks(edges: Connection[]) {
  const distinct = new Map<string, Connection>();
  for (const edge of edges) {
    if (edge.src === edge.dst) continue;
    const key = [edge.src, edge.dst, edge.kind].join('/');
    if ((distinct.get(key)?.period ?? '') <= (edge.period ?? '')) distinct.set(key, edge);
  }
  return [...distinct.values()].sort(
    (a, b) =>
      Number(!!demoRole(b.kind)) - Number(!!demoRole(a.kind)) ||
      Number(b.kind === 'BUSINESS_OWNER') - Number(a.kind === 'BUSINESS_OWNER') ||
      Number(b.confidence) - Number(a.confidence) ||
      a.src.localeCompare(b.src) ||
      a.dst.localeCompare(b.dst)
  );
}
export function canTraverse(center: string, { edge }: Step) {
  return (
    !(edge.src === center && providers.includes(edge.kind)) &&
    !(edge.dst === center && workplaces.includes(edge.kind))
  );
}
export function branchesFor(root: string, edges: Connection[], kinds: Kind[] = []): Branch[] {
  const links = uniqueLinks(edges);
  return steps(root, links)
    .map(step => ({
      ...step,
      further: steps(step.id, links).filter(
        other =>
          other.id !== root &&
          canTraverse(step.id, other) &&
          (!kinds.length || kinds.includes(step.edge.kind) || kinds.includes(other.edge.kind))
      ),
    }))
    .filter(step => !kinds.length || kinds.includes(step.edge.kind) || step.further.length)
    .sort((a, b) => priority(b) - priority(a) || b.further.length - a.further.length);
}

// Surface ownership and referral opportunities through members ahead of longer
// branches that only add contact records.
function priority(branch: Branch) {
  if (!branch.further.length) return 0;
  if (branch.further.some(step => demoRole(step.edge.kind))) return 4;
  if (branch.further.some(step => step.edge.kind === 'BUSINESS_OWNER')) return 3;
  if (branch.further.some(step => step.edge.kind === 'REFERRAL')) return 2;
  return 1;
}

export type CustomerType = 'Retail' | 'Wealth' | 'Commercial' | 'Small business' | 'Other customer';
export type Customers = Map<string, { type: CustomerType; count: number }>;
export function customerLabel(type: CustomerType) {
  return type === 'Other customer' ? 'Bank customer' : type + ' customer';
}

export function customerType(category: string): CustomerType {
  switch (category) {
    case 'Retail':
      return 'Retail';
    case 'Wealth Management':
      return 'Wealth';
    case 'Small Business':
      return 'Small business';
    case 'Commercial Banking':
      return 'Commercial';
    default:
      return 'Other customer';
  }
}

export function reach(network: Network) {
  return new Set(network.branches.flatMap(b => [b.id, ...b.further.map(s => s.id)])).size;
}
export function edgeLabel({ edge, id }: Step) {
  const outgoing = id === edge.dst;
  const demo = demoRole(edge.kind);
  if (demo) return demo[outgoing ? 0 : 1];
  if (edge.kind === 'CONTACT') return outgoing ? edge.role || 'CRM contact' : 'Linked account';
  if (edge.kind === 'BUSINESS_OWNER') return outgoing ? 'Owns' : 'Owned by';
  return outgoing ? 'Referred' : 'Referred by';
}

export function reviewQuestion(path: Step[]) {
  for (const step of path) {
    const { kind, dst } = step.edge;
    if (kind !== 'REFERRAL' && kind !== 'CONTACT' && kind !== 'BUSINESS_OWNER')
      return networkPrompt(kind, step.id === dst);
  }
  if (path.some(s => s.edge.kind === 'CONTACT' && s.edge.role?.toLowerCase().includes('dependent')))
    return 'Confirm the dependent’s role and who can participate before discussing this connection.';
  if (path.some(s => s.edge.kind === 'BUSINESS_OWNER'))
    return 'Confirm the ownership link before discussing succession or business liquidity.';
  if (path.some(s => s.edge.kind === 'REFERRAL'))
    return 'Verify the referral and ask for permission before requesting an introduction.';
  return 'Confirm who should join the next review and what may be shared.';
}
