import { createElement } from "lwc";
import { graphql } from "lightning/graphql";
const mockNavigate = jest.fn();
jest.mock("lightning/navigation", () => {
  const Navigate = Symbol("Navigate");
  const NavigationMixin = (Base) =>
    class extends Base {
      [Navigate](page) {
        mockNavigate(page);
      }
    };
  NavigationMixin.Navigate = Navigate;
  return { NavigationMixin };
});
import Network from "c/accountRelationshipNetwork";
import network from "@salesforce/apex/AccountNetworkController.network";

jest.mock("@salesforce/apex/AccountNetworkController.network", () => ({ default: jest.fn() }), {
  virtual: true
});

const root = "001am00002A8YKlAAN";
const data = {
  root,
  names: { [root]: "Butler-Scott Holdings", b: "Ashley", c: "Freeman Household", d: "Employer" },
  edges: [
    { src: root, dst: "b", kind: "REFERRAL" },
    { src: "c", dst: "b", kind: "CONTACT", role: "Member" },
    { src: "b", dst: "d", kind: "EMPLOYED_BY" }
  ]
};
const page = (...records) => ({ edges: records.map((node) => ({ node })), pageInfo: { hasNextPage: false } });
const named = (Id, value) => ({ Id, Name: { value } });
function emitStructure(id, sources = {}) {
  graphql.emit(
    {
      uiapi: {
        query: {
          focus: page({ ...named(id, data.names[id] || "Company"), IsPersonAccount: { value: false } }),
          children: page(),
          standard: page(),
          standardReverse: page(),
          fscReverse: page(),
          fsc: page(),
          relations: page(),
          contacts: page(),
          ...sources
        }
      }
    },
    (config) => config.variables?.id === id
  );
}
const flush = async () => {
  await Promise.resolve();
  emitStructure(root);
  await new Promise((resolve) => process.nextTick(resolve));
};
function mount() {
  const el = createElement("c-account-relationship-network", { is: Network });
  el.recordId = root;
  document.body.appendChild(el);
  return el;
}
const nodes = (el) => [...el.shadowRoot.querySelectorAll(".node")];
const button = (el, label) =>
  [...el.shadowRoot.querySelectorAll("lightning-button")].find((btn) => btn.label === label);
beforeEach(() => {
  network.mockReset().mockResolvedValue(data);
});
afterEach(() => {
  document.body.replaceChildren();
});

it("keeps the original nodes and their positions while opening and collapsing paths", async () => {
  const el = mount();
  await flush();
  expect(nodes(el)).toHaveLength(2);
  const point = nodes(el)[1].style.cssText;
  nodes(el)[1].click();
  await flush();
  expect(nodes(el)).toHaveLength(4);
  expect(nodes(el)[1].style.cssText).toBe(point);
  expect(el.shadowRoot.querySelector("section").textContent).toContain("referred");
  button(el, "Collapse all").click();
  await flush();
  expect(nodes(el)).toHaveLength(2);
  button(el, "Expand all").click();
  await flush();
  expect(nodes(el)).toHaveLength(4);
  expect(network).toHaveBeenCalledTimes(1);
});
it("shows customer colors only for a verified primary owner", async () => {
  const el = mount();
  await flush();
  const product = (status) => ({
    node: {
      FinServ__PrimaryOwner__c: { value: "b" },
      FinServ__Status__c: { value: status },
      Id: "product"
    }
  });
  const emit = (status) =>
    graphql.emit({
      uiapi: {
        query: {
          accounts: page({ Id: "b", FinServ__ClientCategory__c: { value: "Retail" } }),
          holdings: { pageInfo: { hasNextPage: false }, edges: [product(status)] }
        }
      }
    });
  emit("Closed");
  await flush();
  expect(nodes(el)[1].dataset.kind).toBeUndefined();
  emit("Active");
  await flush();
  expect(nodes(el)[1].dataset.kind).toBe("Retail");
  graphql.emitErrors([{ message: "Denied" }]);
  await flush();
  expect(nodes(el)[1].dataset.kind).toBeUndefined();
  expect(el.shadowRoot.textContent).toContain("unavailable");
});
it("does not restore a collapsed branch when a late request resolves", async () => {
  const el = mount();
  await flush();
  button(el, "Expand all").click();
  await flush();
  let finish;
  network.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  el.shadowRoot.querySelector('[data-id="c"]').click();
  expect(network).toHaveBeenLastCalledWith({ recordId: "c", directOnly: true });
  button(el, "Collapse all").click();
  finish({ names: { z: "New" }, edges: [{ src: "c", dst: "z", kind: "REFERRAL" }] });
  await flush();
  expect(nodes(el)).toHaveLength(2);
});
it("clears old connections on record navigation and ignores older results", async () => {
  let finish;
  network.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const el = mount();
  network.mockResolvedValueOnce({ root: "b", names: { b: "Other" }, edges: [] });
  el.recordId = "b";
  await Promise.resolve();
  emitStructure("b");
  await flush();
  finish(data);
  await flush();
  expect(nodes(el)).toHaveLength(0);
  expect(el.shadowRoot.textContent).toContain("No visible connections");
});
it("recovers from a failed read", async () => {
  network.mockRejectedValueOnce(new Error("Failed"));
  const el = mount();
  await flush();
  expect(el.shadowRoot.querySelector('[role="alert"]')).toBeTruthy();
  button(el, "Retry").click();
  await flush();
  expect(nodes(el)).toHaveLength(2);
});

