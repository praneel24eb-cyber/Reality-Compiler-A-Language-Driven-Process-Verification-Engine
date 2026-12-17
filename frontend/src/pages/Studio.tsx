import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Upload } from 'lucide-react';
import { getDocuments, uploadDocument, retryDocument, type SavedDocument } from '@/lib/api';
import { savedTime } from '@/lib/dates';
import { companyName, useCompany, workspaceUrl } from '@/lib/workspace';

export default function Studio() {
  const workspaceCompany = useCompany();
  const [enteredCompany, setCompany] = useState('');
  const company = workspaceCompany || enteredCompany;
  const [source, setSource] = useState('');
  const [documents, setDocuments] = useState<SavedDocument[]>([]);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try { const items = await getDocuments(); if (active) setDocuments(items.filter(item => !workspaceCompany || companyName(item.company) === workspaceCompany)); }
      catch { if (active) setError('Could not load saved SOPs. Check the backend connection.'); }
      finally { if (active) { setLoading(false); timer = setTimeout(refresh, 3000); } }
    };
    refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [workspaceCompany]);
  const upload = async (file: File) => {
    if (busy.current) return;
    if (!/\.(pdf|txt)$/i.test(file.name)) { setError('Choose a PDF or UTF-8 text file.'); return; }
    if (file.size > 25_000_000) { setError('File exceeds 25 MB.'); return; }
    setPendingFile(file);
    setError('');
    if (!company.trim()) return;
    busy.current = true; setUploading(true); setError('');
    try {
      const document = await uploadDocument(file, company.trim());
      setDocuments(items => [document, ...items.filter(item => item.id !== document.id)]);
      setPendingFile(null);
    } catch (e: any) { setError(e?.response?.data?.detail || e.message || 'Upload failed.'); }
    finally { busy.current = false; setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const retry = async (id: string) => {
    try { const document = await retryDocument(id); setDocuments(items => items.map(item => item.id === id ? document : item)); }
    catch (e: any) { setError(e?.response?.data?.detail || 'Could not retry analysis.'); }
  };
  return <div className="space-y-6">
    <header className="rc-card p-5 sm:p-7"><p className="workspace-kicker">Procedures</p><h1 className="text-3xl font-bold mt-2">SOP Studio</h1>
    <p className="text-sm text-muted mt-2">Upload a document or paste a procedure to save the source and extract workflows.</p></header>
    {!workspaceCompany && <label className="block space-y-2"><span className="text-sm font-semibold">Company</span>
      <input className="rc-input" list="sop-companies" value={company} maxLength={200} onChange={e => setCompany(e.target.value)} placeholder="Enter or select a company" disabled={uploading} />
      <datalist id="sop-companies">{[...new Set(documents.map(item => item.company))].sort().map(name => <option key={name} value={name} />)}</datalist>
    </label>}
    <div className="studio-grid">
    <section className="rc-card p-5 space-y-3" aria-labelledby="source-draft">
      <div className="studio-toolbar"><h2 id="source-draft" className="flex items-center gap-2 font-semibold"><FileText size={17} /> Procedure text</h2><span className="text-xs text-muted">{source.length.toLocaleString()} / 1,000,000 characters</span></div>
      <textarea className="rc-input min-h-56 resize-y leading-relaxed" aria-label="Procedure text" placeholder="Paste your standard operating procedure here…" value={source} maxLength={1000000} onChange={e => setSource(e.target.value)} />
      <button className="rc-btn-primary" disabled={uploading || !company.trim() || !source.trim()} onClick={() => upload(new File([source], 'Pasted SOP.txt', { type: 'text/plain' }))}>{uploading ? 'Saving…' : 'Save and analyze SOP'}</button>
    </section>
    <div className="rc-card border-2 border-dashed studio-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); }}>
      <Upload className="text-primary-300" size={24} /><h2 className="font-semibold">Upload source document</h2>
      <button className="rc-btn-primary" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? 'Saving upload…' : pendingFile ? 'Choose another SOP file' : 'Choose SOP file'}</button>
      {!company.trim() && !pendingFile && <p className="text-sm text-muted mt-3">You can choose a file now. Enter its company above before starting extraction.</p>}
      {pendingFile && !uploading && <div className="mt-4 space-y-3" aria-live="polite">
        <p className="text-sm font-semibold break-words">Selected: {pendingFile.name}</p>
        {!company.trim() && <p className="text-sm text-amber-700">File selected. Enter the company name above, then click Upload and extract.</p>}
        <button className="rc-btn-primary" disabled={!company.trim()} onClick={() => upload(pendingFile)}>Upload and extract</button>
        <button className="rc-btn-ghost ml-2" onClick={() => { setPendingFile(null); setError(''); }}>Cancel selection</button>
      </div>}
      <p className="text-xs text-muted mt-3">PDF or UTF-8 text · up to 25 MB · 1,000,000 characters · up to 100 PDF pages</p>
      <p className="text-xs text-muted mt-1">Text PDFs of 29–30 pages are supported. Scanned PDFs require OCR before upload.</p>
      <input ref={fileRef} type="file" accept=".pdf,.txt" hidden onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }} />
    </div></div>
    {error && <p role="alert" className="rc-card p-4 text-red-700">{error}</p>}
    <h2 className="text-xl font-semibold">Saved SOPs</h2>
    {loading ? <p className="text-sm text-muted" role="status">Loading saved SOPs…</p> : !documents.length && <p className="text-sm text-muted">Uploaded SOPs will appear here.</p>}
    {documents.map(document => <article key={document.id} className="rc-card p-4 space-y-2">
      <h3 className="font-semibold break-words">{document.filename}</h3>
      <p className="text-sm text-muted">{document.company} · Uploaded {savedTime(document.created_at)}</p>
      <p className="text-sm" role="status">{document.status === 'pending' || document.status === 'analyzing' ? (document.progress?.message || 'Finding workflows… You can leave this page; processing continues.') : document.status === 'completed' ? document.progress?.message || 'Workflow saved' : document.error}</p>
      {document.model && <p className="text-xs text-muted">Model: {document.model}{document.progress?.duration_seconds != null ? ` · Last extraction run: ${document.progress.duration_seconds}s` : ''}</p>}
      {!!document.progress?.excluded?.length && <details className="text-sm"><summary className="cursor-pointer">Source sections needing review ({document.progress.excluded.length})</summary>{document.progress.excluded.map(item => <p key={item.title} className="mt-2">{item.title}: {item.reason}</p>)}</details>}
      {!!document.workflows?.length && <div className="flex flex-col gap-2">{document.workflows.map(workflow => <div key={workflow.id} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link className="text-primary-700 underline" to={workspaceUrl('/explorer', companyName(document.company), workflow.id)}>{workflow.order}. {workflow.title}</Link>
        <Link className="text-muted underline" to={workspaceUrl('/inspector', companyName(document.company), workflow.id)}>Source passages</Link>
      </div>)}</div>}
      {!!document.review_items?.length && <details className="text-sm"><summary className="cursor-pointer">Extracted items needing review ({document.review_items.length})</summary>{document.review_items.map(item => <p key={item.id} className="mt-2"><Link className="underline" to={workspaceUrl('/explorer', companyName(document.company), item.id)}>{item.title}</Link>: {item.reasons.join(' ')}</p>)}</details>}
      <div className="flex gap-3 flex-wrap">
        <a className="rc-btn-ghost text-xs" href={'/api/documents/' + document.id + '/download'}>Download original SOP</a>
        {document.analysis_id && !document.workflows?.length && <Link className="rc-btn-primary text-xs" to={workspaceUrl('/explorer', companyName(document.company), document.analysis_id)}>Open workflow</Link>}
        {document.status === 'failed' && <button className="rc-btn-ghost text-xs" onClick={() => retry(document.id)}>Retry extraction</button>}
        {document.status === 'completed' && !document.workflows?.length && <button className="rc-btn-primary text-xs" onClick={() => retry(document.id)}>Extract all workflows</button>}
      </div>
    </article>)}
  </div>;
}
