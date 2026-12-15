// Outbound label, inbound label and verb in the direction stored by the source.
export const demoRoles = {
  EMPLOYED_BY: ['Employer', 'Employee', 'works at'],
  FORMER_EMPLOYEE: ['Former employer', 'Former employee', 'previously worked at'],
  CUSTOMER_OF: ['Merchant', 'Customer', 'shops at'],
  SUPPLIES: ['Business customer', 'Supplier', 'supplies goods to'],
  LOGISTICS_FOR: ['Shipping client', 'Logistics provider', 'handles logistics for'],
  SERVICE_FOR: ['Service client', 'Service provider', 'provides business services to'],
  PARENT_OF: ['Child', 'Parent', 'is a parent of'],
  TRUSTEE_OF: ['Trustee of', 'Trustee', 'is a trustee of'],
  BENEFICIARY_OF: ['Beneficiary of', 'Beneficiary', 'is a beneficiary of'],
  CPA_FOR: ['Tax client', 'CPA firm', 'provides tax advice to'],
  ATTORNEY_FOR: ['Legal client', 'Legal counsel', 'provides legal advice to'],
  ESTATE_PLANNER_FOR: ['Planning client', 'Estate planner', 'provides estate planning for'],
  BUSINESS_PARTNER: ['Business partner', 'Business partner', 'is a business partner of'],
  EXECUTIVE_AT: ['Executive at', 'Executive', 'is an executive at']
} as const;

export type DemoKind = keyof typeof demoRoles;
export function networkPrompt(kind: DemoKind, outgoing: boolean) {
  switch (kind) {
    case 'EMPLOYED_BY':
      return outgoing
        ? 'Confirm payroll timing and ask whether direct deposit fits the customer’s pay cycle.'
        : 'Ask about payroll timing, funding needs and employee banking services.';
    case 'FORMER_EMPLOYEE':
      return 'Confirm the employment change before discussing income or retirement accounts.';
    case 'CUSTOMER_OF':
      return outgoing
        ? 'Ask about spending preferences. This link does not establish any actual purchases.'
        : 'Review settlement timing and payment acceptance with the merchant.';
    case 'SUPPLIES':
    case 'LOGISTICS_FOR':
    case 'SERVICE_FOR':
      return outgoing
        ? 'Confirm invoicing terms and ask where collection delays affect cash flow.'
        : 'Verify payment terms and discuss payment scheduling with the treasury team.';
    case 'BUSINESS_PARTNER':
    case 'EXECUTIVE_AT':
      return 'Verify decision-making roles before discussing business succession.';
    case 'PARENT_OF':
      return 'Ask which generations should join the planning conversation and confirm consent separately.';
    case 'TRUSTEE_OF':
    case 'BENEFICIARY_OF':
      return 'Check the trust documents for current roles and authority before involving anyone.';
    default:
      return 'Confirm the advisor’s engagement and obtain permission before sharing household information.';
  }
}
