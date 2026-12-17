import { useSearchParams } from 'react-router-dom';
import type { AnalysisResponse } from './types';

export function useCompany() {
  return useSearchParams()[0].get('company') || '';
}

export function companyName(name?: string | null) {
  return name?.trim() || 'Unassigned';
}

export function companyAnalyses(rows: AnalysisResponse[], company: string) {
  return company ? rows.filter(row => companyName(row.company) === company) : rows;
}

export function workspaceUrl(path: string, company: string, analysis?: string) {
  const [pathname, search] = path.split('?');
  const params = new URLSearchParams(search);
  if (company) params.set('company', company);
  if (analysis) params.set('analysis', analysis);
  return params.size ? pathname + '?' + params.toString() : pathname;
}

export function workflowTitle(row: AnalysisResponse) {
  return row.analysis.title || row.analysis.source.replace(/\s+/g, ' ').trim().slice(0, 90) || 'Untitled workflow';
}

export function companyInitials(name: string) {
  const words = name.split(/\s+/);
  return (words.length === 1 ? name.slice(0, 3) : words.slice(0, 3).map(word => word[0]).join('')).toUpperCase();
}

export function companyTransitionName(name: string) {
  return 'company-' + Array.from(name, character => character.codePointAt(0)!.toString(16)).join('-');
}
