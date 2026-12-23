// Keep each direction separate to avoid list-valued OR filters on optional Lightning queries.
// sync-network.mjs also emits this document as a static Lightning gql template.
export const structureQuery = /* GraphQL */ `
  query NetworkStructure($id: ID!) {
    uiapi {
      query {
        focus: Account(first: 1, where: { Id: { eq: $id } }) {
          edges {
            node {
              Id
              Name @optional {
                value
              }
              IsPersonAccount @optional {
                value
              }
              Parent @optional {
                Id
                Name @optional {
                  value
                }
              }
            }
          }
        }
        children: Account(first: 1000, where: { ParentId: { eq: $id } }) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              Name @optional {
                value
              }
            }
          }
        }
        standard: AccountAccountRelation(
          first: 1000
          where: {
            IsActive: { eq: true }
            AccountId: { eq: $id }
          }
        ) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              Account @optional {
                Id
                Name @optional {
                  value
                }
              }
              RelatedAccount @optional {
                Id
                Name @optional {
                  value
                }
              }
              PartyRoleRelation @optional {
                Id
                Name @optional {
                  value
                }
              }
            }
          }
        }
        standardReverse: AccountAccountRelation(
          first: 1000
          where: {
            IsActive: { eq: true }
            RelatedAccountId: { eq: $id }
          }
        ) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              Account @optional {
                Id
                Name @optional {
                  value
                }
              }
              RelatedAccount @optional {
                Id
                Name @optional {
                  value
                }
              }
              PartyRoleRelation @optional {
                Id
                Name @optional {
                  value
                }
              }
            }
          }
        }
        fsc: FinServ__AccountAccountRelation__c(
          first: 1000
          where: {
            FinServ__Active__c: { eq: true }
            FinServ__Account__c: { eq: $id }
          }
        ) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              FinServ__Account__r @optional {
                Id
                Name @optional {
                  value
                }
              }
              FinServ__RelatedAccount__r @optional {
                Id
                Name @optional {
                  value
                }
              }
              FinServ__Role__r @optional {
                Id
                Name @optional {
                  value
                }
              }
            }
          }
        }
        fscReverse: FinServ__AccountAccountRelation__c(
          first: 1000
          where: {
            FinServ__Active__c: { eq: true }
            FinServ__RelatedAccount__c: { eq: $id }
          }
        ) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              FinServ__Account__r @optional {
                Id
                Name @optional {
                  value
                }
              }
              FinServ__RelatedAccount__r @optional {
                Id
                Name @optional {
                  value
                }
              }
              FinServ__Role__r @optional {
                Id
                Name @optional {
                  value
                }
              }
            }
          }
        }
        relations: AccountContactRelation(first: 1000, where: { AccountId: { eq: $id } }) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              IsActive @optional {
                value
              }
              Roles @optional {
                value
              }
              StartDate @optional {
                value
              }
              Contact @optional {
                Id
                Name @optional {
                  value
                }
                Title @optional {
                  value
                }
                Account @optional {
                  Id
                  Name @optional {
                    value
                  }
                  PersonContactId @optional {
                    value
                  }
                }
              }
            }
          }
        }
        contacts: Contact(first: 1000, where: { AccountId: { eq: $id } }) @optional {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              Name @optional {
                value
              }
              Title @optional {
                value
              }
            }
          }
        }
      }
    }
  }
`;
