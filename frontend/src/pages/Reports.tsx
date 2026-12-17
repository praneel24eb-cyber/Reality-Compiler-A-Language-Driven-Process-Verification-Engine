import { useState } from 'react';
import { motion } from 'framer-motion';
import { FileText, Download, AlertTriangle, Info, CircleAlert } from 'lucide-react';
import AnalysisSelector from '@/components/AnalysisSelector';
import WorkflowGraph from '@/components/WorkflowGraph';
import FindingCard from '@/components/FindingCard';
import ErrorCard from '@/components/ErrorCard';
import { getReport } from '@/lib/api';
import type { AnalysisResponse, AuditReport } from '@/lib/types';
import { savedTime } from '@/lib/dates';
import { workflowTitle } from '@/lib/workspace';

export default function Reports() {
  const [focusRequest, setFocusRequest] = useState<{ id: string; sequence: number } | null>(null);
  const focusFinding = (id: string) => setFocusRequest(previous => ({ id, sequence: (previous?.sequence || 0) + 1 }));
  const [row, setRow] = useState<AnalysisResponse | null>(null);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [findingFilter, setFindingFilter] = useState<'all' | 'error' | 'warning' | 'info'>('all');

  const load = async (id: string, r: AnalysisResponse) => {
    setRow(r); setFocusRequest(null); setReport(null); setFindingFilter('all'); setLoading(true); setError('');
    try { setReport(await getReport(id)); }
    catch (e: any) { setError(e?.response?.data?.detail || e?.message || 'Failed to load report'); }
    finally { setLoading(false); }
  };

  const findings = report?.analysis.findings ?? [];
  const visibleFindings = findingFilter === 'all' ? findings : findings.filter(finding => finding.severity === findingFilter);
  const countBySeverity = (severity: 'error' | 'warning' | 'info') => findings.filter(finding => finding.severity === severity).length;

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
        <FileText className="text-primary-500" /> Audit Report Center
      </h1>
      <AnalysisSelector value={row?.id ?? null} onChange={load} disabled={loading} />

      {loading && <div className="space-y-3"><div className="rc-skeleton h-16 w-full" /><div className="rc-skeleton h-64 w-full" /></div>}
      {error && <ErrorCard message={error} />}

      {report && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
          {row && <header className="rc-card p-5 sm:p-7">
            <p className="workspace-kicker">Workflow audit</p>
            <h2 className="text-2xl font-semibold tracking-tight mt-2">{workflowTitle(row)}</h2>
            <p className="text-sm text-muted mt-2">{row.company || 'Unassigned'} · {savedTime(row.created_at)}</p>
            <p className="text-sm text-muted mt-1">{report.analysis.process.states.length} steps · {report.analysis.process.transitions.length} transitions · {findings.length} findings</p>
          </header>}
          <details className="rc-card px-4 py-3">
            <summary className="text-xs font-semibold text-muted cursor-pointer">About this report and its scope</summary>
            <p className="text-xs text-muted leading-relaxed mt-3">{report.limitations}</p>
          </details>

          {/* Original SOP */}
          <details className="rc-card">
            <summary className="px-5 py-3 text-sm font-semibold cursor-pointer hover:bg-surface-50 transition-colors">
              Original SOP / query
            </summary>
            <pre className="px-5 py-4 text-xs text-ink whitespace-pre-wrap border-t border-surface-200 bg-surface-50 max-h-64 overflow-y-auto">
              {report.analysis.source}
            </pre>
          </details>

          {/* Workflow graph */}
          <div>
            <h2 className="text-sm font-semibold mb-2">Workflow</h2>
            <WorkflowGraph key={row?.id} process={report.analysis.process} findings={report.analysis.findings} focusRequest={focusRequest} />
          </div>

          {/* Findings */}
          <section className="rc-card p-5 space-y-4" aria-labelledby="findings-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 id="findings-title" className="text-lg font-semibold">Findings</h2>
                <p className="text-sm text-muted">Review each issue, its location, and supporting source passages.</p></div>
              <span className="text-sm font-medium">{findings.length} total</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['error', 'warning', 'info'] as const).map((severity) => {
                const Icon = severity === 'error' ? CircleAlert : severity === 'warning' ? AlertTriangle : Info;
                return <div key={severity} className="rounded-xl border border-surface-200 bg-surface-50 p-2 sm:p-3 flex flex-wrap items-center gap-2">
                  <Icon size={16} className={severity === 'error' ? 'text-red-600' : severity === 'warning' ? 'text-amber-600' : 'text-blue-600'} />
                  <div><div className="text-xs uppercase tracking-wide text-muted">{severity}</div><div className="font-semibold">{countBySeverity(severity)}</div></div>
                </div>;
              })}
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Filter findings">
              {(['all', 'error', 'warning', 'info'] as const).map(filter => <button key={filter} type="button"
                aria-pressed={findingFilter === filter} onClick={() => setFindingFilter(filter)}
                className={`rounded-full border px-3 py-1.5 text-xs capitalize ${findingFilter === filter ? 'border-primary-500 bg-primary-50 text-primary-800' : 'border-surface-300 text-muted hover:bg-surface-50'}`}>
                {filter === 'all' ? `All (${findings.length})` : `${filter} (${countBySeverity(filter)})`}
              </button>)}
            </div>
            <div className="space-y-3">
              {visibleFindings.map((finding, index) => <FindingCard key={index} finding={finding} analysis={report.analysis} onFocus={focusFinding} />)}
              {!visibleFindings.length && <p className="rounded-xl bg-surface-50 p-5 text-sm text-muted">No {findingFilter === 'all' ? '' : findingFilter} findings for this workflow.</p>}
            </div>
          </section>

          {/* Methodology */}
          <div className="rc-card p-5">
            <h2 className="text-sm font-semibold mb-2">Methodology</h2>
            <p className="text-sm text-muted leading-relaxed">{report.methodology}</p>
          </div>

          {/* Print dialog supports saving a standard PDF. */}
          <button
            onClick={() => window.print()}
            className="rc-btn-primary"
          >
            <Download size={16} /> Download Audit Report as PDF
          </button>
        </motion.div>
      )}
    </motion.div>
  );
}
