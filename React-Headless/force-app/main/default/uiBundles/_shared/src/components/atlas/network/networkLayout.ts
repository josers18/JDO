import type { Step } from '@shared/data/networkModel';

export type Point = { x: number; y: number };
export type View = Point & { zoom: number };
export type Vertex = { point: Point; paths: Step[][] };
export type Diagram = Map<string, Vertex>;

export function edgeKey({ edge }: Step) {
  return [edge.src, edge.kind, edge.dst].join('/');
}

// One vertex per Salesforce account. Preserve alternate routes for inspection
// without walking a cycle or duplicating a shared employer on the canvas.
export function diagram(root: string, open: Map<string, Step[]>, previous: Diagram): Diagram {
  const graph: Diagram = new Map([
    [root, { point: previous.get(root)?.point ?? { x: 0, y: 0 }, paths: [[]] }],
  ]);
  const seen = new Set<string>();
  for (const [parent, vertex] of graph) {
    const path = vertex.paths[0];
    for (const child of open.get(parent) ?? []) {
      const key = edgeKey(child);
      if (child.id === root || seen.has(key) || path.some(step => step.id === child.id)) continue;
      seen.add(key);
      const routes = graph.get(child.id);
      if (routes) routes.paths.push([...path, child]);
      else
        graph.set(child.id, {
          point: previous.get(child.id)?.point ?? { x: NaN, y: NaN },
          paths: [[...path, child]],
        });
    }
  }
  arrange(root, graph);
  return graph;
}

// Existing positions are anchors. A branch gaining children must never
// change the order of the direct connections or rotate the original graph.
function arrange(root: string, graph: Diagram) {
  const origin = graph.get(root)!.point;
  const direct = [...graph.values()].filter(v => v.paths[0].length === 1);
  const radius = Math.max(164, (direct.length * 150) / (2 * Math.PI));
  direct.forEach((v, i) => {
    if (Number.isFinite(v.point.x)) return;
    // Start the first two branches on opposite sides. A stable input order
    // also makes Auto arrange restore the same directions after a drag.
    const slot = i % 2 ? Math.ceil(direct.length / 2) + Math.floor(i / 2) : i / 2;
    const angle =
      Math.PI + (2 * Math.PI * (slot - (direct.length % 2 && direct.length > 1 ? 0.25 : 0))) / direct.length;
    v.point = { x: origin.x + radius * 1.45 * Math.cos(angle), y: origin.y + radius * Math.sin(angle) };
  });

  // Index the circles already on screen, including manually moved ones.
  const gap = 145;
  const cells = new Map<string, Point[]>();
  function reserve(point: Point) {
    const key = Math.floor(point.x / gap) + ',' + Math.floor(point.y / gap);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(point);
  }
  function available(point: Point) {
    const x = Math.floor(point.x / gap),
      y = Math.floor(point.y / gap);
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++) {
        for (const p of cells.get(i + ',' + j) ?? [])
          if (Math.hypot(p.x - point.x, p.y - point.y) < gap) return false;
      }
    return true;
  }
  const additions = new Map<string, Vertex[]>();
  for (const v of graph.values()) {
    if (Number.isFinite(v.point.x)) {
      reserve(v.point);
      continue;
    }
    const path = v.paths[0];
    const parent = path[path.length - 2].id;
    if (!additions.has(parent)) additions.set(parent, []);
    additions.get(parent)!.push(v);
  }

  // Place each new circle on the outward side of its parent. Try small
  // variations of the preferred angle to route lines past nearby nodes.
  const edges: [Point, Point][] = [];
  const parentPoint = (v: Vertex) => {
    const path = v.paths[0];
    return path.length === 1 ? origin : graph.get(path[path.length - 2].id)!.point;
  };
  for (const v of graph.values())
    if (v.paths[0].length && Number.isFinite(v.point.x)) edges.push([parentPoint(v), v.point]);
  function obstructs(a: Point, b: Point, p: Point) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    return t > 0 && t < 1 && Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < 69;
  }
  for (const [id, children] of additions) {
    const p = graph.get(id)!.point;
    const direction = Math.atan2(p.y - origin.y, p.x - origin.x);
    for (const child of children) {
      let best: Point | undefined;
      let score = Infinity;
      for (let distance = 158; distance < score; distance += 146) {
        const samples = Math.ceil(distance / 55);
        for (let i = 0; i <= samples * 2; i++) {
          const offset = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.51) / samples;
          const angle = direction + offset;
          const point = { x: p.x + distance * Math.cos(angle), y: p.y + distance * Math.sin(angle) };
          if (!available(point)) continue;
          // Prefer a short, unobstructed edge near the original bearing.
          const cost =
            distance +
            Math.abs(offset) * 75 +
            Math.abs(point.y - origin.y) * 0.3 +
            (edges.some(([a, b]) => obstructs(p, point, b) || obstructs(a, b, point)) ? 410 : 0);
          if (cost < score) {
            score = cost;
            best = point;
          }
        }
      }
      child.point = best!;
      reserve(child.point);
      edges.push([p, child.point]);
    }
  }
}

// Keep the household at the center as the bounds grow. Centering the
// bounding box instead can move a node across the screen on expansion.
export function fitGraph(graph: Diagram, width: number, height: number): View {
  const origin = graph.values().next().value?.point ?? { x: 0, y: 0 };
  let dx = 0,
    dy = 0;
  for (const { point } of graph.values()) {
    dx = Math.max(dx, Math.abs(point.x - origin.x));
    dy = Math.max(dy, Math.abs(point.y - origin.y));
  }
  const zoom = Math.min(1.1, width / (2 * dx + 164), height / (2 * dy + 164));
  return { x: width / 2 - zoom * origin.x, y: height / 2 - zoom * origin.y, zoom };
}
