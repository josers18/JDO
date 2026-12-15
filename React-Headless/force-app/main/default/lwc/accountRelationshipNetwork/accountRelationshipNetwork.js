import { LightningElement, api, wire } from "lwc";
import { NavigationMixin } from "lightning/navigation";
import { gql, graphql } from "lightning/graphql";
import network from "@salesforce/apex/AccountNetworkController.network";
import {
  branchesFor,
  canTraverse,
  customerLabel,
  customerType,
  demoRole,
  diagram,
  edgeKey,
  edgeLabel,
  filters,
  networkFilters,
  fitGraph,
  reviewQuestion
} from "./networkEngine";

const icons = {
  EMPLOYED_BY: "company",
  FORMER_EMPLOYEE: "company",
  CUSTOMER_OF: "cart",
  SUPPLIES: "package",
  LOGISTICS_FOR: "truck",
  SERVICE_FOR: "settings",
  PARENT_OF: "groups",
  TRUSTEE_OF: "shield",
  BENEFICIARY_OF: "money",
  CPA_FOR: "money",
  ATTORNEY_FOR: "case",
  ESTATE_PLANNER_FOR: "contract",
  BUSINESS_PARTNER: "people",
  EXECUTIVE_AT: "user",
  BUSINESS_OWNER: "company",
  REFERRAL: "adduser",
  CONTACT: "contact"
};
const products = gql`
  query NetworkProducts($ids: [ID!]!) {
    uiapi {
      query {
        holdings: FinServ__FinancialAccount__c(
          first: 1000
          where: { FinServ__PrimaryOwner__c: { in: $ids }, FinServ__Status__c: { in: ["Open", "Active"] } }
        ) {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              FinServ__PrimaryOwner__c @optional {
                value
              }
              FinServ__Status__c @optional {
                value
              }
              FinServ__PrimaryOwner__r @optional {
                Id
                FinServ__ClientCategory__c @optional {
                  value
                }
              }
            }
          }
        }
      }
    }
  }
`;

export default class AccountRelationshipNetwork extends NavigationMixin(LightningElement) {
  @api heading = "Relationship network";
  @api height = 560;
  _id;
  @api get recordId() {
    return this._id;
  }
  set recordId(value) {
    if (this._id === value) return;
    this._id = value;
    if (this.isConnected) this.load();
  }

  root;
  loading = false;
  error;
  message;
  generation = 0;
  initialEdges = [];
  names = {};
  filter = "All paths";
  direct = new Map();
  open = new Map();
  graph = new Map();
  customers = new Map();
  productVariables;
  productWarning;
  pending = new Set();
  selected;
  routeIndex = 0;
  view;
  width = 720;
  observer;
  frame;
  drag;
  suppressClick = false;

  connectedCallback() {
    window.addEventListener("resize", this.measureFrame);
    this.load();
  }
  disconnectedCallback() {
    window.removeEventListener("resize", this.measureFrame);
    this.generation++;
    this.pending.clear();
    this.observer?.disconnect();
    this.frame = undefined;
  }
  // A Lightning region can be narrower than the viewport, and the platform
  // may not expose ResizeObserver. Measure on mount and on region changes.
  measureFrame = () => {
    const width = this.frame?.clientWidth;
    if (width > 0 && width !== this.width) {
      this.width = width;
      this.view = undefined;
    }
  };

  renderedCallback() {
    const frame = this.template.querySelector(".canvas");
    if (frame !== this.frame) {
      this.observer?.disconnect();
      this.frame = frame;
      if (frame && typeof ResizeObserver !== "undefined") {
        this.observer = new ResizeObserver(this.measureFrame);
        this.observer.observe(frame);
      }
    }
    this.measureFrame();
  }

