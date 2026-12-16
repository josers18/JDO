import { useMemo, useRef, useState, useEffect, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { networkMetrics } from '@shared/data/networkMetrics';
import { NetworkCanvas } from './NetworkCanvas';
import { diagram, edgeKey } from './networkLayout';
import { expansionQueue } from '@shared/data/networkStructure';
import { expandConnection } from '@shared/data/accountNetwork';
import {
  edgeLabel,
  customerLabel,
  reach,
  type Step,
  type Customers,
  type Network,
} from '@shared/data/networkModel';
import './wealthNetwork.css';

const line = 'wg-actions';
export type Evidence = { names: Map<string, string>; root: string; path: Step[] };
function Button({
  variant,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant: 'outline' | 'ghost' }) {
  return <button type="button" {...props} className={'wg-control ' + className} data-variant={variant} />;
}

export function NetworkMap({
  owner,
  recordLink,
  evidence,
  names,
  network,
  customers,
  unavailable,
}: { network: Network; customers: Customers; unavailable: boolean } & {
  owner?: string;
  names: Map<string, string>;
  recordLink: (id: string, name: string) => ReactNode;
  evidence: (props: Evidence) => ReactNode;
}) {
  const { root, branches } = network;
  const details = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const [schedule] = useState(expansionQueue);
  const requests = useRef(new Map<string, symbol>());
  useEffect(() => {
    const current = requests.current;
    return () => current.clear();
  }, []);
  const [path, inspect] = useState<Step[]>([]);
  const [pending, setPending] = useState(new Set<string>());
  const [errors, fail] = useState(new Set<string>());
  const direct = new Map<string, Step[]>();
  for (const branch of branches) {
    const combined = [...(direct.get(branch.id) ?? []), ...branch.further];
    direct.set(branch.id, [...new Map(combined.map(step => [edgeKey(step), step])).values()]);
  }
  const discover = new Set(branches.filter(b => b.edge.discover).map(b => b.id));
  const counts = new Map(
    [...direct].filter(([id]) => !discover.has(id)).map(([id, steps]) => [id, steps.length])
  );
  function initial() {
    const open = new Map<string, Step[]>([[root, branches]]);
    return {
      open,
      graph: diagram(root, open, new Map()),
      labels: names,
      customers,
      unavailable,
      partial: false,
    };
  }
  const [model, setModel] = useState(initial);
  const { open, graph, labels } = model;
  const metrics = useMemo(() => networkMetrics(root, graph, model.customers), [root, graph, model.customers]);
  const selected = path[path.length - 1]?.id;
  const routes = selected ? (graph.get(selected)?.paths ?? []) : [];
  const shown = selected ? open.get(selected) : undefined;
  const customer = selected ? model.customers.get(selected) : undefined;
  function append(id: string, neighbors: Step[], more?: Awaited<ReturnType<typeof expandConnection>>) {
    setModel(prev => {
      if (!prev.graph.has(id)) return prev;
      const open = new Map(prev.open).set(id, neighbors);
      return {
        open,
        graph: diagram(root, open, prev.graph),
        labels: more ? new Map([...prev.labels, ...more.names]) : prev.labels,
        customers: more ? new Map([...prev.customers, ...more.customers]) : prev.customers,
        partial: prev.partial || !!more?.partial,
        unavailable: prev.unavailable || !!more?.unavailable,
      };
    });
  }
  function select(route: Step[]) {
    inspect(route);
    void expand(route);
  }
  async function expand(route: Step[]) {
    const id = route[route.length - 1]?.id;
    if (!id || id.startsWith('003') || open.has(id) || requests.current.has(id)) return;
    const known = direct.get(id);
    if (known && !discover.has(id)) {
      if (known.length) append(id, known);
      return;
    }
    const request = Symbol();
    requests.current.set(id, request);
    setPending(new Set(requests.current.keys()));
    fail(old => {
      const next = new Set(old);
      next.delete(id);
      return next;
    });
    try {
      await schedule(async () => {
        if (requests.current.get(id) !== request) return;
        const result = await expandConnection({ owner, ids: [root] }, route);
        if (requests.current.get(id) === request) append(id, result.neighbors, result);
      });
    } catch {
      if (requests.current.get(id) === request) fail(old => new Set(old).add(id));
    } finally {
      if (requests.current.get(id) === request) {
        requests.current.delete(id);
        setPending(new Set(requests.current.keys()));
      }
    }
  }
  function expandAll() {
    const next = new Map(open);
    for (const [id, steps] of direct) {
      if (discover.has(id)) void expand(graph.get(id)!.paths[0]);
      else if (steps.length) next.set(id, steps);
    }
    inspect([]);
    setModel({ ...model, open: next, graph: diagram(root, next, graph) });
  }
  function collapse(id?: string) {
    inspect([]);
    const next = id ? new Map(open) : new Map<string, Step[]>([[root, branches]]);
    if (id) next.delete(id);
    const remaining = diagram(root, next, graph);
    for (const key of next.keys()) if (!remaining.has(key)) next.delete(key);
    for (const key of requests.current.keys())
      if (!id || key === id || !remaining.has(key)) requests.current.delete(key);
    setPending(new Set(requests.current.keys()));
    fail(old => new Set([...old].filter(key => remaining.has(key))));
    setModel({ ...model, open: next, graph: remaining });
  }
  return (
    <div className="wg-explorer">
      <div className="wg-caption">
        {recordLink(root, labels.get(root)!)}
        <span>
          {direct.size} direct ·{' '}
          {graph.size === direct.size + 1
            ? reach(network) - direct.size + ' more through them'
            : graph.size - 1 + ' visible connections'}
        </span>
        <Button
          variant="outline"
          onClick={expandAll}
          disabled={
            ![...direct].some(
              ([id, steps]) => (steps.length || discover.has(id)) && !pending.has(id) && !open.has(id)
            )
          }
        >
          Expand all
        </Button>
        <Button variant="outline" onClick={() => collapse()} disabled={open.size === 1 && !pending.size}>
          Collapse all
        </Button>
        {selected && !!shown?.length && (
          <Button variant="outline" onClick={() => collapse(selected)}>
            Collapse {labels.get(selected)}
          </Button>
        )}
        {selected && (
          <Button className="wg-jump" variant="outline" onClick={() => details.current?.focus()}>
            View details
          </Button>
        )}
      </div>
      {model.partial && <p role="status">Some additional Salesforce relationships may be missing.</p>}
      <div className="wg-layout">
        <div
          ref={map}
          tabIndex={-1}
          className="wg-map"
          role="group"
          aria-label={'Connections of ' + labels.get(root)}
        >
          <NetworkCanvas
            metrics={metrics}
            customers={model.customers}
            unavailable={model.unavailable}
            root={root}
            names={labels}
            graph={graph}
            path={path}
            open={open}
            counts={counts}
            pending={pending}
            select={select}
            reset={() => setModel(prev => ({ ...prev, graph: diagram(root, prev.open, new Map()) }))}
            move={(id, point) =>
              setModel(prev => {
                const vertex = prev.graph.get(id);
                if (!vertex) return prev;
                return { ...prev, graph: new Map(prev.graph).set(id, { ...vertex, point }) };
              })
            }
          />
        </div>
        {selected && (
          <div
            ref={details}
            tabIndex={-1}
            className="wg-evidence"
            data-agent-record={root}
            data-agent-label={labels.get(root)}
          >
            <div className={line + ' wg-end'}>
              <Button className="wg-jump" variant="ghost" onClick={() => map.current?.focus()}>
                Back to connections
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  inspect([]);
                  map.current?.focus({ preventScroll: true });
                }}
              >
                Hide details
              </Button>
            </div>
            <div className="wg-proof">
              <strong className="wg-client" data-client={customer?.type}>
                {labels.get(selected)} · {customer ? customerLabel(customer.type) : 'Related entity'}
                {metrics.bands.has(selected) && ' · ' + metrics.bands.get(selected)}
              </strong>
              <p>
                {selected.startsWith('003')
                  ? 'Salesforce contact · customer status unconfirmed.'
                  : customer?.type === 'Household'
                    ? 'Groups related people in Salesforce. Expand the household to see member balances where available.'
                    : customer
                      ? 'Primary owner of ' +
                        customer.count +
                        ' open or active financial ' +
                        (customer.count === 1 ? 'account.' : 'accounts.')
                      : model.unavailable
                        ? 'Customer status unavailable.'
                        : 'Customer status unconfirmed. No visible open or active financial account lists this entity as its primary owner.'}
              </p>
            </div>
            {pending.has(selected) && <p role="status">Finding connections for {labels.get(selected)}…</p>}
            {errors.has(selected) && (
              <p role="alert">
                Connections unavailable.{' '}
                <Button variant="outline" onClick={() => select(path)}>
                  Retry
                </Button>
              </p>
            )}
            {shown?.length === 0 && <p role="status">No further visible connections.</p>}
            {routes.length > 1 && (
              <div className={line}>
                {routes.map(route => {
                  const last = route[route.length - 1];
                  const via = route.length === 1 ? root : route[route.length - 2].id;
                  return (
                    <Button
                      key={edgeKey(last)}
                      variant="outline"
                      aria-pressed={edgeKey(last) === edgeKey(path[path.length - 1])}
                      onClick={() => inspect(route)}
                    >
                      Via {labels.get(via)} · {edgeLabel(last)}
                    </Button>
                  );
                })}
              </div>
            )}
            <div key={path.map(edgeKey).join(':')} className="wg-path">
              {evidence({ names: labels, root, path })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
