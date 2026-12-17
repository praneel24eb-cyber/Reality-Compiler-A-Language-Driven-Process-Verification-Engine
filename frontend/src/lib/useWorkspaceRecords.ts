import { useCallback, useEffect, useState } from 'react';
import { getAnalyses, getDocuments, type SavedDocument } from './api';
import type { AnalysisResponse } from './types';

export function useWorkspaceRecords() {
  const [analyses, setAnalyses] = useState<AnalysisResponse[]>([]);
  const [documents, setDocuments] = useState<SavedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [failures, setFailures] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.allSettled([getAnalyses(), getDocuments()]).then(([workflows, sops]) => {
      if (!active) return;
      if (workflows.status === 'fulfilled') setAnalyses(workflows.value);
      if (sops.status === 'fulfilled') setDocuments(sops.value);
      setFailures([
        ...(workflows.status === 'rejected' ? ['workflows'] : []),
        ...(sops.status === 'rejected' ? ['SOPs'] : []),
      ]);
      setLoading(false);
    });
    return () => { active = false; };
  }, [attempt]);
  return { analyses, documents, loading, failures, retry };
}
