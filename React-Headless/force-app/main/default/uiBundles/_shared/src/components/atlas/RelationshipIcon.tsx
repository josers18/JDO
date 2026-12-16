import {
  BriefcaseBusiness,
  Building2,
  Calculator,
  ContactRound,
  FileSignature,
  Gift,
  Handshake,
  Heart,
  History,
  Landmark,
  Network,
  Package,
  Scale,
  Waypoints,
  ShieldCheck,
  Store,
  Truck,
  UserRound,
  UserRoundCheck,
  UserRoundPlus,
  UsersRound,
  Wrench,
  type LucideIcon
} from 'lucide-react';
import type { DemoKind } from '../../data/networkRoles';

type Kind = DemoKind | 'REFERRAL' | 'BUSINESS_OWNER' | 'CONTACT' | 'SUBSIDIARY' | 'RELATED_ACCOUNT' | 'FOCUS';

const icons: Record<Kind, LucideIcon> = {
  FOCUS: Network,
  SUBSIDIARY: Network,
  RELATED_ACCOUNT: Waypoints,
  CONTACT: ContactRound,
  REFERRAL: UserRoundPlus,
  BUSINESS_OWNER: Building2,
  EMPLOYED_BY: BriefcaseBusiness,
  FORMER_EMPLOYEE: History,
  CUSTOMER_OF: Store,
  SUPPLIES: Package,
  LOGISTICS_FOR: Truck,
  SERVICE_FOR: Wrench,
  PARENT_OF: UsersRound,
  TRUSTEE_OF: ShieldCheck,
  BENEFICIARY_OF: Gift,
  CPA_FOR: Calculator,
  ATTORNEY_FOR: Scale,
  ESTATE_PLANNER_FOR: FileSignature,
  BUSINESS_PARTNER: Handshake,
  EXECUTIVE_AT: UserRoundCheck
};

function contactIcon(role: string) {
  if (/spouse|domestic partner/i.test(role)) return Heart;
  if (/dependent|child/i.test(role)) return UserRound;
  if (/family|parent|sibling/i.test(role)) return UsersRound;
  if (/trustee/i.test(role)) return ShieldCheck;
  if (/trustor/i.test(role)) return Landmark;
  if (/beneficiary/i.test(role)) return Gift;
  return icons.CONTACT;
}

export function RelationshipIcon({ kind, role }: { kind: Kind; role?: string }) {
  const Icon = kind === 'CONTACT' && role ? contactIcon(role) : icons[kind];
  return (
    <Icon
      aria-hidden="true"
      data-relationship-icon={kind}
      size={kind === 'FOCUS' ? 18 : 15}
      strokeWidth={1.8}
      style={{ flexShrink: 0 }}
    />
  );
}
