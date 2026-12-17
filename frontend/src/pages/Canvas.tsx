import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import AnalysisSelector from '@/components/AnalysisSelector';
import WorkflowGraph from '@/components/WorkflowGraph';
import ChatPanel from '@/components/ChatPanel';
import { SourceResults } from '@/components/SemanticSearch';
import type { SearchHit } from '@/lib/api';
import DetailDrawer from '@/components/DetailDrawer';
import { canvasChat } from '@/lib/api';
import type { AnalysisResponse, ChatMessage, State, Transition } from '@/lib/types';
import { useCompany } from '@/lib/workspace';
import { useSearchParams } from 'react-router-dom';
import SopAssessmentView from '@/components/SopAssessmentView';
import CanvasWorkflow from '@/components/CanvasWorkflow';
import type { SopAssessment, Visual } from '@/lib/types';

export default function Canvas() {
  const company = useCompany();
  const [params] = useSearchParams();
  const initialQuestion = params.get('question') || '';
  const [selected, setSelected] = useState<AnalysisResponse | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sources, setSources] = useState<SearchHit[]>([]);
  const [assessment, setAssessment] = useState<SopAssessment | null>(null);
  const [workflow, setWorkflow] = useState<Visual | null>(null);
  const [drawer, setDrawer] = useState<{ data: Record<string, unknown>; isEdge: boolean } | null>(null);

  const handleSend = useCallback(async (message: string) => {
    setLoading(true);
    setError('');
    setWorkflow(null);
    setSources([]);
    setAssessment(null);
    const updated = [...messages, { role: 'user' as const, content: message }];
    setMessages(updated);
    try {
      const history = messages.filter(m => !m.failed).map(m => ({ role: m.role, content: m.content })).slice(-12);
      const reply = await canvasChat(message, history, selected?.id, company || undefined);
      setSources(reply.sources || []);
      setAssessment(reply.assessment || null);
      setWorkflow(reply.visuals.find(item => item.kind === 'workflow' && item.process) || null);
      setMessages(prev => [...prev, { role: 'assistant', content: reply.answer }]);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Request failed');
      setMessages(prev => { const copy = [...prev]; copy[copy.length - 1] = { ...copy[copy.length - 1], failed: true }; return copy; });
    } finally {
      setLoading(false);
    }
  }, [messages, selected, company]);

  const names = selected ? Object.fromEntries(selected.analysis.process.states.map(s => [s.id, s.name])) : {};
  const clear = () => { setMessages([]); setSources([]); setAssessment(null); setWorkflow(null); setError(''); setDrawer(null); };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="flex flex-wrap gap-3 items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">AI Canvas</h1>
          <p className="text-sm text-muted mt-1">{company ? `Ask about ${company}’s SOPs, explore a scenario, or request improvements.` : 'Ask a question or select a saved workflow to reason from its SOP.'}</p>
        </div>
        <button onClick={clear} className="rc-btn-ghost text-xs" disabled={loading}>Clear board</button>
      </div>
      <div className="mb-4">
        <AnalysisSelector value={selected?.id ?? null} onChange={(_, row) => { setSelected(row); clear(); }}
          onClear={() => { setSelected(null); clear(); }} disabled={loading} allowNull nullLabel={company ? `All ${company} SOPs` : 'General conversation / mindmaps'} />
      </div>
      {selected && !selected.analysis.process.transitions.length && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          This analysis has no transitions. Select a workflow with transitions for process paths.
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-5">
        <ChatPanel key={initialQuestion} messages={messages} onSend={handleSend} loading={loading} error={error} initialText={initialQuestion} evidenceScoped={!!company || !!selected}
          prompts={company || selected
            ? ['Generate a workflow for a delivery that fails inspection', 'Review the SOP for gaps and suggest improvements', 'Who handles exceptions in this workflow?']
            : ['Show the workflow', 'Map the main concepts', 'Find missing paths']}
          className="lg:sticky lg:top-0 lg:h-[calc(100vh-200px)]" />
        <div className="space-y-5">
          {workflow && <CanvasWorkflow key={workflow.id} visual={workflow} />}
          <SopAssessmentView assessment={assessment} />
          {!!sources.length && <section aria-label="Cited SOP passages"><h2 className="mb-2 text-sm font-semibold">Source evidence</h2><SourceResults sources={sources} /></section>}
          {selected && !workflow && !loading && !messages.length && (
            <section aria-label="Saved workflow preview" className="space-y-2">
            <h2 className="text-sm font-semibold">Saved workflow preview</h2>
            <WorkflowGraph process={selected.analysis.process}
              onNodeClick={(s: State) => setDrawer({ data: s as any, isEdge: false })}
              onEdgeClick={(t: Transition) => setDrawer({ data: t as any, isEdge: true })} className="h-[480px]" />
            </section>
          )}
          {!selected && !messages.length && (
            <div className="rc-card p-12 text-center">
              <div className="text-5xl mb-4 text-primary-300">◇</div>
              <h2 className="text-xl font-semibold text-ink mb-2">Make your process visible.</h2>
              <p className="text-sm text-muted max-w-md mx-auto">{company ? 'Ask a question to see cited SOP passages, likely outcomes, and suggested changes here.' : 'Select a saved workflow above to ask questions grounded in its SOP.'}</p>
            </div>
          )}
        </div>
      </div>
      <DetailDrawer open={!!drawer} onClose={() => setDrawer(null)} data={drawer?.data ?? null} isEdge={drawer?.isEdge} names={names} sentences={selected?.analysis.sentences} />
    </motion.div>
  );
}
