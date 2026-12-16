import { useState, type ComponentType, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { loadNetwork } from '../../data/accountNetwork';
import { lexRecordUrl } from '../../data/orgEnv';
import { crmSource, edgeVerb, edgeDetail, networkFilters, reviewQuestion } from '../../data/networkModel';
import { useAsyncData } from '../../hooks/useAsyncData';
import { NetworkMap, type Evidence } from './network/NetworkMap';
import './accountNetwork.css';

export type NetworkProps = {
  Link: ComponentType<{ to: string; children: ReactNode }>;
  id: string;
  name: string;
  owner?: string;
  persona: 'commercial' | 'retail' | 'wealth';
};

export function AccountNetwork(props: NetworkProps) {
  return <Connections key={JSON.stringify([props.owner, props.id])} {...props} />;
}

function Connections({ id, name, owner, persona, Link }: NetworkProps) {
  const [filter, change] = useState(networkFilters[0]);
  const { data, loading, error, refetch } = useAsyncData(
    () => loadNetwork({ ids: [id], owner }),
    [id, owner]
  );
  if (loading) return <p role="status">Loading connections…</p>;
  if (error || !data)
    return (
      <p role="alert">
        Connections unavailable.{' '}
        <button type="button" className="wg-control" onClick={refetch}>
          Retry
        </button>
      </p>
    );
  const network = data.forFilter(filter);
  const recordLink = (account: string, label: string) =>
    account.startsWith('003') ? (
      <a href={lexRecordUrl('Contact', account)} target="_blank" rel="noopener noreferrer">
        {label} <ArrowUpRight size={14} aria-hidden />
      </a>
    ) : (
      <Link
        to={
          persona === 'wealth'
            ? '/relationships?client=' + account + '&tab=network'
            : '/client/' + account + '?tab=network'
        }
      >
        {label} <ArrowUpRight size={14} aria-hidden />
      </Link>
    );
  const evidence = ({ names, path }: Evidence) => (
    <>
      <h3>{path.length === 1 ? 'Direct connection' : path.length + '-step path'}</h3>
      {path.map(({ edge: e }) => (
        <div key={[e.src, e.kind, e.dst].join('/')}>
          {recordLink(e.src, names.get(e.src)!)} {edgeVerb(e.kind)} {recordLink(e.dst, names.get(e.dst)!)}
          {edgeDetail(e)}
          <p>
            {crmSource(e.kind) ?? 'Simulated relationship · Snowflake'}
            {e.confidence != null &&
              ' · ' +
                Number(e.confidence).toLocaleString('en-US', { maximumFractionDigits: 2 }) +
                '% confidence'}
            {e.period && ' · ' + e.period}
          </p>
        </div>
      ))}
      <p>{reviewQuestion(path)}</p>
    </>
  );
  return (
    <section className="atlas-network wg-detail" aria-label="Account network">
      <div className="wg-filters" role="group" aria-label="Relationship type">
        {networkFilters
          .filter(f => f === networkFilters[0] || data.forFilter(f).branches.length)
          .map(f => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => change(f)}>
              {f}
            </button>
          ))}
      </div>
      {data.partial && <p role="status">Some Salesforce relationships may be missing.</p>}
      {network.branches.length ? (
        <NetworkMap
          key={filter}
          customers={data.customers}
          unavailable={data.unavailable}
          owner={owner}
          names={data.names}
          network={network}
          recordLink={recordLink}
          evidence={evidence}
        />
      ) : (
        <p>No visible connections for {name} in this view.</p>
      )}
    </section>
  );
}
