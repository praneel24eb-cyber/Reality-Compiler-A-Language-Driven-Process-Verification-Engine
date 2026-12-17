import { useEffect, useRef, useState } from 'react';
import { semanticSearch, type SearchHit } from '@/lib/api';
import { Link } from 'react-router-dom';
import { workspaceUrl } from '@/lib/workspace';

export function SourceResults({ sources, onSelect }: { sources: SearchHit[]; onSelect?: (id: string) => void }) {
  return <div className="space-y-3">{sources.map((hit, index) => <article id={hit.citation ? 'source-' + hit.citation : undefined} key={(hit.analysis_id || hit.document_id) + ':' + index} className="rounded-lg border border-surface-200 p-3">
    <div className="text-sm font-semibold">{hit.citation ? hit.citation + ' · ' : ''}{hit.title}</div>
    <p className="text-xs text-muted mt-1">{hit.company} · {hit.sentence_ids.join(', ')}{hit.match === 'overview' ? ' · Sampled for overview' : hit.match === 'context' ? ' · Nearby SOP passage' : ''}</p>
    <p className="text-sm mt-2 whitespace-pre-wrap">{hit.text}</p>
    {hit.analysis_id && (onSelect ? <button className="rc-btn-ghost text-xs mt-2" onClick={() => onSelect(hit.analysis_id!)}>Open matching workflow</button>
      : <Link className="text-sm underline text-primary-700" to={workspaceUrl('/explorer', hit.company, hit.analysis_id)}>Open matching workflow</Link>)}
  </article>)}</div>;
}

export default function SemanticSearch({ company, workflowOnly = false, onSelect }: {
  company: string; workflowOnly?: boolean; onSelect?: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  useEffect(() => { requestId.current++; setResults([]); setSearched(false); setLoading(false); setError(''); }, [company]);
  useEffect(() => () => { requestId.current++; }, []);
  return <section className="rc-card p-4 space-y-3">
    <h2 className="font-semibold text-sm">Find by meaning</h2>
    <p className="text-xs text-muted">Search {company || 'a selected company'} using your own words. Results combine keyword and meaning matches with source evidence.</p>
    <form className="flex flex-wrap gap-2 sm:flex-nowrap" onSubmit={async event => {
      event.preventDefault(); if (!company || !query.trim()) return;
      const id = ++requestId.current; setLoading(true); setError('');
      try { const hits = await semanticSearch(query.trim(), company, workflowOnly); if (id === requestId.current) { setResults(hits); setSearched(true); } }
      catch (e: any) { if (id === requestId.current) { setResults([]); setError(e?.response?.data?.detail || 'Semantic search failed. Retry.'); } }
      finally { if (id === requestId.current) setLoading(false); }
    }}>
      <input className="rc-input" aria-label="Semantic query" value={query} maxLength={6000} onChange={event => setQuery(event.target.value)} placeholder="For example: what happens when delivered goods are defective?" />
      <button className="rc-btn-primary" disabled={!company || !query.trim() || loading}>{loading ? 'Searching…' : 'Search'}</button>
    </form>
    {company && query.trim() && <Link className="rc-btn-ghost text-xs" to={workspaceUrl('/canvas?question=' + encodeURIComponent(query.trim()), company)}>Ask Canvas about this</Link>}
    {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
    {searched && !results.length && !error && <p role="status" className="text-sm text-muted">No sufficiently relevant matches. Try a more specific procedure or another company.</p>}
    <SourceResults sources={results} onSelect={onSelect} />
  </section>;
}
