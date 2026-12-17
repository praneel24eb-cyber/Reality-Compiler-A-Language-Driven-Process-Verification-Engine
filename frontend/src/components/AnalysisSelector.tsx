import { useState, useEffect } from 'react';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { getAnalyses } from '@/lib/api';
import type { AnalysisResponse } from '@/lib/types';
import { useLocation, useSearchParams } from 'react-router-dom';
import { companyAnalyses, useCompany, workflowTitle } from '@/lib/workspace';
import { savedTime } from '@/lib/dates';

function label(row: AnalysisResponse): string {
  const p = row.analysis.process;
  return `${workflowTitle(row)} · ${p.states.length} steps · ${savedTime(row.created_at)}`;
}

interface Props {
  value: string | null;
  onChange: (id: string, row: AnalysisResponse) => void;
  allowNull?: boolean;
  onClear?: () => void;
  disabled?: boolean;
  nullLabel?: string;
}

export default function AnalysisSelector({ value, onChange, onClear, allowNull, disabled, nullLabel = 'Select a workflow…' }: Props) {
  const company = useCompany();
  const { pathname } = useLocation();
  const requested = useSearchParams()[0].get('analysis');
  const selectionKey = JSON.stringify(['reality-selection', company, pathname]);
  const [rows, setRows] = useState<AnalysisResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    getAnalyses().then(items => {
      if (!active) return;
      items = companyAnalyses(items, company).filter(item => item.analysis.quality_status !== 'needs_review');
      setRows(items);
      const selected = items.find(item => item.id === (requested || sessionStorage.getItem(selectionKey)));
      const initial = selected || (!allowNull ? items[0] : undefined);
      if (!value && initial) onChange(initial.id, initial);
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [company, pathname, requested]);

  if (loading) return <div className="rc-skeleton h-10 w-full" />;
  if (error) return <p role="alert" className="text-sm text-red-700">Could not load workflows. Refresh the page to retry.</p>;
  if (!rows.length) return <p className="text-sm text-muted italic">No saved workflows. Analyze an SOP first.</p>;

  return (
    <div className="relative min-w-0">
      <select
        aria-label="Saved workflow"
        disabled={disabled}
        value={value ?? ''}
        onChange={e => {
          const id = e.target.value;
          const row = rows.find(r => r.id === id);
          if (row) { sessionStorage.setItem(selectionKey, id); onChange(id, row); }
          else if (allowNull) { sessionStorage.removeItem(selectionKey); onClear?.(); }
        }}
        className={clsx(
          'rc-input pr-10 appearance-none cursor-pointer truncate',
          !value && 'text-muted',
        )}
      >
        {allowNull && <option value="">{nullLabel}</option>}
        {rows.map(r => (
          <option key={r.id} value={r.id}>{label(r)}</option>
        ))}
      </select>
      <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
    </div>
  );
}
