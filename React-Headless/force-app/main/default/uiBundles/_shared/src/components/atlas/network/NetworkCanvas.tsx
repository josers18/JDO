import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Maximize, Minus, Plus, RotateCcw } from 'lucide-react';
import { RelationshipIcon } from '@shared/components/atlas/RelationshipIcon';
import { customerLabel, edgeLabel, type Customers, type Step } from '@shared/data/networkModel';
import { edgeKey, fitGraph, type Point, type Diagram, type View } from './networkLayout';

type Props = {
  customers: Customers;
  unavailable: boolean;
  root: string;
  names: Map<string, string>;
  graph: Diagram;
  path: Step[];
  open: Map<string, Step[]>;
  counts: Map<string, number>;
  pending: Set<string>;
  select: (path: Step[]) => void;
  move: (id: string, point: Point) => void;
  reset: () => void;
};
type Drag = { pointer: number; start: Point; id?: string; from: Point; view: View; dragged: boolean };

export function NetworkCanvas({
  customers,
  unavailable,
  root,
  names,
  graph,
  path,
  open,
  counts,
  pending,
  select,
  move,
  reset,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const [front, bringForward] = useState<string>();
  const drag = useRef<Drag | null>(null);
  const [preview, show] = useState('');
  const [size, resize] = useState({ width: 760, height: 660 });
  const [manual, setView] = useState<View | null>(null);
  const [previousSize, rememberSize] = useState(graph.size);
  if (previousSize !== graph.size) {
    rememberSize(graph.size);
    setView(null);
  }
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) {
        resize({ width, height });
        setView(null);
      }
    });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  const { width, height } = size;
  const fit = fitGraph(graph, width, height);
  const view = manual ?? fit;
  const active = path[path.length - 1]?.id;
  const highlight = new Set(path.map(edgeKey));
  function zoomBy(factor: number) {
    const zoom = Math.min(2.5, Math.max(fit.zoom / 2, view.zoom * factor));
    setView({
      x: width / 2 + ((view.x - width / 2) * zoom) / view.zoom,
      y: height / 2 + ((view.y - height / 2) * zoom) / view.zoom,
      zoom,
    });
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    suppressClick.current = false;
    const node = (e.target as Element).closest<HTMLButtonElement>('[data-account]');
    const id = node?.dataset.account;
    drag.current = {
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      id,
      from: id ? graph.get(id)!.point : view,
      view,
      dragged: false,
    };
    (node ?? e.currentTarget).setPointerCapture(e.pointerId);
  }
  function update(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dx = e.clientX - d.start.x,
      dy = e.clientY - d.start.y;
    if (!d.dragged && Math.hypot(dx, dy) < 5) return;
    d.dragged = true;
    suppressClick.current = true;
    if (d.id) {
      bringForward(d.id);
      setView(d.view);
      move(d.id, { x: d.from.x + dx / d.view.zoom, y: d.from.y + dy / d.view.zoom });
    } else setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy });
  }
  function keyboardMove(id: string, dx: number, dy: number) {
    const point = graph.get(id)!.point;
    setView(view);
    move(id, { x: point.x + dx / view.zoom, y: point.y + dy / view.zoom });
  }
  return (
    <>
      <div className="wg-legend" aria-label="Customer types">
        {[
          ...new Set(
            [...graph.keys()].flatMap(id =>
              id !== root && customers.has(id) ? [customers.get(id)!.type] : []
            )
          ),
        ]
          .sort()
          .map(type => (
            <span key={type} data-client={type}>
              {customerLabel(type)}
            </span>
          ))}
        <span>Related entity · customer status unconfirmed</span>
        {unavailable && <span role="status">Some customer data is unavailable.</span>}
      </div>
      <div className="wg-toolbar">
        <span>
          {preview ? (
            <output>{preview}</output>
          ) : (
            'Click to explore. Drag nodes to move them or drag the background to pan.'
          )}
        </span>
        <div>
          <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoomBy(0.8)}>
            <Minus size={16} />
          </button>
          <button type="button" title="Fit graph" aria-label="Fit graph" onClick={() => setView(null)}>
            <Maximize size={16} />
          </button>
          <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
            <Plus size={16} />
          </button>
          <button
            type="button"
            title="Auto arrange"
            aria-label="Auto arrange"
            onClick={() => {
              reset();
              setView(null);
            }}
          >
            <RotateCcw size={16} />
          </button>
        </div>
      </div>
      <div
        className="wg-canvas"
        ref={frame}
        onPointerDown={start}
        onPointerMove={update}
        onPointerUp={e => {
          if (drag.current?.pointer === e.pointerId) drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onClickCapture={e => {
          if (e.detail && suppressClick.current) {
            e.stopPropagation();
            suppressClick.current = false;
          }
        }}
      >
        <div
          className="wg-world"
          style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.zoom + ')' }}
        >
          <svg aria-hidden="true">
            {[...graph].flatMap(([id, v]) =>
              v.paths.map(route => {
                if (!route.length) return null;
                const step = route[route.length - 1];
                const parent = route.length === 1 ? root : route[route.length - 2].id;
                const point = graph.get(parent)!.point;
                return (
                  <line
                    key={id + edgeKey(step)}
                    x1={point.x}
                    y1={point.y}
                    x2={v.point.x}
                    y2={v.point.y}
                    data-selected={highlight.has(edgeKey(step))}
                  />
                );
              })
            )}
          </svg>
          {[...graph].map(([id, v]) => {
            const route = active === id ? path : v.paths[0];
            const step = route[route.length - 1];
            const label = names.get(id)!;
            const role = step ? edgeLabel(step) : '';
            const customer = id === root ? undefined : customers.get(id);
            const type = customer ? customerLabel(customer.type) : '';
            const status =
              type || (step ? 'Related entity · customer status unconfirmed' : 'Selected account');
            const count = counts.get(id);
            const expanded = open.has(id);
            return (
              <button
                key={id}
                type="button"
                className={id === root ? 'wg-hub' : 'wg-node'}
                data-account={id}
                data-kind={step?.edge.kind}
                data-client={customer?.type}
                data-path={route.length > 0 && highlight.has(edgeKey(step))}
                style={{ left: v.point.x, top: v.point.y, zIndex: front === id ? 3 : undefined }}
                aria-pressed={active === id}
                aria-busy={pending.has(id)}
                aria-expanded={count || (expanded && id !== root) ? expanded : undefined}
                aria-label={
                  (role ? role + ' ' : '') +
                  label +
                  (type ? ' · ' + type : '') +
                  (count ? ' · ' + count + ' further connections' : '')
                }
                title={[role, label, status, 'Arrow keys move this node'].filter(Boolean).join(' · ')}
                onPointerEnter={e => {
                  if (e.pointerType === 'mouse') show([label, role, status].filter(Boolean).join(' · '));
                }}
                onPointerLeave={() => show('')}
                onFocus={e => {
                  if (e.currentTarget.matches(':focus-visible'))
                    show([label, role, status].filter(Boolean).join(' · '));
                }}
                onBlur={() => show('')}
                onKeyDown={e => {
                  const arrows: Record<string, [number, number]> = {
                    ArrowLeft: [-16, 0],
                    ArrowRight: [16, 0],
                    ArrowUp: [0, -16],
                    ArrowDown: [0, 16],
                  };
                  const delta = arrows[e.key];
                  if (delta) {
                    e.preventDefault();
                    keyboardMove(id, ...delta);
                  }
                }}
                onClick={() => select(route)}
              >
                <RelationshipIcon kind={step?.edge.kind ?? 'FOCUS'} role={role} />
                {role && <small>{role}</small>}
                <span>{label}</span>
                {pending.has(id) ? (
                  <b>…</b>
                ) : !expanded && count !== 0 && id !== root ? (
                  <b>+{count}</b>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