  async load() {
    const generation = ++this.generation;
    this.pending.clear();
    this.drag = undefined;
    this.error = undefined;
    this.root = undefined;
    this.names = {};
    this.customers = new Map();
    this.productVariables = undefined;
    this.productWarning = undefined;
    this.loading = Boolean(this.recordId);
    if (!this.recordId) return;
    try {
      const result = await network({ recordId: this.recordId, directOnly: false });
      if (generation !== this.generation) return;
      this.root = result.root;
      this.names = result.names;
      this.initialEdges = result.edges;
      this.filterOptions = networkFilters
        .filter(
          (key) => key === "All paths" || branchesFor(this.root, this.initialEdges, filters.get(key)).length
        )
        .map((key) => ({ value: key, label: key }));
      this.filter = "All paths";
      this.rebuild();
      this.productVariables = { ids: Object.keys(this.names) };
    } catch (e) {
      if (generation === this.generation) this.error = e.body?.message || "Unable to load this network.";
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }

  @wire(graphql, { query: products, variables: "$productVariables" })
  receiveProducts({ data, errors }) {
    if (!this.productVariables || (!data && !errors)) return;
    const holdings = data?.uiapi?.query?.holdings;
    const verified = new Map();
    let partial = !!errors?.length || !holdings || holdings.pageInfo.hasNextPage;
    for (const { node } of holdings?.edges ?? []) {
      const id = node.FinServ__PrimaryOwner__c?.value;
      if (!id || !this.names[id] || !["Open", "Active"].includes(node.FinServ__Status__c?.value)) {
        partial = true;
        continue;
      }
      verified.set(id, customerType(node.FinServ__PrimaryOwner__r?.FinServ__ClientCategory__c?.value));
    }
    this.customers = verified;
    this.productWarning = partial ? "Some customer information is unavailable." : undefined;
  }

  filterOptions = [];
  changeFilter(event) {
    this.filter = event.detail.value;
    this.rebuild();
  }
  rebuild() {
    const branches = branchesFor(this.root, this.initialEdges, filters.get(this.filter));
    this.direct = new Map();
    for (const branch of branches) {
      const combined = [...(this.direct.get(branch.id) || []), ...branch.further];
      this.direct.set(branch.id, [...new Map(combined.map((step) => [edgeKey(step), step])).values()]);
    }
    this.start = branches;
    this.collapseAll();
  }
  collapseAll() {
    this.pending = new Set();
    this.drag = undefined;
    this.selected = undefined;
    this.message = undefined;
    this.open = new Map([[this.root, this.start]]);
    this.arrange();
  }
  expandAll() {
    for (const [id, children] of this.direct) if (children.length) this.open.set(id, children);
    this.redraw();
  }
  get cannotExpand() {
    return ![...this.direct].some(([id, steps]) => steps.length && !this.open.has(id));
  }
  get cannotCollapse() {
    return this.open.size <= 1 && !this.pending.size;
  }
  arrange() {
    this.redraw(new Map());
  }
  redraw(previous = this.graph) {
    this.graph = diagram(this.root, this.open, previous);
    this.open = new Map(this.open);
    this.fit();
  }
  get populated() {
    return !!this.root && this.graph.size > 1;
  }
  get summary() {
    return (
      this.names[this.root] + " · " + this.direct.size + " direct · " + (this.graph.size - 1) + " visible"
    );
  }
  get legend() {
    return [
      ...new Set(
        [...this.graph.keys()]
          .filter((id) => id !== this.root)
          .map((id) => this.customers.get(id))
          .filter(Boolean)
      )
    ]
      .sort()
      .map((type) => ({ type, label: customerLabel(type) }));
  }
  get paths() {
    return this.graph.get(this.selected)?.paths ?? [];
  }
  get selectedPath() {
    return this.paths[this.routeIndex] || this.paths[0] || [];
  }
  get multiplePaths() {
    return this.paths.length > 1;
  }
  get routeOptions() {
    return this.paths.map((path, i) => ({
      label:
        "Via " +
        this.names[path[path.length - 2]?.id || this.root] +
        " · " +
        edgeLabel(path[path.length - 1]),
      value: String(i)
    }));
  }
  get currentRoute() {
    return String(this.routeIndex);
  }
  changeRoute(event) {
    this.routeIndex = Number(event.detail.value);
  }
  get detailTitle() {
    const type = this.customers.get(this.selected);
    return (
      this.names[this.selected] +
      " · " +
      (type ? customerLabel(type) : "Related entity · customer status unconfirmed")
    );
  }
  get proof() {
    return this.selectedPath.map((step) => {
      const e = step.edge;
      const verb =
        demoRole(e.kind)?.[2] ||
        (e.kind === "REFERRAL" ? "referred" : e.kind === "BUSINESS_OWNER" ? "owns" : "lists");
      const text = [this.names[e.src], verb, this.names[e.dst], e.role && "as " + e.role]
        .filter(Boolean)
        .join(" ");
      const source = [
        e.kind === "CONTACT" ? "Salesforce contact" : "Simulated relationship · Snowflake",
        e.confidence != null && Number(e.confidence).toFixed(2) + "% confidence",
        e.period
      ]
        .filter(Boolean)
        .join(" · ");
      return { key: edgeKey(step), text, source };
    });
  }
  get prompt() {
    return reviewQuestion(this.selectedPath);
  }
  openRecord() {
    this[NavigationMixin.Navigate]({
      type: "standard__recordPage",
      attributes: { recordId: this.selected, objectApiName: "Account", actionName: "view" }
    });
  }
  closeDetails() {
    this.selected = undefined;
  }
  async selectNode(event) {
    if (this.suppressClick && event.detail) return;
    const id = event.currentTarget.dataset.id;
    this.selected = id === this.root ? undefined : id;
    this.routeIndex = 0;
    this.message = undefined;
    if (this.open.has(id) || this.pending.has(id)) return;
    let children = this.direct.get(id);
    if (!children) {
      const path = this.selectedPath;
      const pending = this.pending;
      pending.add(id);
      this.message = "Loading connections…";
      try {
        const more = await network({ recordId: id, directOnly: true });
        if (!pending.has(id) || this.pending !== pending) return;
        children = branchesFor(id, more.edges).filter(
          (step) => step.id !== this.root && !path.some((p) => p.id === step.id) && canTraverse(id, step)
        );
        this.names = { ...this.names, ...more.names };
        this.productVariables = { ids: Object.keys(this.names) };
        if (this.selected === id) this.message = undefined;
      } catch {
        if (pending.has(id) && this.pending === pending && this.selected === id)
          this.message = "Unable to load connections. Select this node to retry.";
        return;
      } finally {
        pending.delete(id);
      }
    }
    if (!children.length && this.selected === id) this.message = "No further visible connections.";
    if (children.length) {
      this.open.set(id, children);
      this.redraw();
    }
  }

  get nodes() {
    const path = new Set(this.selectedPath.map((step) => step.id));
    return [...this.graph].map(([id, { point, paths }]) => {
      const step = paths[0][paths[0].length - 1];
      const role = step ? edgeLabel(step) : "";
      const name = this.names[id];
      const customer = this.customers.get(id);
      const count = this.direct.get(id)?.length;
      const badge = !this.open.has(id) && step && (count ? "+" + count : count === undefined ? "+" : "");
      return {
        id,
        name,
        role,
        customer,
        badge,
        pressed: id === this.selected,
        title: [name, role, customer ? customerLabel(customer) : "Customer status unconfirmed"]
          .filter(Boolean)
          .join(" · "),
        icon: "utility:" + (step ? icons[step.edge.kind] || "link" : "hierarchy"),
        variant: step ? "default" : "inverse",
        css: "node" + (step ? "" : " network-origin") + (path.has(id) ? " active" : ""),
        style: "left:" + point.x + "px;top:" + point.y + "px"
      };
    });
  }
  get lines() {
    const highlighted = new Set(this.selectedPath.map(edgeKey));
    return [...this.graph.values()].flatMap(({ point, paths }) =>
      paths
        .filter((p) => p.length)
        .map((path) => {
          const key = edgeKey(path[path.length - 1]);
          const from = this.graph.get(path[path.length - 2]?.id || this.root).point;
          return {
            key,
            x: from.x,
            y: from.y,
            x2: point.x,
            y2: point.y,
            css: highlighted.has(key) ? "active" : ""
          };
        })
    );
  }
  get canvasStyle() {
    return "height:" + this.height + "px";
  }
  get camera() {
    return this.view || fitGraph(this.graph, this.width, Number(this.height));
  }
  get transform() {
    const { x, y, zoom } = this.camera;
    return "transform:translate(" + x + "px," + y + "px) scale(" + zoom + ")";
  }
  fit() {
    this.view = undefined;
  }
  zoomIn() {
    this.zoom(1.25);
  }
  zoomOut() {
    this.zoom(0.8);
  }
  zoom(factor) {
    const { x, y, zoom } = this.camera;
    const scale = Math.min(3, Math.max(0.04, zoom * factor));
    const cx = this.width / 2,
      cy = this.height / 2;
    this.view = { x: cx + ((x - cx) * scale) / zoom, y: cy + ((y - cy) * scale) / zoom, zoom: scale };
  }
  startDrag(event) {
    if (event.button !== 0) return;
    this.suppressClick = false;
    const node = event.target.closest("button");
    const target = node || event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const id = node?.dataset.id;
    this.drag = {
      pointer: event.pointerId,
      id,
      x: event.clientX,
      y: event.clientY,
      view: this.camera,
      point: this.graph.get(id)?.point
    };
  }
  moveDrag(event) {
    const d = this.drag;
    if (!d || event.pointerId !== d.pointer) return;
    const dx = event.clientX - d.x,
      dy = event.clientY - d.y;
    if (!this.suppressClick && Math.hypot(dx, dy) < 4) return;
    this.suppressClick = true;
    if (d.id) {
      const point = { x: d.point.x + dx / d.view.zoom, y: d.point.y + dy / d.view.zoom };
      this.graph = new Map(this.graph).set(d.id, { ...this.graph.get(d.id), point });
      this.view = d.view;
    } else this.view = { ...d.view, x: d.view.x + dx, y: d.view.y + dy };
  }
  endDrag() {
    this.drag = undefined;
  }
}
