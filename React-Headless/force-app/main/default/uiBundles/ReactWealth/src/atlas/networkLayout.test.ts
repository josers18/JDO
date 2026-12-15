import { it, expect } from 'vitest';
import { diagram, fitGraph } from '@shared/components/atlas/network/networkLayout';
import type { Step } from '@shared/data/networkModel';

function branch(src: string, count: number): Step[] {
  return Array.from({ length: count }, (_, i) => {
    const id = src + '-' + i;
    return { id, edge: { src, dst: id, kind: 'REFERRAL', confidence: null, period: null } };
  });
}

it('automatically spaces the entire Park-sized graph and fits every circle at desktop and phone widths', () => {
  const root = 'household';
  const direct = branch(root, 9);
  const open = new Map([[root, direct]]);
  for (const [i, n] of [7, 7, 3, 3, 2, 2, 2, 1, 1].entries()) open.set(direct[i].id, branch(direct[i].id, n));
  const full = diagram(root, open, new Map());
  const points = [...full.values()].map(v => v.point);
  expect(points.length).toBe(38);
  for (const [i, a] of points.entries())
    for (const b of points.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(126);
  for (const width of [290, 1120]) {
    const { zoom, x, y } = fitGraph(full, width, 650);
    for (const p of points) {
      expect(Math.abs(p.x * zoom + x - width / 2) + 63 * zoom).toBeLessThan(width / 2);
      expect(Math.abs(p.y * zoom + y - 325) + 63 * zoom).toBeLessThan(325);
    }
  }
});

it('keeps every existing point in place and grows outward from the upper right, including after dragging', () => {
  const root = 'book';
  const direct = branch(root, 9);
  const open = new Map([[root, direct]]);
  const original = diagram(root, open, new Map());
  const upper = direct.find(({ id }) => {
    const p = original.get(id)!.point;
    return p.x > 1 && p.y < -1;
  })!;
  const checkGrowth = (id: string, previous: typeof original) => {
    const parent = previous.get(id)!.point;
    const kids = branch(id, 7);
    open.set(id, kids);
    const grown = diagram(root, open, previous);
    for (const [key, v] of previous) expect(grown.get(key)!.point).toEqual(v.point);
    for (const child of kids) {
      const p = grown.get(child.id)!.point;
      expect((p.x - parent.x) * parent.x + (p.y - parent.y) * parent.y).toBeGreaterThan(0);
    }
    const before = fitGraph(previous, 1080, 680);
    const after = fitGraph(grown, 1080, 680);
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);
    return grown;
  };
  const expanded = checkGrowth(upper.id, original);
  const dragged = direct[0].id;
  expanded.get(dragged)!.point = { x: 500, y: -300 };
  const next = checkGrowth(dragged, expanded);
  open.delete(upper.id);
  const collapsed = diagram(root, open, next);
  for (const [key, v] of collapsed) expect(v.point).toEqual(next.get(key)!.point);
});
