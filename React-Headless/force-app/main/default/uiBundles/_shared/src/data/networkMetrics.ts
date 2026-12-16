import { customerLabel, customerType, type Customers, type NetworkType } from './networkModel';
import type { Diagram } from '../components/atlas/network/networkLayout';

type Value = { value?: unknown };
type Account = {
  Id: string;
  RecordType?: { DeveloperName?: Value };
  FinServ__ClientCategory__c?: Value;
};
type Product = {
  Id: string;
  FinServ__PrimaryOwner__c?: Value;
  FinServ__Status__c?: Value;
  FinServ__Balance__c?: Value;
  CurrencyIsoCode?: Value;
};

// A household is a CRM grouping even if none of its members has a visible product.
export function networkProfiles(accounts: Iterable<Account>, products: Product[], incomplete = false) {
  const profiles: Customers = new Map();
  const categories = new Map<string, string>();
  for (const account of accounts) {
    categories.set(account.Id, String(account.FinServ__ClientCategory__c?.value ?? ''));
    if (account.RecordType?.DeveloperName?.value === 'IndustriesHousehold')
      profiles.set(account.Id, { type: 'Household', count: 0 });
  }
  const seen = new Set<string>();
  for (const product of products) {
    const id = String(product.FinServ__PrimaryOwner__c?.value ?? '');
    const status = product.FinServ__Status__c?.value;
    if (!categories.has(id) || (status !== 'Open' && status !== 'Active') || seen.has(product.Id)) continue;
    seen.add(product.Id);
    if (profiles.get(id)?.type === 'Household') continue;
    const profile = profiles.get(id) ?? { type: customerType(categories.get(id)!), count: 0, balance: 0 };
    profile.count++;
    const value = product.FinServ__Balance__c?.value;
    // An incomplete product must never make a subtotal look like a complete balance.
    if (
      incomplete ||
      product.CurrencyIsoCode?.value !== 'USD' ||
      !(typeof value === 'number' || (typeof value === 'string' && value.trim())) ||
      !Number.isFinite(Number(value))
    )
      profile.balance = undefined;
    else if (profile.balance !== undefined) profile.balance += Number(value);
    profiles.set(id, profile);
  }
  return profiles;
}

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 0,
});

// Use a single significant digit for each endpoint, with a minimum $100 interval.
// Bucket only after summing the underlying balances, including negative amounts.
export function balanceBand(balance: number) {
  const cents = Math.round(balance * 100);
  if (!cents) return '$0';
  const amount = Math.abs(cents) / 100;
  const step = 10 ** Math.max(2, Math.floor(Math.log10(amount)));
  const low = Math.floor(amount / step) * step;
  const high = low + step;
  if (cents < 0) return dollars.format(-high) + ' to ' + dollars.format(low ? -low : 0);
  return low ? dollars.format(low) + '–' + dollars.format(high) : 'Under $100';
}

type Bucket = NetworkType | 'Contact' | 'Related';
const order: Bucket[] = [
  'Household',
  'Wealth',
  'Retail',
  'Commercial',
  'Small business',
  'Other customer',
  'Contact',
  'Related',
];
const memberRole = /^(member|household member|client|spouse|dependent|primary member)$/i;

export const balanceGuide =
  'Relationship influence estimates the value of the visible network. It counts each connected primary owner once and excludes the center record. It does not measure control over funds. Ranges use combined open and active USD balances before rounding. Household cards include visible members who may also appear in customer groups. A dash means no balance is available.';

export function networkMetrics(root: string, graph: Diagram, profiles: Customers) {
  const members = new Map<string, Set<string>>();
  // Only use drawn, verified CRM membership edges, in either traversal direction.
  for (const vertex of graph.values()) {
    for (const path of vertex.paths) {
      const edge = path[path.length - 1]?.edge;
      if (
        edge?.kind !== 'CONTACT' ||
        edge.dst === root ||
        profiles.get(edge.src)?.type !== 'Household' ||
        !edge.role?.split(';').some(role => memberRole.test(role.trim()))
      )
        continue;
      if (!members.has(edge.src)) members.set(edge.src, new Set());
      members.get(edge.src)!.add(edge.dst);
    }
  }
  const groups = new Map<Bucket, { count: number; valued: number; total: number }>();
  const bands = new Map<string, string>();
  const countedMembers = new Set<string>();
  let influenceTotal = 0;
  let owners = 0;
  let visible = 0;
  for (const id of graph.keys()) {
    if (id === root) continue;
    visible++;
    const profile = profiles.get(id);
    const type = profile?.type ?? (id.startsWith('003') ? 'Contact' : 'Related');
    const group = groups.get(type) ?? { count: 0, valued: 0, total: 0 };
    group.count++;
    let balance = profile?.balance;
    if (type === 'Household') {
      for (const member of members.get(id) ?? []) {
        const amount = profiles.get(member)?.balance;
        if (amount === undefined) continue;
        balance = (balance ?? 0) + amount;
        // Each household node gets its own members. The card counts shared owners once.
        if (!countedMembers.has(member)) {
          group.total += amount;
          countedMembers.add(member);
        }
      }
    } else if (balance !== undefined) {
      group.total += balance;
      // The diagram has one node per owner. Household totals reuse those same balances.
      influenceTotal += balance;
      owners++;
    }
    if (balance !== undefined) {
      group.valued++;
      bands.set(id, balanceBand(balance));
    }
    groups.set(type, group);
  }
  const buckets = order.flatMap(type => {
    const group = groups.get(type);
    if (!group) return [];
    const { count, valued, total } = group;
    const neutral = type === 'Related' || type === 'Contact';
    const label =
      type === 'Related'
        ? 'Related entity'
        : type === 'Contact'
          ? 'Contact'
          : type === 'Household'
            ? 'Household'
            : type === 'Other customer'
              ? 'Other bank customer'
              : customerLabel(type);
    const note = neutral
      ? 'Status unconfirmed'
      : !valued
        ? 'Balance unavailable'
        : valued < count
          ? 'Subtotal'
          : type === 'Household'
            ? 'Member total'
            : 'Group total';
    return [
      {
        type,
        count,
        label: count === 1 ? label : type === 'Related' ? 'Related entities' : label + 's',
        range: valued ? balanceBand(total) : '—',
        note,
        coverage: valued && valued < count ? valued + ' of ' + count + ' valued' : '',
      },
    ];
  });
  const influence = {
    range: owners ? balanceBand(influenceTotal) : '—',
    coverage: owners
      ? 'Balances from ' +
        owners +
        ' of ' +
        visible +
        ' visible ' +
        (visible === 1 ? 'connection' : 'connections')
      : 'No visible balances available',
  };
  return { buckets, bands, influence };
}