it("allows deeper expansion but does not imply a relationship between clients of a common provider", async () => {
  const el = mount();
  await flush();
  button(el, "Expand all").click();
  await flush();
  network.mockResolvedValueOnce({
    names: { e: "Coworker", f: "Executive" },
    edges: [
      { src: "e", dst: "d", kind: "EMPLOYED_BY" },
      { src: "f", dst: "d", kind: "EXECUTIVE_AT" }
    ]
  });
  el.shadowRoot.querySelector('[data-id="d"]').click();
  await Promise.resolve();
  emitStructure("d");
  await flush();
  expect(nodes(el).map((node) => node.dataset.id)).toEqual([root, "b", "d", "c", "f"]);
  expect(el.shadowRoot.querySelectorAll("line")).toHaveLength(4);
});

it("filters paths and resets only the expanded branches", async () => {
  const el = mount();
  await flush();
  const filter = el.shadowRoot.querySelector("lightning-combobox");
  filter.dispatchEvent(new CustomEvent("change", { detail: { value: "Employment" } }));
  await flush();
  button(el, "Expand all").click();
  await flush();
  expect(nodes(el).map((node) => node.dataset.id)).toEqual([root, "b", "d"]);
});

it("centers the focal account on the Lightning region when the viewport changes", async () => {
  const el = mount();
  await flush();
  const canvas = el.shadowRoot.querySelector(".canvas");
  Object.defineProperty(canvas, "clientWidth", { value: 480 });
  window.dispatchEvent(new CustomEvent("resize"));
  await flush();
  expect(el.shadowRoot.querySelector(".world").style.transform).toContain("translate(240px");
  expect(el.shadowRoot.querySelector(".network-origin").dataset.id).toBe(root);
});

it("shows one company for reciprocal CRM links, opens Contacts and expands CRM-only Accounts", async () => {
  const company = named("001000000000011AAA", "Example Supply");
  const contact = { ...named("003000000000012AAA", "Taylor Example"), Title: { value: "President and CEO" } };
  const parent = named(root, data.names[root]);
  const el = mount();
  await Promise.resolve();
  emitStructure(root, {
    children: page(company),
    fsc: page({
      FinServ__Account__r: company,
      FinServ__RelatedAccount__r: parent,
      FinServ__Role__r: named("role", "Holding Company")
    }),
    relations: page({ IsActive: { value: true }, Contact: contact, Roles: { value: "Employee" } })
  });
  await flush();
  expect(nodes(el)).toHaveLength(4);
  const person = el.shadowRoot.querySelector('[data-id="' + contact.Id + '"]');
  expect(person.textContent).toContain("President and CEO");
  expect(person.querySelector(".badge")).toBeNull();
  person.click();
  await flush();
  expect(network).toHaveBeenCalledTimes(1);
  expect(el.shadowRoot.querySelector("section").textContent).toContain("as Employee");

  button(el, "Open record").click();
  expect(mockNavigate).toHaveBeenCalledWith(
    expect.objectContaining({
      attributes: { recordId: contact.Id, objectApiName: "Contact", actionName: "view" }
    })
  );

  network.mockResolvedValueOnce({ root: company.Id, names: { [company.Id]: company.Name.value }, edges: [] });
  el.shadowRoot.querySelector('[data-id="' + company.Id + '"]').click();
  await Promise.resolve();
  emitStructure(company.Id, { children: page(named("001000000000013AAA", "New subsidiary")) });
  await flush();
  expect(nodes(el)).toHaveLength(5);
  expect(el.shadowRoot.querySelector("section").textContent).toContain("Salesforce account structure");
});

it("preserves verified paths and warns when structure access fails", async () => {
  const el = mount();
  await Promise.resolve();
  graphql.emitErrors([{ message: "Unavailable" }], (config) => config.variables?.id === root);
  await flush();
  expect(nodes(el)).toHaveLength(2);
  expect(el.shadowRoot.textContent).toContain("relationships may be missing");
});

