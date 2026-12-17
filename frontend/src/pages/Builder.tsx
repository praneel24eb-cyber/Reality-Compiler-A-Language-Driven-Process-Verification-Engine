import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, FileSearch, MessageSquareText } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import AnalysisSelector from '@/components/AnalysisSelector';
import WorkflowGraph from '@/components/WorkflowGraph';
import ChatPanel from '@/components/ChatPanel';
import SemanticSearch, { SourceResults } from '@/components/SemanticSearch';
import type { SearchHit } from '@/lib/api';
import Badge from '@/components/Badge';
import SopAssessmentView from '@/components/SopAssessmentView';
import CanvasWorkflow from '@/components/CanvasWorkflow';
import { canvasChat, getAnalyses } from '@/lib/api';
import type { AnalysisResponse, ChatMessage, SopAssessment, Visual } from '@/lib/types';
import { companyAnalyses, companyName, useCompany, workspaceUrl } from '@/lib/workspace';

export default function Builder() {
  const company = useCompany();
  const [analyses, setAnalyses] = useState<AnalysisResponse[]>([]);
  const [row, setRow] = useState<AnalysisResponse | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sources, setSources] = useState<SearchHit[]>([]);
  const [assessment, setAssessment] = useState<SopAssessment | null>(null);
  const [workflow, setWorkflow] = useState<Visual | null>(null);
  const nav = useNavigate();

  useEffect(() => {
    getAnalyses().then(items => {
      items = companyAnalyses(items, company).filter(item => item.analysis.quality_status !== 'needs_review');
      setAnalyses(items);
    }).catch(e => setError(e?.response?.data?.detail || e?.message || 'Could not load saved SOPs.'));
  }, [company]);

  const selectAnalysis = (_id: string, selected: AnalysisResponse) => {
    setRow(selected);
    setMessages([]);
    setSources([]);
    setAssessment(null);
    setWorkflow(null);
    setError('');
  };

  const askCompiler = async (query: string) => {
    if (!row) return;
    setLoading(true);
    setError('');
    setWorkflow(null);
    try {
      const history = messages.slice(-12).map(m => ({ role: m.role, content: m.content }));
      const reply = await canvasChat(query, history, row.id);
      setSources(reply.sources || []);
      setAssessment(reply.assessment || null);
      setWorkflow(reply.visuals.find(item => item.kind === 'workflow' && item.process) || null);
      setMessages(previous => [
        ...previous,
        { role: 'user', content: query },
        { role: 'assistant', content: reply.answer },
      ]);
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'The compiler could not answer this query.');
    } finally {
      setLoading(false);
    }
  };

  const findings = row?.analysis.findings.filter(f => f.severity !== 'info') ?? [];

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
        <MessageSquareText className="text-primary-500" /> Workflow Builder
      </h1>
      <p className="text-sm text-muted">Ask the compiler in your own words. It checks the selected company SOP, shows its workflow, and flags structural gaps.</p>

      <div className="rc-card p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold"><FileSearch size={17} className="text-primary-500" /> Company SOP</div>
        {analyses.length ? (
          <AnalysisSelector value={row?.id ?? null} disabled={loading} onChange={selectAnalysis} />
        ) : (
          <div className="text-sm text-muted">No saved SOPs yet. Upload one in SOP Input Studio first.</div>
        )}
        {row && <p className="text-xs text-muted line-clamp-2">{row.analysis.source.slice(0, 360)}</p>}
        {!analyses.length && <button onClick={() => nav(workspaceUrl('/studio', company))} className="rc-btn-primary text-xs">Open SOP Studio <ArrowRight size={14} /></button>}
        {!row && error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>

      {row && (
        <>
          <ChatPanel messages={messages} onSend={askCompiler} loading={loading} error={error} maxLength={6000} evidenceScoped />
          {workflow && <CanvasWorkflow key={workflow.id} visual={workflow} />}
          <SopAssessmentView assessment={assessment} />
          <SourceResults sources={sources} />
          <SemanticSearch company={row.company || 'Unassigned'} onSelect={id => { const item = analyses.find(item => item.id === id); if (item) selectAnalysis(id, item); }} />
          <div className="rc-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Saved workflow from this SOP</h2>
              <p className="text-xs text-muted mt-1">The graph and structural findings are computed from the selected saved analysis.</p>
            </div>
            <button onClick={() => nav(workspaceUrl('/explorer', company || companyName(row.company), row.id))} className="rc-btn-ghost text-xs">Inspect evidence <ArrowRight size={14} /></button>
          </div>
          <WorkflowGraph process={row.analysis.process} />
          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Structural and review findings ({findings.length})</h2>
            {findings.length ? findings.map(f => (
              <div key={f.severity + f.type + f.message} className="rc-card p-3 flex items-start gap-3">
                <Badge variant={f.severity}>{f.severity.toUpperCase()}</Badge>
                <div>
                  <p className="text-sm">{f.message}</p>
                  {f.counterexample_path?.length ? <p className="text-xs text-muted mt-1">Path: {f.counterexample_path.join(' → ')}</p> : null}
                </div>
              </div>
            )) : <p className="text-sm text-muted">No structural findings were reported for this saved analysis.</p>}
          </section>
        </>
      )}
    </motion.div>
  );
}
