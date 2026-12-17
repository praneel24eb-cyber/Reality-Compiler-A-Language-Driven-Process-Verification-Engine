import { BookOpen, GitBranch, Lightbulb, Search } from 'lucide-react';
import type { SopAssessment } from '@/lib/types';

const sections = [
  { key: 'procedures', label: 'What the SOP says', icon: BookOpen },
  { key: 'scenario', label: 'Likely outcome in this scenario', icon: GitBranch },
  { key: 'gaps', label: 'What needs clarification', icon: Search },
  { key: 'recommendations', label: 'Suggested changes for future review', icon: Lightbulb },
] as const;

export default function SopAssessmentView({ assessment }: { assessment: SopAssessment | null }) {
  if (!assessment) return null;
  return <div className="grid gap-3" aria-label="SOP assessment">
    {sections.map(({ key, label, icon: Icon }) => !!assessment[key].length && <section key={key} className="rc-card p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Icon size={17} className="shrink-0 text-primary-700" />{label}</h2>
      <ul className="mt-3 space-y-3">
        {assessment[key].map((point, index) => <li key={index} className="text-sm leading-relaxed">
          <p>{point.text}</p>
          {!!point.citations.length && <div className="mt-1.5 flex flex-wrap gap-2">
            {[...new Set(point.citations)].map(citation => <a key={citation}
              href={'#source-' + citation.split(':')[0]}
              className="rounded bg-primary-50 px-2 py-1 text-xs font-semibold text-primary-700 underline">{citation}</a>)}
          </div>}
        </li>)}
      </ul>
    </section>)}
  </div>;
}
