import { BarChart3, FileText, FlaskConical, GitBranch, LayoutDashboard, Link2, PlusCircle, ScanLine, ShieldCheck, Sparkles, Upload } from 'lucide-react';

export const features = [
  { path: '/studio', title: 'SOP Studio', description: 'Upload procedures and turn source documents into connected workflows.', icon: Upload, accent: 'blue' },
  { path: '/explorer', title: 'Workflow Explorer', description: 'Follow decisions, transitions and source evidence step by step.', icon: GitBranch, accent: 'mint' },
  { path: '/verification', title: 'Verification Center', description: 'Review missing branches, unsupported assumptions and required steps.', icon: ShieldCheck, accent: 'violet' },
  { path: '/inspector', title: 'Extraction Inspector', description: 'Trace actors, conditions and inferred steps back to the procedure.', icon: ScanLine, accent: 'mint' },
  { path: '/simulation', title: 'What-If Simulation', description: 'Change a transition or remove a step and compare the outcome.', icon: FlaskConical, accent: 'violet' },
  { path: '/reports', title: 'Audit Reports', description: 'Review workflow findings and save the audit report as a PDF.', icon: FileText, accent: 'blue' },
  { path: '/canvas', title: 'AI Canvas', description: 'Ask questions and explore a workflow alongside its evidence.', icon: Sparkles, accent: 'violet' },
  { path: '/builder', title: 'Workflow Builder', description: 'Search saved workflows and work through process questions.', icon: PlusCircle, accent: 'blue' },
  { path: '/dashboard', title: 'Executive Dashboard', description: 'See the latest workflows and the distribution of findings.', icon: LayoutDashboard, accent: 'mint' },
  { path: '/evaluation', title: 'Evaluation', description: 'Run the built-in extraction benchmark and compare approaches.', icon: BarChart3, accent: 'violet' },
  { path: '/connection', title: 'Connection', description: 'Manage the app’s model connection and account.', icon: Link2, accent: 'mint' },
] as const;
