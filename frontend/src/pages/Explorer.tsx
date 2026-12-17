import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import WorkflowPicker from '@/components/WorkflowPicker';
import SemanticSearch from '@/components/SemanticSearch';
import { savedTime } from '@/lib/dates';
import { motion, AnimatePresence } from 'framer-motion';
import { GitBranch, Plus, Save, Loader2, ChevronDown, Clock, RefreshCw } from 'lucide-react';
import WorkflowGraph from '@/components/WorkflowGraph';
import DetailDrawer from '@/components/DetailDrawer';
import FindingCard from '@/components/FindingCard';
import { getAnalyses, getVersions, createVersion } from '@/lib/api';
import type { AnalysisResponse, State, Transition } from '@/lib/types';
import { companyAnalyses, useCompany } from '@/lib/workspace';

export default function Explorer() {
  const workspaceCompany = useCompany();
  const [focusRequest, setFocusRequest] = useState<{ id: string; sequence: number } | null>(null);
  const focusFinding = (id: string) => setFocusRequest(previous => ({ id, sequence: (previous?.sequence || 0) + 1 }));
  const [row, setRow] = useState<AnalysisResponse | null>(null);
  const [drawer, setDrawer] = useState<{ data: Record<string, unknown>; isEdge: boolean } | null>(null);
  const [versions, setVersions] = useState<AnalysisResponse[]>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [showFindings, setShowFindings] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [workflows, setWorkflows] = useState<AnalysisResponse[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [company, setCompany] = useState('');
  const [error, setError] = useState('');
  const [reviewItems, setReviewItems] = useState<AnalysisResponse[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [params, setParams] = useSearchParams();
  const requestedId = params.get('analysis');
  const requestedCompany = params.get('company');
  const selectionKey = JSON.stringify(['reality-selection', workspaceCompany, '/explorer']);
  const choose = (selected: AnalysisResponse) => {
    sessionStorage.setItem(selectionKey, selected.id);
    setRow(selected); setCompany(selected.company || 'Unassigned');
    setParams(workspaceCompany ? { analysis: selected.id, company: workspaceCompany } : { analysis: selected.id });
  };
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const items = companyAnalyses(await getAnalyses(), workspaceCompany);
        if (!active) return;
        const published = items.filter(item => item.analysis.quality_status !== 'needs_review');
        setWorkflows(published); setReviewItems(items.filter(item => item.analysis.quality_status === 'needs_review')); setError('');
        const selected = items.find(item => item.id === (requestedId || (workspaceCompany && sessionStorage.getItem(selectionKey)))) ||
          (requestedCompany
            ? published.find(item => (item.company || 'Unassigned') === requestedCompany) || null
            : published[0] || null);
        setRow(selected); setCompany(workspaceCompany || selected?.company || 'Unassigned');
      } catch { if (active) setError('Could not load workflows. Refresh to retry.'); }
      finally { if (active) { setListLoading(false); timer = setTimeout(load, 10000); } }
    };
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [requestedId, requestedCompany, refreshKey, workspaceCompany, selectionKey]);
  useEffect(() => {
    let active = true;
    setVersions([]); setDrawer(null); setEditing(false); setReason(''); setFocusRequest(null);
    if (row) getVersions(row.id).then(items => { if (active) setVersions(items); }).catch(() => { if (active) setError('Could not load version history.'); });
    return () => { active = false; };
  }, [row?.id]);
  const companies = [...new Set([...workflows, ...reviewItems].map(item => item.company || 'Unassigned'))].sort();
  const companyWorkflows = workflows.filter(item => (item.company || 'Unassigned') === company);
  const companyReviewItems = reviewItems.filter(item => (item.company || 'Unassigned') === company);
  const documentTime = new Map<string, number>();
  for (const item of companyWorkflows) {
    const key = item.analysis.document_id || item.id;
    documentTime.set(key, Math.max(documentTime.get(key) || 0, Date.parse(item.created_at)));
  }
  companyWorkflows.sort((a, b) => {
    const groupA = a.analysis.document_id || a.id, groupB = b.analysis.document_id || b.id;
    return groupA === groupB
      ? (a.analysis.workflow_order ?? Number.MAX_SAFE_INTEGER) - (b.analysis.workflow_order ?? Number.MAX_SAFE_INTEGER)
      : (documentTime.get(groupB) || 0) - (documentTime.get(groupA) || 0);
  });

  const a = row?.analysis;
  const names = a ? Object.fromEntries(a.process.states.map(s => [s.id, s.name])) : {};

  const handleSave = async () => {
    if (!row || !reason.trim()) return;
    setSaving(true);
    try {
      const saved = await createVersion(row.id, { reason });
      choose(saved); setRefreshKey(key => key + 1);
      setReason(''); setEditing(false);
    } catch { setError('Could not save the new version.'); } finally { setSaving(false); }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3"><GitBranch className="text-primary-500" /> Workflow Explorer</h1>
        <div className="flex gap-2">
          <button onClick={() => setRefreshKey(key => key + 1)} disabled={listLoading} className="rc-btn-ghost text-xs"><RefreshCw size={14} /> Refresh workflows</button>
          {a && <button onClick={() => setEditing(!editing)} className="rc-btn-ghost text-xs"><Plus size={14} /> Edit workflow</button>}
        </div>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!!reviewItems.length && <details className="rc-card p-4"><summary className="cursor-pointer text-sm font-semibold">Items needing review ({reviewItems.length})</summary>
        <p className="text-sm text-muted mt-2">These results are kept for inspection and excluded from the workflow dropdown.</p>
        {reviewItems.map(item => <div key={item.id} className="border-t mt-3 pt-3"><button className="text-sm underline text-primary-700 text-left" onClick={() => choose(item)}>{item.company}: {item.analysis.title}</button><p className="text-xs text-muted mt-1">{item.analysis.quality_reasons?.join(' ')}</p></div>)}
      </details>}
      {row?.analysis.quality_status === 'needs_review' && <p role="status" className="rc-card p-4 text-amber-800">Needs review: {row.analysis.quality_reasons?.join(' ')}</p>}
      {listLoading ? <div className="rc-skeleton h-10 w-full" /> : workflows.length ? (
        <div className="grid gap-4 md:grid-cols-2 items-start">
          {!workspaceCompany && <WorkflowPicker label="Company" value={company} options={companies.map(name => ({ value: name, label: name }))}
            onChange={name => {
              setCompany(name);
              const first = workflows.find(item => (item.company || 'Unassigned') === name);
              if (first) choose(first);
              else { setRow(null); setParams({ company: name }); }
            }} />}
          {companyWorkflows.length ? <WorkflowPicker label="Workflow (SOP order)" value={row?.id || ''}
            options={companyWorkflows.map(item => ({ value: item.id,
              label: `${item.analysis.workflow_order ? item.analysis.workflow_order + '. ' : ''}${item.analysis.title || item.analysis.source.replace(/\s+/g, ' ').slice(0, 90)}`,
              detail: `Created ${savedTime(item.created_at)} · ${item.analysis.process.states.length} steps · ${item.analysis.process.transitions.length} transitions`,
            }))} onChange={id => { const item = workflows.find(item => item.id === id); if (item) choose(item); }} />
            : <div className="space-y-2 min-w-0"><span className="text-xs font-semibold uppercase tracking-wide text-muted">Workflow (SOP order)</span>
              <p className="rc-input text-sm text-muted">{companyReviewItems.length
                ? `No workflows are published yet. ${companyReviewItems.length} extracted result${companyReviewItems.length === 1 ? '' : 's'} need source review.`
                : 'No published workflows yet. Check SOP Input Studio for extraction progress.'}</p>
            </div>}
        </div>
      ) : <p>No saved workflows yet. Upload an SOP in the Inbox to begin.</p>}
      {!!companyReviewItems.length && <details className="rc-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">{company}: {companyWorkflows.length} published workflow{companyWorkflows.length === 1 ? '' : 's'} · {companyReviewItems.length} results awaiting review</summary>
        <p className="text-sm text-muted mt-2">These results were extracted and saved, but need source review before they can be published as workflows.</p>
        {companyReviewItems.map(item => <div key={item.id} className="border-t mt-3 pt-3">
          <button className="text-sm underline text-primary-700 text-left" onClick={() => choose(item)}>{item.analysis.title || item.analysis.source.replace(/\s+/g, ' ').slice(0, 90)}</button>
          <p className="text-xs text-muted mt-1">{item.analysis.quality_reasons?.join(' ')}</p>
        </div>)}
      </details>}
      {row && <p className="text-xs text-muted">Workflow created <time dateTime={row.created_at}>{savedTime(row.created_at)}</time></p>}
      <SemanticSearch company={company} workflowOnly onSelect={id => { const item = workflows.find(item => item.id === id); if (item) choose(item); }} />

      {a && (
        <>
          <WorkflowGraph key={row?.id} process={a.process} findings={a.findings} focusRequest={focusRequest}
            onNodeClick={(s: State) => setDrawer({ data: s as any, isEdge: false })}
            onEdgeClick={(t: Transition) => setDrawer({ data: t as any, isEdge: true })} />

          {/* Edit panel */}
          <AnimatePresence>
            {editing && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="rc-card p-5 space-y-4 overflow-hidden">
                <h3 className="text-sm font-semibold">Save a New Version</h3>
                <p className="text-xs text-muted">Saving creates a new version. Edited elements are marked as user revisions.</p>
                <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for this version…" className="rc-input" />
                <button onClick={handleSave} disabled={!reason.trim() || saving} className="rc-btn-primary text-xs">
                  {saving ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : <><Save size={14} /> Save as new version</>}
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Findings */}
          <button onClick={() => setShowFindings(!showFindings)} className="rc-btn-ghost text-xs w-full justify-between">
            Findings ({a.findings.length}) <ChevronDown size={14} className={`transition-transform ${showFindings ? 'rotate-180' : ''}`} />
          </button>
          <AnimatePresence>
            {showFindings && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="space-y-2 overflow-hidden">
                {a.findings.map((f, i) => (
                  <FindingCard key={i} finding={f} analysis={a} onFocus={focusFinding} />
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Version history */}
          <button onClick={() => setShowVersions(!showVersions)} className="rc-btn-ghost text-xs w-full justify-between">
            Version History ({versions.length}) <ChevronDown size={14} className={`transition-transform ${showVersions ? 'rotate-180' : ''}`} />
          </button>
          <AnimatePresence>
            {showVersions && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="relative pl-6 space-y-4 border-l-2 border-surface-300 ml-3">
                  {versions.map((v, i) => (
                    <div key={v.id} className="relative">
                      <div className="absolute -left-[25px] w-3 h-3 rounded-full border-2 border-primary-400 bg-white" />
                      <div className="rc-card p-3">
                        <div className="flex items-center gap-2 text-xs text-muted"><Clock size={12} />{savedTime(v.created_at)}</div>
                        <p className="text-sm mt-1">{v.analysis.revision_reason || (i === versions.length - 1 ? 'Original analysis' : 'Revision')}</p>
                        <p className="text-xs text-muted mt-1">{(v.analysis.stages || []).join(' → ') || 'Legacy single-pass'}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      <DetailDrawer open={!!drawer} onClose={() => setDrawer(null)} data={drawer?.data ?? null} isEdge={drawer?.isEdge} names={names} sentences={a?.sentences} />
    </motion.div>
  );
}
