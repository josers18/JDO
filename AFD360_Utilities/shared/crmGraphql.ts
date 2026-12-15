export const crmAccountId = (value: unknown): value is string =>
  typeof value === "string" && /^001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(value);

export type CrmPreset = "account" | "stages";
type Connection<T> = { edges: { node: T }[]; pageInfo: { hasNextPage: boolean; endCursor?: string } };
type NamedRecord = { Id: string; Name: { value: string } };
export interface AccountContext extends NamedRecord {
  Contacts: Connection<NamedRecord> | null;
  Opportunities: Connection<NamedRecord & { StageName: { value: string } }> | null;
}
export interface CrmGraphResult {
  errors?: { message: string }[];
  data?: { uiapi?: {
    query?: { Account?: { edges: { node: AccountContext }[] } };
    aggregate?: { Opportunity?: Connection<{ aggregate: { StageName: { value: string }; Id: { count: { value: number } } } }> };
  } };
}

export const crmQueries = {
  account: `query ExploreAccount($id: ID!) {
  uiapi {
    query {
      Account(first: 1, where: { Id: { eq: $id } }) {
        edges { node {
          Id Name { value }
          Contacts(first: 10) {
            edges { node { Id Name { value } } }
            pageInfo { hasNextPage }
          }
          Opportunities(first: 10) {
            edges { node { Id Name { value } StageName { value } } }
            pageInfo { hasNextPage }
          }
        } }
      }
    }
  }
}`,
  stages: `query OpportunitiesByStage($after: String) {
  uiapi {
    aggregate {
      Opportunity(first: 100, after: $after, groupBy: { StageName: { group: true } }) {
        edges { node { aggregate {
          StageName { value }
          Id { count { value } }
        } } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`,
};
