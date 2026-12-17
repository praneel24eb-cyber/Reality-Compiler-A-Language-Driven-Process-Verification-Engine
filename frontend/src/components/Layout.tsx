import { useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ArrowLeft, ChevronRight, Layers3, Link2 } from 'lucide-react';
import { features } from '@/lib/features';
import { useCompany, workspaceUrl } from '@/lib/workspace';

export default function Layout() {
  const company = useCompany();
  const { pathname } = useLocation();
  const feature = features.find(item => item.path === pathname);
  const workspace = pathname === '/workspace';

  useEffect(() => { window.scrollTo(0, 0); }, [pathname, company]);

  return <MotionConfig reducedMotion="user">
    <div className="app-shell">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <header className="app-header">
        <div className="app-header-inner">
          <Link className="app-brand" to="/"><span className="brand-mark"><Layers3 size={20} strokeWidth={1.8} /></span> <span>Reality <strong>Compiler</strong></span></Link>
          <nav className="app-header-nav" aria-label="Main navigation">
            <Link to="/" aria-current={pathname === '/' ? 'page' : undefined}>Companies</Link>
            <Link to={workspaceUrl('/connection', company)} aria-current={pathname === '/connection' ? 'page' : undefined}><Link2 size={16} /> <span>Connection</span></Link>
          </nav>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className={'app-content' + (feature ? ' feature-content' : '')}>
        {(workspace || feature) && <nav className="app-breadcrumbs" aria-label="Breadcrumb">
          <Link to="/"><ArrowLeft size={15} /> All Companies</Link>
          {(company || feature) && <ChevronRight size={13} aria-hidden="true" />}
          {company && (workspace ? <span aria-current="page">{company}</span> : <Link aria-label={'Back to ' + company + ' workspace'} to={workspaceUrl('/workspace', company)}>{company}</Link>)}
          {company && feature && <ChevronRight size={13} aria-hidden="true" />}
          {feature && <span aria-current="page">{feature.title}</span>}
        </nav>}
        <div key={company} className={feature ? 'feature-page' : undefined}><Outlet /></div>
      </main>
      <footer className="app-footer"><Layers3 size={16} /><span>Reality Compiler</span></footer>
    </div>
  </MotionConfig>;
}
