import type { Analysis, Finding } from '@/lib/types';
import { findingExplanation, findingTarget, findingTitle } from '@/lib/findings';
import Badge from './Badge';

export default function FindingCard({ finding: f, analysis, onFocus }: { finding: Finding; analysis: Analysis; onFocus: (id: string) => void }) {
  const target = findingTarget(f, analysis.process);
  return <article className="rc-card p-4 space-y-3">
    <div className="flex flex-wrap items-center gap-2"><Badge variant={f.severity}>{f.severity.toUpperCase()}</Badge><h3 className="font-semibold text-sm">{findingTitle(f)}</h3></div>
    <p className="text-sm font-medium">{target.node ? 'Step' : target.edge ? 'Connection' : 'Location'}: {target.label}</p>
    <p className="text-sm text-ink leading-relaxed"><strong>Why it is flagged: </strong>{findingExplanation(f, analysis)}</p>
    {(target.node || target.edge) && <button type="button" className="rc-btn-ghost text-xs" onClick={() => onFocus(f.location!)}>Show in graph</button>}
    {!!f.counterexample_path?.length && <p className="text-xs text-muted">Example route: {f.counterexample_path.map(id => analysis.process.states.find(s => s.id === id)?.name || id).join(' → ')}</p>}
    <details className="text-xs border-t border-surface-200 pt-2"><summary className="cursor-pointer font-semibold">Source evidence ({f.evidence?.length || 0}) and recorded finding</summary>
      <p className="mt-2">Recorded finding: {f.message || 'No message recorded.'}</p>
      {!f.evidence?.length && <p className="mt-2">No source passages were attached. Structural findings are based on the graph connections.</p>}
      {f.evidence?.map((id, index) => <blockquote key={`${id}-${index}`} className="mt-2 border-l-2 border-primary-300 pl-3 whitespace-pre-wrap">{id}: {analysis.sentences.find(s => s.id === id)?.text || 'This passage is missing from the saved source.'}</blockquote>)}
    </details>
  </article>;
}
