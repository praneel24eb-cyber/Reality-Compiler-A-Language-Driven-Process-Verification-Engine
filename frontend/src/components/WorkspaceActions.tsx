import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { deleteWorkspace, renameWorkspace } from '@/lib/api';
import { workspaceUrl } from '@/lib/workspace';

type Action = 'rename' | 'delete';

export default function WorkspaceActions({ company, extracting }: { company: string; extracting: boolean }) {
  const [action, setAction] = useState<Action | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const deleting = action === 'delete';
  const ready = deleting ? value === company : !!value.trim() && value.trim().replace(/\s+/g, ' ') !== company;

  useEffect(() => {
    const element = dialog.current;
    if (action && element && !element.open) element.showModal();
  }, [action]);

  function open(next: Action) {
    setValue(next === 'rename' ? company : '');
    setError('');
    setAction(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!action || !ready || busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'delete') {
        await deleteWorkspace(company, value);
        navigate('/', { replace: true });
      } else {
        const renamed = await renameWorkspace(company, value);
        navigate(workspaceUrl('/workspace', renamed), { replace: true });
      }
    } catch (result) {
      const detail = (result as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'The workspace could not be updated. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="workspace-actions">
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rc-btn-ghost" disabled={extracting} onClick={() => open('rename')}><Pencil size={15} /> Rename company</button>
      <button type="button" className="rc-btn-danger" disabled={extracting} onClick={() => open('delete')}><Trash2 size={15} /> Delete workspace</button>
    </div>
    {extracting && <p className="text-xs text-muted mt-2">Workspace changes are available after SOP extraction finishes.</p>}
    {action && <dialog ref={dialog} className="workspace-dialog rc-card" aria-labelledby="workspace-action-heading"
      onCancel={event => { event.preventDefault(); if (!busy) setAction(null); }}>
      <form onSubmit={submit} className="space-y-4">
        <h2 id="workspace-action-heading" className="text-xl font-semibold">{deleting ? 'Delete workspace' : 'Rename company'}</h2>
        {deleting && <p className="text-sm text-muted break-words">Permanently delete <strong>{company}</strong> and its saved SOPs, workflows, findings, versions, and simulations. This cannot be undone.</p>}
        <label className="block text-sm font-medium">
          {deleting ? 'Type the company name to confirm' : 'New company name'}
          <input autoFocus className="rc-input mt-2" required maxLength={200} disabled={busy} value={value} onChange={event => setValue(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end flex-wrap gap-2">
          <button type="button" className="rc-btn-ghost" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
          <button type="submit" className={deleting ? 'rc-btn-danger' : 'rc-btn-primary'} disabled={!ready || busy}>
            {busy ? (deleting ? 'Deleting…' : 'Saving…') : deleting ? 'Delete permanently' : 'Save name'}
          </button>
        </div>
      </form>
    </dialog>}
  </div>;
}