it("loads distinct CRM branches on expand all and drops late responses on collapse", async () => {
  const el = mount();
  const first = named("001000000000011AAA", "First");
  const second = named("001000000000013AAA", "Second");
  await Promise.resolve();
  emitStructure(root, { children: page(first, second) });
  await flush();
  for (const peer of [first, second]) network.mockResolvedValueOnce({ root: peer.Id, names: {}, edges: [] });
  button(el, "Expand all").click();
  await Promise.resolve();
  emitStructure(first.Id, { children: page(named("001000000000014AAA", "One")) });
  await flush();
  expect(nodes(el).some((n) => n.textContent.includes("One"))).toBe(true);
  button(el, "Collapse all").click();
  emitStructure(second.Id, { children: page(named("001000000000015AAA", "Two")) });
  await flush();
  expect(nodes(el)).toHaveLength(4);
  expect(nodes(el).some((n) => n.textContent.includes("Two"))).toBe(false);
});

it("uses Salesforce household types and calculates visible members on expansion and collapse", async () => {
  const el = mount();
  await flush();
  const accounts = page(
    { Id: root },
    { Id: "b", FinServ__ClientCategory__c: { value: "Retail" } },
    { Id: "c", RecordType: { DeveloperName: { value: "IndustriesHousehold" } } },
    { Id: "d", FinServ__ClientCategory__c: { value: "Retail" } }
  );
  const holding = (Id, value) => ({
    Id,
    FinServ__PrimaryOwner__c: { value: "b" },
    FinServ__Status__c: { value: "Active" },
    CurrencyIsoCode: { value: "USD" },
    FinServ__Balance__c: { value }
  });
  const holdings = page(holding("one", 1250), holding("two", 750), {
    ...holding("three", 1750),
    FinServ__PrimaryOwner__c: { value: "d" }
  });
  const emit = () =>
    graphql.emit({ uiapi: { query: { accounts, holdings } } }, (config) => !!config.variables?.ids);
  emit();
  await flush();
  const bucket = () => el.shadowRoot.querySelector('.legend [data-kind="Household"]');
  expect(bucket()).toBeNull();
  const influence = () => el.shadowRoot.querySelector(".influence strong").textContent;
  expect(influence()).toBe("$2K–$3K");
  const retail = () => el.shadowRoot.querySelector('.legend [data-kind="Retail"] b').textContent;
  expect(retail()).toBe("$2K–$3K");
  expect(el.shadowRoot.querySelector(".balance-band").textContent).toBe("$2K–$3K");
  button(el, "Expand all").click();
  await flush();
  expect(el.shadowRoot.querySelector('.node[data-kind="Household"]').title).toContain("Salesforce household");
  expect(bucket().querySelector("strong").textContent).toBe("1");
  expect(bucket().querySelector("b").textContent).toBe("$2K–$3K");
  expect(retail()).toBe("$3K–$4K");
  expect(influence()).toBe("$3K–$4K");
  expect(el.shadowRoot.querySelector(".influence small").textContent).toBe(
    "Balances from 2 of 3 visible connections"
  );
  expect(el.shadowRoot.querySelector('.node[data-kind="Household"] .balance-band').textContent).toBe(
    "$2K–$3K"
  );
  expect(el.shadowRoot.querySelector('.node[data-id="d"]').title).toContain("$1K–$2K");
  button(el, "Collapse all").click();
  await flush();
  expect(retail()).toBe("$2K–$3K");
  expect(influence()).toBe("$2K–$3K");
  button(el, "Expand all").click();
  await flush();
  holdings.pageInfo.hasNextPage = true;
  emit();
  await flush();
  expect(bucket().querySelector("b").textContent).toBe("—");
  expect(influence()).toBe("—");
  expect(el.shadowRoot.querySelector(".balance-band")).toBeNull();
  expect(el.shadowRoot.textContent).toContain("unavailable");
  button(el, "Collapse all").click();
  await flush();
  expect(bucket()).toBeNull();
});

it("renders Apex paths when Lightning never delivers a structure response", async () => {
  jest.useFakeTimers({ doNotFake: ["nextTick"] });
  try {
    const el = mount();
    await Promise.resolve();
    jest.advanceTimersByTime(15000);
    await new Promise((resolve) => process.nextTick(resolve));
    expect(nodes(el)).toHaveLength(2);
    expect(el.shadowRoot.textContent).toContain("relationships may be missing");
  } finally {
    jest.useRealTimers();
  }
});

it("keeps incoming standard and FSC relationships without outgoing records", async () => {
  network.mockResolvedValueOnce({ root, names: data.names, edges: [] });
  const el = mount();
  const focus = named(root, data.names[root]);
  await Promise.resolve();
  emitStructure(root, {
    standardReverse: page({ Account: named("001000000000011AAA", "First"), RelatedAccount: focus }),
    fscReverse: page({
      FinServ__Account__r: named("001000000000012AAA", "Second"),
      FinServ__RelatedAccount__r: focus
    })
  });
  await flush();
  expect(nodes(el)).toHaveLength(3);
  expect(el.shadowRoot.textContent).not.toContain("relationships may be missing");
});
