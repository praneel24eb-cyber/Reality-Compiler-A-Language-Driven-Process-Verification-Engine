import { useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight, Building2, FileText, GitBranch, Plus, ShieldCheck, X } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { Link, useNavigate } from 'react-router-dom';
import { companyInitials, companyName, companyTransitionName, workspaceUrl } from '@/lib/workspace';
import { useWorkspaceRecords } from '@/lib/useWorkspaceRecords';
import CardFan from '@/components/CardFan';

const pixelPatterns = [
  ['..kkkk...', '.kppppk..', 'kkkkkkkk.', 'kbwwwwbk.', 'kbwwwwbk.', 'kbwwwwbk.', 'kbbbbbbk.', '.kkkkkk..'],
  ['...kkk...', '...kbk...', '...kkk...', '....k....', '..kkkkk..', '..k...k..', '.kkk.kkk.', '.kbk.kpk.', '.kkk.kkk.'],
  ['....k....', '..kkpkk..', '.kpppppk.', '.kbwbwbk.', '.kbbkbbk.', '..kbbbk..', '...kbk...', '....k....'],
];
const pixelColors: Record<string, string> = { k: '#1F2430', b: '#7DA3BB', p: '#DDAD95', w: '#FAF7F4' };

function HeroHeadline() {
  const lines = ['Every company.', 'Every process.', 'One workspace.'];
  return <h1 id="company-title" aria-label={lines.join(' ')}>
    {lines.map((line, row) => <span key={line} className="hero-line" aria-hidden="true" style={{ '--row': row } as CSSProperties}>
      <svg className="hero-pixel" viewBox="0 0 9 9" shapeRendering="crispEdges" width="36" height="36" aria-hidden="true">
        {pixelPatterns[row].flatMap((pixels, y) => [...pixels].map((color, x) => pixelColors[color] &&
          <rect key={y * 9 + x} x={x} y={y} width={1} height={1} fill={pixelColors[color]} />))}
      </svg>
      {line.split(' ').map((word, index) => <span key={word} className="hero-word">
        {index > 0 && ' '}{[...word].map((letter, column) => <span key={column} className="hero-letter" style={{ '--letter': index * 6 + column } as CSSProperties}>{letter}</span>)}
      </span>)}
    </span>)}
  </h1>;
}

function CompanyCard({ company, index, workflows, findings }: { company: string; index: number; workflows?: number; findings: number }) {
  const to = workspaceUrl('/workspace', company);
  const reduced = useReducedMotion();
  return <Link viewTransition={!reduced} className={'company-card tone-' + index % 4} to={to}>
      <div className="company-card-top"><span className="company-monogram" style={reduced ? undefined : { viewTransitionName: companyTransitionName(company) }}>{companyInitials(company)}</span><ArrowUpRight size={22} className="card-arrow" /></div>
      <h3>{company}</h3>
      {workflows !== undefined && <p className="company-card-count">{workflows} {workflows === 1 ? 'workflow' : 'workflows'} <span>·</span> {findings} {findings === 1 ? 'finding' : 'findings'}</p>}
      <span className="company-card-action">Open workspace <ArrowRight size={16} /></span>
    </Link>;
}

export default function Companies() {
  const { analyses, documents, loading, failures, retry } = useWorkspaceRecords();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const navigate = useNavigate();
  const names = [...new Set([...documents.map(d => companyName(d.company)), ...analyses.map(a => companyName(a.company))])].sort((a, b) => a.localeCompare(b));

  function create(event: FormEvent) {
    event.preventDefault();
    const entered = name.trim().replace(/\s+/g, ' ');
    if (!entered) return;
    const existing = names.find(company => company.toLowerCase() === entered.toLowerCase());
    navigate(workspaceUrl(existing ? '/workspace' : '/studio', existing || entered));
  }

  return <div className="company-home">
    <section className="company-hero" aria-labelledby="company-title">
      <div className="hero-copy">
        <p className="workspace-kicker"><span /> Process intelligence</p>
        <HeroHeadline />
        <p className="hero-description">Transform business procedures into traceable, verifiable workflow intelligence.</p>
        <div className="hero-actions">
          <button className="rc-btn-primary" type="button" aria-expanded={creating} aria-controls="create-workspace" onClick={() => setCreating(value => !value)}><Plus size={17} /> Create Company Workspace</button>
          <a href="#companies" className="hero-jump">Browse companies <ArrowDown size={15} /></a>
        </div>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="hero-orbit hero-orbit-outer" /><div className="hero-orbit hero-orbit-inner" />
        <div className="hero-plate hero-plate-base"><ShieldCheck strokeWidth={1.3} /></div><div className="hero-plate hero-plate-middle"><GitBranch strokeWidth={1.3} /></div><div className="hero-plate hero-plate-top"><FileText strokeWidth={1.3} /></div>
        <span className="hero-point hero-point-one" /><span className="hero-point hero-point-two" /><span className="hero-point hero-point-three" />
      </div>
    </section>
    {creating && <form id="create-workspace" className="rc-card workspace-create" onSubmit={create}>
      <div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-semibold">Create a company workspace</h2><p className="text-sm text-muted mt-1">Add the company’s first SOP to save its workspace.</p></div><button type="button" className="icon-button" aria-label="Close company form" onClick={() => setCreating(false)}><X size={18} /></button></div>
      <div className="workspace-create-fields"><label className="block min-w-0 text-sm font-medium">Company name<input autoFocus className="rc-input mt-2" required value={name} maxLength={200} onChange={event => setName(event.target.value)} /></label><button className="rc-btn-primary" disabled={!name.trim()}>Continue <ArrowRight size={16} /></button></div>
    </form>}
    <section id="companies" className="company-collection" aria-labelledby="companies-title">
      <header className="collection-heading"><div><p className="workspace-kicker">Directory</p><h2 id="companies-title">Company workspaces</h2></div></header>
      {!!failures.length && <div className="rc-card p-4 mb-4 text-sm" role="alert">Could not load {failures.join(' and ')}. <button className="text-primary-300 underline" onClick={retry}>Retry</button></div>}
      {loading && <div role="status" className="company-grid"><span className="sr-only">Loading company workspaces</span>{[0, 1, 2].map(i => <div key={i} className="rc-skeleton h-56" />)}</div>}
      {!loading && !names.length && !failures.length && <div className="rc-card workspace-empty"><Building2 size={30} /><h3>No company workspaces yet</h3><p className="text-muted">Save your first SOP to create one.</p><button className="rc-btn-primary" onClick={() => { setCreating(true); requestAnimationFrame(() => document.getElementById('create-workspace')?.scrollIntoView({ block: 'center' })); }}><Plus size={16} /> Create Company Workspace</button></div>}
      {!loading && !!names.length && <CardFan>
        {names.map((company, index) => {
          const rows = analyses.filter(row => companyName(row.company) === company && row.analysis.quality_status !== 'needs_review');
          const findings = rows.reduce((sum, row) => sum + row.analysis.findings.length, 0);
          return <CompanyCard key={company} company={company} index={index} findings={findings} workflows={failures.includes('workflows') ? undefined : rows.length} />;
        })}
      </CardFan>}
    </section>
  </div>;
}
