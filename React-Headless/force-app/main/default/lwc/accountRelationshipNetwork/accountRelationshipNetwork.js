import { LightningElement, api, wire } from "lwc";
import { NavigationMixin } from "lightning/navigation";
import { gql, graphql } from "lightning/graphql";
import network from "@salesforce/apex/AccountNetworkController.network";
import {
  branchesFor,
  canTraverse,
  customerLabel,
  networkProfiles,
  networkMetrics,
  balanceGuide,
  crmSource,
  edgeVerb,
  edgeDetail,
  expansionQueue,
  structureQuery,
  structureFor,
  mergeStructure,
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
  SUBSIDIARY: "hierarchy",
  RELATED_ACCOUNT: "company",
  CONTACT: "contact"
};
const productsQuery = gql`
  query NetworkProducts($ids: [ID!]!) {
    uiapi {
      query {
        accounts: Account(first: 1000, where: { Id: { in: $ids } }) {
          pageInfo {
            hasNextPage
          }
          edges {
            node {
              Id
              RecordType @optional {
                Id
                DeveloperName @optional {
                  value
                }
              }
              FinServ__ClientCategory__c @optional {
                value
              }
            }
          }
        }
        holdings: FinServ__FinancialAccount__c(
          first: 1000
          where: { FinServ__PrimaryOwner__c: { in: $ids }, FinServ__Status__c: { in: ["Open", "Active"] } }
        ) @optional {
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
              FinServ__Balance__c @optional {
                value
              }
              CurrencyIsoCode @optional {
                value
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
  structureVariables;
  structureWarning;
  structureRequests = [];
  schedule = expansionQueue();
  discover = new Set();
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
    this.clearStructure();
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

  // Each wire subscription has a single set of variables. Serialize CRM
  // requests while allowing the Data 360 reads to proceed independently.
  readStructure(id) {
    return new Promise((resolve) => {
      this.structureRequests.push({ id, resolve });
      if (this.structureRequests.length === 1) this.startStructure();
    });
  }
  startStructure() {
    const request = this.structureRequests[0];
    this.structureVariables = request ? { id: request.id } : undefined;
    if (!request) return;
    // Some Lightning failures show a page dialog without notifying the wire.
    // eslint-disable-next-line @lwc/lwc/no-async-operation -- bound the wire wait and cancel on completion or disconnect
    request.timer = setTimeout(() => {
      if (this.structureRequests[0] === request) this.finishStructure(structureFor(request.id));
    }, 15000);
  }
  finishStructure(structure) {
    const request = this.structureRequests.shift();
    clearTimeout(request.timer);
    request.resolve(structure);
    this.startStructure();
  }
  clearStructure() {
    this.structureVariables = undefined;
    for (const request of this.structureRequests.splice(0)) {
      clearTimeout(request.timer);
      request.resolve(structureFor(request.id));
    }
  }
  @wire(graphql, { query: structureQuery, variables: "$structureVariables" })
  receiveStructure({ data, errors }) {
    const request = this.structureRequests[0];
    if (!request || (!data && !errors?.length)) return;
    const focus = data?.uiapi?.query?.focus?.edges[0]?.node?.Id;
    if (focus && focus !== request.id && !(request.id.length === 15 && focus.startsWith(request.id))) return;
    const structure = structureFor(focus || request.id, data);
    structure.partial ||= !!errors?.length;
    this.finishStructure(structure);
  }
  async readNetwork(recordId, directOnly) {
    const [result, structure] = await Promise.all([
      network({ recordId, directOnly }),
      this.readStructure(recordId)
    ]);
    return {
      root: result.root,
      names: { ...Object.fromEntries(structure.names), ...result.names },
      edges: mergeStructure(result.root || recordId, result.edges, structure.edges),
      partial: structure.partial
    };
  }
  refreshProducts() {
    this.productVariables = {
      ids: Object.keys(this.names).filter((id) => !id.startsWith("003"))
    };
  }
  async load() {
    const generation = ++this.generation;
    this.clearStructure();
    this.structureWarning = false;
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
      const result = await this.readNetwork(this.recordId, false);
      if (generation !== this.generation) return;
      this.root = result.root;
      this.names = result.names;
      this.initialEdges = result.edges;
      this.structureWarning = result.partial;
      this.filterOptions = networkFilters
        .filter(
          (key) => key === "All paths" || branchesFor(this.root, this.initialEdges, filters.get(key)).length
        )
        .map((key) => ({ value: key, label: key }));
      this.filter = "All paths";
      this.rebuild();
      this.refreshProducts();
    } catch (e) {
      if (generation === this.generation) this.error = e.body?.message || "Unable to load this network.";
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }

  @wire(graphql, { query: productsQuery, variables: "$productVariables" })
  receiveProducts({ data, errors }) {
    if (!this.productVariables || (!data && !errors)) return;
    const { accounts, holdings } = data?.uiapi?.query || {};
    const products = (holdings?.edges || []).map(({ node }) => node);
    const partial =
      !!errors?.length ||
      !accounts ||
      accounts.pageInfo.hasNextPage ||
      !holdings ||
      holdings.pageInfo.hasNextPage ||
      products.some((node) => !node.FinServ__PrimaryOwner__c?.value || !node.FinServ__Status__c?.value);
    const records = (accounts?.edges || []).map(({ node }) => node).filter((node) => this.names[node.Id]);
    this.customers = networkProfiles(records, products, partial);
    this.refreshMetrics();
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
    this.discover = new Set(branches.filter((branch) => branch.edge.discover).map((branch) => branch.id));
    for (const branch of branches) {
      const combined = [...(this.direct.get(branch.id) || []), ...branch.further];
      this.direct.set(branch.id, [...new Map(combined.map((step) => [edgeKey(step), step])).values()]);
    }
    this.start = branches;
    this.collapseAll();
  }
  collapseAll() {
    this.clearStructure();
    this.pending = new Set();
    this.drag = undefined;
    this.selected = undefined;
    this.message = undefined;
    this.open = new Map([[this.root, this.start]]);
    this.arrange();
  }
  expandAll() {
    for (const [id, children] of this.direct) {
      if (this.discover.has(id)) this.expand(id, this.graph.get(id).paths[0]);
      else if (children.length) this.open.set(id, children);
    }
    this.redraw();
  }
  get cannotExpand() {
    return ![...this.direct].some(
      ([id, steps]) => (steps.length || this.discover.has(id)) && !this.open.has(id) && !this.pending.has(id)
    );
  }
  get cannotCollapse() {
    return this.open.size <= 1 && !this.pending.size;
  }
  arrange() {
    this.redraw(new Map());
  }
  redraw(previous = this.graph) {
    this.graph = diagram(this.root, this.open, previous);
    this.refreshMetrics();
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
  balanceGuide = balanceGuide;
  metrics = networkMetrics(this.root, this.graph, this.customers);
  refreshMetrics() {
    this.metrics = networkMetrics(this.root, this.graph, this.customers);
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
    const type = this.customers.get(this.selected)?.type;
    const band = this.metrics.bands.get(this.selected);
    return (
      this.names[this.selected] +
      " · " +
      (type ? customerLabel(type) : "Related entity · customer status unconfirmed") +
      (band ? " · " + band : "")
    );
  }
  get proof() {
    return this.selectedPath.map((step) => {
      const e = step.edge;
      const text = [this.names[e.src], edgeVerb(e.kind), this.names[e.dst]].join(" ") + edgeDetail(e);
      const source = [
        crmSource(e.kind) || "Simulated relationship · Snowflake",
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
      attributes: {
        recordId: this.selected,
        objectApiName: this.selected.startsWith("003") ? "Contact" : "Account",
        actionName: "view"
      }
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
    await this.expand(id, this.selectedPath);
  }
  async expand(id, path) {
    if (id.startsWith("003") || this.open.has(id) || this.pending.has(id)) return;
    let children = this.direct.get(id);
    if (!children || this.discover.has(id)) {
      const pending = this.pending;
      pending.add(id);
      this.message = "Loading connections…";
      try {
        const more = await this.schedule(async () => {
          if (this.pending !== pending || !pending.has(id)) return undefined;
          return this.readNetwork(id, true);
        });
        if (!more || !pending.has(id) || this.pending !== pending) return;
        children = branchesFor(id, more.edges).filter(
          (step) => step.id !== this.root && !path.some((p) => p.id === step.id) && canTraverse(id, step)
        );
        this.names = { ...this.names, ...more.names };
        this.structureWarning ||= more.partial;
        this.refreshProducts();
        if (this.selected === id || pending.size === 1) this.message = undefined;
      } catch {
        if (pending.has(id) && this.pending === pending)
          this.message = "Unable to load connections. Select this node to retry.";
        return;
      } finally {
        pending.delete(id);
      }
    }
    if (!children.length && this.selected === id) this.message = "No further visible connections.";
    if (children.length || this.discover.has(id)) {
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
      const customer = this.customers.get(id)?.type;
      const band = this.metrics.bands.get(id);
      const count = this.discover.has(id) ? undefined : this.direct.get(id)?.length;
      const badge =
        !id.startsWith("003") &&
        !this.open.has(id) &&
        step &&
        (count ? "+" + count : count === undefined ? "+" : "");
      return {
        id,
        name,
        role,
        customer,
        band,
        badge,
        pressed: id === this.selected,
        title: [name, role, customer ? customerLabel(customer) : "Customer status unconfirmed", band]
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
    this.view = {
      x: cx + ((x - cx) * scale) / zoom,
      y: cy + ((y - cy) * scale) / zoom,
      zoom: scale
    };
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
      const point = {
        x: d.point.x + dx / d.view.zoom,
        y: d.point.y + dy / d.view.zoom
      };
      this.graph = new Map(this.graph).set(d.id, {
        ...this.graph.get(d.id),
        point
      });
      this.view = d.view;
    } else this.view = { ...d.view, x: d.view.x + dx, y: d.view.y + dy };
  }
  endDrag() {
    this.drag = undefined;
  }
}
