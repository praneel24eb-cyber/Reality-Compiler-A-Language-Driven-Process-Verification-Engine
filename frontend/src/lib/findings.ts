import type { Analysis, Finding, Process } from './types';

export function findingTitle(f: Finding): string {
  if (f.type === 'unsupported_element' && f.severity === 'info') return 'Evidence needs review';
  return ({ dead_end: 'Dead end', assumption: 'Assumption', unsupported_element: 'Unsupported element',
    unstated_actor: 'Missing actor', missing_branch: 'Missing branch', unreachable_state: 'Unreachable step',
    bypass: 'Required step bypassed', invariant_violation: 'Workflow rule violation' } as Record<string, string>)[f.type] || f.type.replace(/_/g, ' ');
}

export function findingTarget(f: Finding, process: Process) {
  const node = process.states.find(s => s.id === f.location);
  const edge = process.transitions.find(t => t.id === f.location);
  const name = (id: string) => process.states.find(s => s.id === id)?.name || id;
  return { node, edge, label: node ? node.name : edge ? `${name(edge.source)} → ${name(edge.target)}` : f.location ? `Source or unresolved location: ${f.location}` : 'Whole workflow' };
}

export function findingExplanation(f: Finding, analysis: Analysis) {
  const { node, edge, label } = findingTarget(f, analysis.process);
  const element = node || edge;
  if (f.type === 'dead_end' && node && node.kind !== 'terminal' && !analysis.process.transitions.some(t => t.source === node.id))
    return `“${label}” is not marked as an end step and has no outgoing connection. The modeled process stops here without a declared completion. Confirm the next step or whether this is an intended endpoint.`;
  if (f.type === 'assumption') return `“${label}” contains an inferred detail. Reason: ${element?.inference_reason || f.message || 'No explanation was supplied by the extractor.'} Confirm it against the SOP before relying on it.`;
  if (f.type === 'unstated_actor' && element) return element.actor
    ? `“${label}” names “${element.actor}”, but this actor is missing from the workflow’s declared actors. Confirm the responsible role and its declaration.`
    : `“${label}” has no assigned actor. The model does not say who performs this action. Check the cited SOP passage and assign the responsible role.`;
  if (f.type === 'unsupported_element' && f.severity === 'info') return `The evidence attached to “${label}” still needs a person to confirm that it supports the action and sequence. This information flag is not proof that the element is incorrect.`;
  if (f.type === 'unreachable_state') return `“${label}” cannot be reached by following connections from the declared start. Check for a missing incoming connection or a separate procedure. ${f.message}`;
  if (f.type === 'missing_branch') return `At “${label}”: ${f.message} Check the SOP for the other outcome before adding a branch.`;
  return f.message || 'No reason was recorded for this finding. Review the source before changing the workflow.';
}

export function highestSeverity(findings: Finding[]) {
  return findings.some(f => f.severity === 'error') ? 'error' : findings.some(f => f.severity === 'warning') ? 'warning' : findings.length ? 'info' : undefined;
}
