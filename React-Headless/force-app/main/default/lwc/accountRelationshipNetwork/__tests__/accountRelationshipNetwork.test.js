import { createElement } from "lwc";
import { graphql } from "lightning/graphql";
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
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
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
      FinServ__PrimaryOwner__r: { FinServ__ClientCategory__c: { value: "Retail" } }
    }
  });
  const emit = (status) =>
    graphql.emit({
      uiapi: { query: { holdings: { pageInfo: { hasNextPage: false }, edges: [product(status)] } } }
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
