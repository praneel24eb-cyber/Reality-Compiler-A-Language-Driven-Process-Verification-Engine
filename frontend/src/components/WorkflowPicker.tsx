import { useRef } from 'react';
import { ChevronDown } from 'lucide-react';

export default function WorkflowPicker({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string; detail?: string }[];
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const selected = options.find(option => option.value === value);
  return <div className="space-y-2 min-w-0">
    <span className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>
    <details ref={ref} className="relative" onKeyDown={event => {
      if (event.key === 'Escape' && ref.current) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node) && ref.current) ref.current.open = false;
    }}>
      <summary className="rc-input cursor-pointer flex items-center justify-between gap-3 list-none">
        <span className="min-w-0"><span className="block truncate">{selected?.label || `Select ${label.toLowerCase()}`}</span>
        {selected?.detail && <span className="block text-xs text-muted mt-1">{selected.detail}</span>}</span><ChevronDown size={18} />
      </summary>
      <div className="mt-1 max-h-72 overflow-auto rounded-lg border border-surface-300 bg-white p-1 shadow-lg" aria-label={label}>
        {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value}
          className={`block w-full rounded px-3 py-3 text-left hover:bg-primary-50 ${value === option.value ? 'bg-primary-50 text-primary-700' : ''}`}
          onClick={() => { onChange(option.value); if (ref.current) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } }}>
          <span className="block text-sm break-words">{option.label}</span>
          {option.detail && <span className="block text-xs text-muted mt-1">{option.detail}</span>}
        </button>)}
      </div>
    </details>
  </div>;
}
