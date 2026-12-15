import { useAsyncData } from '../../hooks/useAsyncData';
import { AccountNetwork, type NetworkProps } from './AccountNetwork';
import { BookUniverse } from './network/BookUniverse';
import { loadBook } from './network/wealthBook';

export default function BookNetwork({
  owner,
  persona,
  Link,
}: Pick<NetworkProps, 'Link'> & { owner: string; persona: 'commercial' | 'retail' }) {
  const { data, loading, error, refetch } = useAsyncData(() => loadBook({ owner, ids: [] }), [owner]);
  return (
    <section className="atlas-network atlas-book">
      <h2>{persona === 'commercial' ? 'Commercial' : 'Retail'} network</h2>
      {loading ? (
        <p role="status">Loading your book…</p>
      ) : error || !data ? (
        <p role="alert">
          Book unavailable.{' '}
          <button type="button" className="wg-control" onClick={refetch}>
            Retry
          </button>
        </p>
      ) : data.length ? (
        <BookUniverse book={data} selected={false}>
          {a => <AccountNetwork owner={owner} id={a.id} name={a.name} persona={persona} Link={Link} />}
        </BookUniverse>
      ) : (
        <p>No visible accounts in this book.</p>
      )}
    </section>
  );
}
