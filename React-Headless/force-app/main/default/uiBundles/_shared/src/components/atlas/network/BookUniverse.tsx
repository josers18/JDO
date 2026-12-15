import { useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Building2, Search, UserRound, UsersRound } from 'lucide-react';
import { Input } from '@/components/ui';
import type { BookAccount } from './wealthBook';

const kinds = ['All', 'Households', 'People', 'Businesses', 'Other accounts'] as const;
const icons = {
  Households: UsersRound,
  People: UserRound,
  Businesses: Building2,
  'Other accounts': Building2,
};
const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '#';
const identity = (a: BookAccount) => [a.name, a.city, a.id.slice(-8)].filter(Boolean).join(' · ');

function Cluster({
  letter,
  accounts,
  expand,
  pick,
}: {
  letter: string;
  accounts: BookAccount[];
  expand: () => void;
  pick: (a: BookAccount) => void;
}) {
  // A sunflower distribution leaves room for a keyboard and touch target
  // in the middle. Angular position conveys no relationship or ranking.
  const size = Math.min(100, 50 + Math.sqrt(accounts.length) * 2.3);
  const radius = 100 / Math.sqrt(accounts.length + 100);
  return (
    <div className="wg-cluster">
      <svg viewBox="0 0 200 200" aria-hidden="true" style={{ width: size + '%' }}>
        {accounts.map((a, i) => {
          const theta = i * Math.PI * (3 - Math.sqrt(5));
          const hole = 3900 / size;
          const r = Math.sqrt(hole * hole + ((95 * 95 - hole * hole) * (i + 0.5)) / accounts.length);
          return (
            <circle
              key={a.id}
              data-kind={a.kind}
              cx={100 + Math.cos(theta) * r}
              cy={100 + Math.sin(theta) * r}
              r={radius / 1.45}
              onClick={() => pick(a)}
            >
              <title>{identity(a)}</title>
            </circle>
          );
        })}
      </svg>
      <button
        type="button"
        aria-label={'Show ' + accounts.length + ' accounts beginning with ' + letter}
        onClick={expand}
      >
        <strong>{letter}</strong>
        <span>{accounts.length}</span>
      </button>
    </div>
  );
}

export function BookUniverse({
  book,
  selected,
  children,
}: {
  book: BookAccount[];
  selected: boolean;
  children: (a: BookAccount) => ReactNode;
}) {
  const [query, search] = useState('');
  const [kind, setKind] = useState<(typeof kinds)[number]>('All');
  const [letter, setLetter] = useState('');
  const [chosen, choose] = useState<BookAccount>();
  const panel = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const last = useRef<HTMLElement | null>(null);
  function pick(a: BookAccount) {
    last.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    choose(a);
    requestAnimationFrame(() => panel.current?.focus());
  }
  const label = selected ? 'Selection' : 'Book';
  if (!book.length) return <p>No accounts in this {label.toLowerCase()}.</p>;
  const term = query.trim().toLowerCase();
  const matches = book.filter(
    a =>
      (kind === 'All' || kind === a.kind) &&
      (!letter || initial(a.name) === letter) &&
      (!term || [a.name, a.city, a.id].some(v => v.toLowerCase().includes(term)))
  );
  const grouped = new Map<string, BookAccount[]>();
  if (!letter && matches.length > 60)
    for (const a of matches) {
      const key = initial(a.name);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(a);
    }
  const duplicates = new Set(matches.filter((a, i) => matches[i - 1]?.name === a.name).map(a => a.name));
  return (
    <>
      <div className="wg-book" hidden={!!chosen}>
        <div className="wg-tools">
          <div className="wg-filters" role="group" aria-label="Account type">
            {kinds.map(k => {
              const n = k === 'All' ? book.length : book.filter(a => a.kind === k).length;
              return (
                n > 0 && (
                  <button
                    type="button"
                    key={k}
                    data-kind={k}
                    aria-pressed={kind === k}
                    onClick={() => {
                      setKind(k);
                      setLetter('');
                    }}
                  >
                    {k} <span>{n.toLocaleString('en-US')}</span>
                  </button>
                )
              );
            })}
          </div>
          <div className="wg-search">
            <Search size={16} aria-hidden />
            <Input
              ref={searchBox}
              type="search"
              aria-label="Find a network account"
              placeholder="Name, city or account ID"
              value={query}
              onChange={e => {
                search(e.target.value);
                setLetter('');
              }}
            />
          </div>
        </div>
        <div className="wg-caption">
          {letter && (
            <button type="button" onClick={() => setLetter('')}>
              <ArrowLeft size={16} /> All initials
            </button>
          )}
          <strong role="status">
            {label}
            {letter ? ' / ' + letter : ''} · {matches.length.toLocaleString('en-US')}{' '}
            {matches.length === 1 ? 'account' : 'accounts'}
          </strong>
          <span>
            {grouped.size
              ? 'Each dot is one account. Choose a letter to see names or a dot to open a network.'
              : 'Choose an account to explore its connections.'}
          </span>
        </div>
        {grouped.size ? (
          <div className="wg-universe" aria-label="Accounts by initial">
            {[...grouped].map(([key, items]) => (
              <Cluster
                key={key}
                letter={key}
                accounts={items}
                expand={() => {
                  setLetter(key);
                  requestAnimationFrame(() => searchBox.current?.focus());
                }}
                pick={pick}
              />
            ))}
          </div>
        ) : (
          <div className="wg-accounts">
            {matches.map(a => {
              const Icon = icons[a.kind];
              return (
                <button
                  type="button"
                  key={a.id}
                  data-kind={a.kind}
                  title={identity(a)}
                  aria-label={'Explore ' + identity(a)}
                  onClick={() => pick(a)}
                >
                  <Icon aria-hidden size={19} />
                  <span>{a.name}</span>
                  {(a.city || duplicates.has(a.name)) && (
                    <small>{duplicates.has(a.name) ? a.id.slice(-8) : a.city}</small>
                  )}
                </button>
              );
            })}
            {!matches.length && <p>No matching accounts. Try another name or account type.</p>}
          </div>
        )}
      </div>
      {chosen && (
        <div
          className="wg-detail"
          role="region"
          aria-label={chosen.name + ' network'}
          ref={panel}
          tabIndex={-1}
        >
          <div className="wg-caption">
            <button
              type="button"
              onClick={() => {
                choose(undefined);
                requestAnimationFrame(() =>
                  (last.current?.isConnected ? last.current : searchBox.current)?.focus()
                );
              }}
            >
              <ArrowLeft size={16} />
              Back to {label.toLowerCase()}
            </button>
            <strong>{identity(chosen)}</strong>
          </div>
          {children(chosen)}
        </div>
      )}
    </>
  );
}
