import { useState } from 'react';
import { GitBranch } from 'lucide-react';
import WorkflowGraph from './WorkflowGraph';
import DetailDrawer from './DetailDrawer';
import type { State, Transition, Visual } from '@/lib/types';

export default function CanvasWorkflow({ visual }: { visual: Visual }) {
  const [detail, setDetail] = useState<{ element: State | Transition; isEdge: boolean } | null>(null);
  const process = visual.process;
  if (!process) return null;
  const names = Object.fromEntries(process.states.map(step => [step.id, step.name]));
  const passages = new Map<string, string>();
  for (const { details } of [...visual.nodes, ...visual.edges]) {
    const { evidence, source_passages: sourcePassages } = details ?? {};
    if (!Array.isArray(evidence) || !Array.isArray(sourcePassages)) continue;
    evidence.forEach((id, index) => {
      if (typeof id === 'string' && typeof sourcePassages[index] === 'string') passages.set(id, sourcePassages[index]);
    });
  }

  return <section className="space-y-3" aria-label="Workflow visualization">
    <header className="rc-card p-4">
      <h2 className="flex items-center gap-2 font-semibold"><GitBranch size={18} className="shrink-0 text-primary-700" />{visual.title}</h2>
      <p className="mt-1 text-sm text-muted">{visual.note}</p>
      <p className="mt-1 text-xs text-muted">Select any step or connection to inspect its citations and reasoning.</p>
    </header>
    <WorkflowGraph process={process} animate={false} minZoom={0.1}
      onNodeClick={element => setDetail({ element, isEdge: false })}
      onEdgeClick={element => setDetail({ element, isEdge: true })} />
    <DetailDrawer open={!!detail} onClose={() => setDetail(null)} data={detail?.element ?? null}
      isEdge={detail?.isEdge} names={names} sentences={[...passages].map(([id, text]) => ({ id, text }))} />
  </section>;
}
