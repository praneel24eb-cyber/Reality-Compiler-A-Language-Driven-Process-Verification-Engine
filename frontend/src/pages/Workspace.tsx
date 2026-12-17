import { useEffect } from 'react';
import { ArrowRight, ArrowUpRight, FileText, GitBranch, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { features } from '@/lib/features';
import { companyAnalyses, companyInitials, companyName, companyTransitionName, useCompany, workflowTitle, workspaceUrl } from '@/lib/workspace';
import { useWorkspaceRecords } from '@/lib/useWorkspaceRecords';
import { savedTime } from '@/lib/dates';
import CardFan from '@/components/CardFan';
import WorkspaceActions from '@/components/WorkspaceActions';

export default function Workspace() {
  const company = useCompany();
  const reduced = useReducedMotion();
  const { analyses, documents, loading, failures, retry } = useWorkspaceRecords();
  const companyWorkflows = companyAnalyses(analyses, company);
  const workflows = companyWorkflows.filter(item => item.analysis.quality_status !== 'needs_review');
  const sops = documents.filter(item => companyName(item.company) === company);
  const extracting = sops.some(document => document.status === 'pending' || document.status === 'analyzing');
  const findings = workflows.reduce((total, item) => total + item.analysis.findings.length, 0);
  useEffect(() => {
    if (!extracting || loading) return;
    const timer = window.setTimeout(retry, 5000);
    return () => window.clearTimeout(timer);
  }, [extracting, loading, retry]);

  if (!company) return <section className="rc-card workspace-empty"><h1>Choose a company</h1><Link className="rc-btn-primary" to="/">All Companies <ArrowRight size={16} /></Link></section>;

  return <div className="workspace-page">
    <header className="workspace-heading">
      <div className="workspace-identity"><span className="company-monogram" style={reduced ? undefined : { viewTransitionName: companyTransitionName(company) }}>{companyInitials(company)}</span><div><p className="workspace-kicker">Company workspace</p><h1>Welcome to {company}</h1><p className="text-muted">Your intelligent process workspace.</p></div></div>
      <div className="workspace-stats" aria-label="Workspace overview" aria-busy={loading}>
        {([{ label: 'Saved SOPs', count: sops.length, icon: FileText, resource: 'SOPs' }, { label: 'Workflows', count: workflows.length, icon: GitBranch, resource: 'workflows' }, { label: 'Findings', count: findings, icon: ShieldCheck, resource: 'workflows' }]).map(({ label, count, icon: Icon, resource }) => <div key={label}><Icon size={17} /><span>{label}</span><strong>{loading || failures.includes(resource) ? '—' : count}</strong></div>)}
      </div>
      {!loading && !!(companyWorkflows.length || sops.length) && <WorkspaceActions company={company} extracting={extracting} />}
    </header>
    {!!failures.length && <div className="rc-card p-4 text-sm" role="alert">Could not load {failures.join(' and ')}. <button className="text-primary-300 underline" onClick={retry}>Retry</button></div>}
    <section aria-labelledby="feature-title">
      <header className="collection-heading"><div><p className="workspace-kicker">Tools</p><h2 id="feature-title">Explore your workspace</h2></div></header>
      <CardFan compact>{features.map(({ path, title, description, icon: Icon, accent }) =>
          <Link key={path} viewTransition={!reduced} className={'feature-card accent-' + accent} to={workspaceUrl(path, company)}>
            <div className="feature-card-top"><span className="feature-icon"><Icon size={24} strokeWidth={1.7} /></span><ArrowUpRight className="card-arrow" size={20} /></div>
            <div><h3>{title}</h3><p>{description}</p></div>
          </Link>)}</CardFan>
    </section>
    <section className="rc-card activity-panel" aria-labelledby="activity-title">
      <h2 id="activity-title">Recent workflows</h2>
      {loading ? <p role="status" className="text-muted text-sm">Loading recent workflows…</p> : failures.includes('workflows') ? <p className="text-muted text-sm">Recent workflows are unavailable.</p> : !workflows.length ? <p className="text-muted text-sm">Save an SOP to see workflow activity here.</p>
        : [...workflows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 5).map(item => <Link key={item.id} className="activity-row" to={workspaceUrl('/explorer', company, item.id)}><GitBranch size={17} /><div><strong>{workflowTitle(item)}</strong><span>{savedTime(item.created_at)}</span></div><ArrowRight size={17} /></Link>)}
    </section>
  </div>;
}
