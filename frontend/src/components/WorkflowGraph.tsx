import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, Background, Controls, MiniMap,
  useNodesState, useEdgesState,
  type Node, type Edge, type NodeTypes, type EdgeTypes, type ReactFlowInstance,
  MarkerType, Handle, Position, BaseEdge, getBezierPath, getNodesBounds,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';
import clsx from 'clsx';
import type { Finding, Process, State, Transition } from '@/lib/types';
import { findingTitle, highestSeverity } from '@/lib/findings';

const NO_FINDINGS: Finding[] = [];
const flagColor = (severity?: string) => severity === 'error' ? '#dc2626' : severity === 'warning' ? '#b45309' : '#2563eb';

// ── Custom Node ──
function WorkflowNode({ data }: { data: { state: State; selected?: boolean; flagged?: string; findings?: Finding[]; targetPosition?: Position; sourcePosition?: Position } }) {
  const s = data.state;
  const border = s.kind === 'start' ? 'border-l-green-400' : s.kind === 'terminal' ? 'border-l-teal-400' : 'border-l-surface-400';
  const badge = s.kind === 'start' ? 'bg-green-50 text-green-700' : s.kind === 'terminal' ? 'bg-teal-50 text-teal-700' : 'bg-gray-100 text-gray-500';
  return (
    <div className={clsx(
      'relative workflow-node-pop bg-white rounded-xl border border-surface-300 shadow-card px-4 py-3 min-w-[180px] max-w-[220px] border-l-[4px] cursor-pointer transition-all duration-150',
      border,
      s.inferred && 'border-dashed',
      data.selected && 'ring-2 ring-primary-400 shadow-glow scale-[1.06] z-10',
      data.flagged === 'error' && 'ring-4 ring-red-500 shadow-lg',
      data.flagged === 'warning' && 'ring-4 ring-amber-400 shadow-lg',
      data.flagged === 'info' && 'ring-4 ring-blue-400 shadow-lg',
    )}>
      {!!data.findings?.length && <span className="absolute -top-5 left-0 rounded px-2 py-0.5 text-[9px] font-semibold text-white whitespace-nowrap"
        style={{ backgroundColor: flagColor(data.flagged) }} title={data.findings.map(f => `${findingTitle(f)}: ${f.message}`).join('\n')}>
        ⚑ {findingTitle(data.findings.find(f => f.type === 'dead_end') || data.findings.find(f => f.severity === data.flagged) || data.findings[0])}{data.findings.length > 1 ? ` +${data.findings.length - 1}` : ''}
      </span>}
      <Handle type="target" position={data.targetPosition ?? Position.Left} className="!bg-primary-400 !w-2 !h-2 !border-white !border-2" />
      <div className="flex items-center gap-2 mb-1.5">
        <span className={clsx('text-[8px] tracking-[1.5px] font-bold uppercase px-1.5 py-0.5 rounded', badge)}>
          {s.kind === 'normal' ? 'STEP' : s.kind.toUpperCase()}
        </span>
        {s.inferred && <span className="text-[8px] text-amber-500 font-medium">INFERRED</span>}
      </div>
      <p className="text-[11px] font-semibold text-ink leading-snug line-clamp-3">{s.name}</p>
      {s.actor && <p className="text-[9px] text-muted mt-1">👤 {s.actor}</p>}
      <Handle type="source" position={data.sourcePosition ?? Position.Right} className="!bg-primary-400 !w-2 !h-2 !border-white !border-2" />
    </div>
  );
}

// ── Custom Edge ──
function WorkflowEdge(props: any) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, style, markerEnd } = props;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.28 });
  return (
    <>
      <BaseEdge path={path} style={style} markerEnd={markerEnd} />
      {!!data?.findings?.length && <foreignObject x={labelX - 80} y={labelY - 38} width={160} height={22}>
        <div className="rounded px-2 py-0.5 text-[9px] text-white text-center truncate" style={{ backgroundColor: flagColor(highestSeverity(data.findings)) }}
          title={data.findings.map((f: Finding) => `${findingTitle(f)}: ${f.message}`).join('\n')}>
          ⚑ {findingTitle(data.findings.find((f: Finding) => f.severity === highestSeverity(data.findings)) || data.findings[0])}{data.findings.length > 1 ? ` +${data.findings.length - 1}` : ''}
        </div>
      </foreignObject>}
      {data?.label && (
        <foreignObject x={labelX - 60} y={labelY - 14} width={120} height={28} className="pointer-events-none">
          <div title={data.label} className="bg-white/90 backdrop-blur-sm border border-surface-300 rounded-md px-2 py-0.5 text-[9px] text-ink font-medium text-center truncate shadow-sm">
            {data.label}
          </div>
        </foreignObject>
      )}
    </>
  );
}

const nodeTypes: NodeTypes = { workflow: WorkflowNode as any };
const edgeTypes: EdgeTypes = { workflow: WorkflowEdge as any };
const FOCUS_ZOOM = 1.3;

// ── Dagre layout ──
function layout(states: State[], transitions: Transition[]) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', ranksep: 140, nodesep: 90, marginx: 60, marginy: 60 });
  g.setDefaultEdgeLabel(() => ({}));
  states.forEach(s => g.setNode(s.id, { width: 240, height: 110 }));
  transitions.forEach(t => {
    const hasLabel = Boolean(t.condition || t.label);
    g.setEdge(t.source, t.target, { width: hasLabel ? 140 : 0, height: hasLabel ? 34 : 0 });
  });
  dagre.layout(g);

  // Keep simple procedures in an alternating wave. Branches use Dagre's ordering,
  // wrapped into compact rows so sibling paths stay together without overlaps.
  const incoming = new Map(states.map(state => [state.id, 0]));
  const outgoing = new Map(states.map(state => [state.id, [] as string[]]));
  transitions.forEach(transition => {
    incoming.set(transition.target, (incoming.get(transition.target) ?? 0) + 1);
    outgoing.get(transition.source)?.push(transition.target);
  });
  const sequenceIndex = new Map(states.map((state, index) => [state.id, index]));
  const neighbors = new Map(states.map(state => [state.id, new Set<string>()]));
  transitions.forEach(({ source, target }) => {
    neighbors.get(source)?.add(target);
    neighbors.get(target)?.add(source);
  });
  const components: State[][] = [];
  const assigned = new Set<string>();
  states.forEach(state => {
    if (assigned.has(state.id)) return;
    const component: State[] = [];
    const queue = [state.id];
    while (queue.length) {
      const id = queue.shift()!;
      if (assigned.has(id)) continue;
      assigned.add(id);
      const member = states.find(item => item.id === id);
      if (member) component.push(member);
      neighbors.get(id)?.forEach(next => { if (!assigned.has(next)) queue.push(next); });
    }
    component.sort((left, right) => sequenceIndex.get(left.id)! - sequenceIndex.get(right.id)!);
    components.push(component);
  });
  const useWavyLayout = states.length >= 3 && components.length === 1 && transitions.length === states.length - 1 &&
    [...incoming.values()].every(degree => degree <= 1) && [...outgoing.values()].every(next => next.length <= 1);
  const rankedComponents = components.map(component => {
    const ranks = new Map<number, State[]>();
    component.forEach(state => {
      const rank = Math.round(g.node(state.id).x);
      ranks.set(rank, [...(ranks.get(rank) ?? []), state]);
    });
    return [...ranks.entries()].sort(([left], [right]) => left - right).map(([, group]) =>
      group.sort((left, right) => g.node(left.id).y - g.node(right.id).y));
  });
  const rankCount = rankedComponents.reduce((total, ranks) => total + ranks.length, 0) + Math.max(0, components.length - 1);
  const useWrappedRanks = !useWavyLayout && rankCount > 6;
  const useCompactLayout = useWavyLayout || useWrappedRanks;
  const columns = useCompactLayout
    ? Math.max(3, Math.round(Math.sqrt((useWavyLayout ? states.length : rankCount) * 2.2 * 275 / 250)))
    : 0;
  const positions = new Map<string, { x: number; y: number }>();
  if (useWavyLayout) {
    const component = components[0];
    const componentColumns = Math.min(columns, component.length);
      component.forEach((state, index) => {
        const localRow = Math.floor(index / componentColumns);
        const slot = index % componentColumns;
        const column = localRow % 2 === 0 ? slot : componentColumns - 1 - slot;
        const row = localRow;
        positions.set(state.id, {
          x: column * 250 + (row % 2 ? 32 : 0),
          y: row * 180 + (slot % 2 ? 95 : 0),
        });
      });
  } else if (useWrappedRanks) {
    let rankOffset = 0;
    rankedComponents.forEach(ranks => {
      ranks.forEach((group, rankIndex) => {
        const globalRank = rankOffset + rankIndex;
        const row = Math.floor(globalRank / columns);
        const slot = globalRank % columns;
        const column = row % 2 === 0 ? slot : columns - 1 - slot;
        group.forEach((state, lane) => positions.set(state.id, {
          x: column * 250 + (row % 2 ? 32 : 0),
          y: row * 230 + (slot % 2 ? 105 : 0) + lane * 120,
        }));
      });
      rankOffset += ranks.length + 1;
    });
  }
  const chainHandle = (id: string, neighbor: string | undefined, fallback: Position) => {
    if (!neighbor || !useCompactLayout) return fallback;
    const here = positions.get(id)!;
    const there = positions.get(neighbor)!;
    if (Math.abs(there.x - here.x) > Math.abs(there.y - here.y)) {
      return there.x < here.x ? Position.Left : Position.Right;
    }
    return there.y < here.y ? Position.Top : Position.Bottom;
  };

  const nodes: Node[] = states.map(s => {
    const pos = g.node(s.id);
    const previous = useCompactLayout ? transitions.find(t => t.target === s.id)?.source : undefined;
    const next = useCompactLayout ? outgoing.get(s.id)?.[0] : undefined;
    return {
      id: s.id,
      type: 'workflow',
      position: useCompactLayout ? positions.get(s.id)! : { x: pos.x - 120, y: pos.y - 55 },
      data: {
        state: s,
        targetPosition: chainHandle(s.id, previous, Position.Left),
        sourcePosition: chainHandle(s.id, next, Position.Right),
      },
    };
  });

  const edges: Edge[] = transitions.map(t => ({
    id: t.id,
    source: t.source,
    target: t.target,
    type: 'workflow',
    data: { label: t.condition || t.label || '', transition: t },
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: '#4c6165' },
    style: { stroke: '#4c6165', strokeWidth: 2 },
    animated: true,
  }));

  return { nodes, edges, componentCount: components.length };
}

// ── Main Component ──
interface Props {
  process: Process;
  onNodeClick?: (state: State) => void;
  onEdgeClick?: (transition: Transition) => void;
  className?: string;
  animate?: boolean;
  minZoom?: number;
  findings?: Finding[];
  focusRequest?: { id: string; sequence: number } | null;
}

export default function WorkflowGraph({ process, onNodeClick, onEdgeClick, className, animate = true, minZoom = 0.5, findings = NO_FINDINGS, focusRequest }: Props) {
  // API refreshes return new objects. Only a changed graph should restart playback.
  const signature = JSON.stringify(process);
  const { nodes: init, edges: initEdges, componentCount } = useMemo(
    () => layout(process.states, process.transitions),
    [signature],
  );
  const order = useMemo(() => {
    const starts = process.states.filter(s => s.kind === 'start' || !process.transitions.some(t => t.target === s.id)).map(s => s.id);
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const seed of [...starts, ...process.states.map(s => s.id)]) {
      const queue = [seed];
      while (queue.length) {
        const id = queue.shift()!;
        if (seen.has(id)) continue;
        seen.add(id); ordered.push(id);
        process.transitions.filter(t => t.source === id).forEach(t => queue.push(t.target));
      }
    }
    return ordered;
  }, [signature]);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [count, setCount] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [inspection, setInspection] = useState<{ id: string; sequence: number } | null>(null);
  const [replay, setReplay] = useState(0);
  const [flow, setFlow] = useState<ReactFlowInstance | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const playing = animate && !reducedMotion;
  const visibleCount = playing && !inspection ? Math.min(count, order.length) : order.length;
  const findingsKey = JSON.stringify(findings);
  const findingsByLocation = useMemo(() => {
    const result = new Map<string, Finding[]>();
    findings.forEach(f => { if (f.location) result.set(f.location, [...(result.get(f.location) || []), f]); });
    return result;
  }, [findingsKey]);
  const branchCount = process.states.filter(state => process.transitions.filter(t => t.source === state.id).length > 1).length;

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => { setCount(0); setPaused(false); setShowAll(false); setInspection(null); }, [signature, replay]);
  useEffect(() => {
    if (!focusRequest || ![...process.states, ...process.transitions].some(item => item.id === focusRequest.id)) return;
    setPaused(true); setInspection(focusRequest);
    canvasRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, [focusRequest, signature]);

  useEffect(() => {
    if (!playing || paused || !flow || count >= order.length) return;
    const timer = window.setTimeout(() => setCount(value => value + 1), count === 0 ? 300 : 1600);
    return () => window.clearTimeout(timer);
  }, [playing, paused, flow, count, order.length, signature, replay]);

  useEffect(() => {
    const visible = new Set(order.slice(0, visibleCount));
    const focused = order[visibleCount - 1];
    // Keep measured dimensions while changing only the finding decoration.
    setNodes(previous => init.filter(node => visible.has(node.id)).map(node => ({ ...node,
      measured: previous.find(existing => existing.id === node.id)?.measured,
      data: { ...node.data, selected: inspection ? node.id === inspection.id : playing && node.id === focused,
        findings: findingsByLocation.get(node.id), flagged: highestSeverity(findingsByLocation.get(node.id) || []) },
    })));
    const visibleEdges = initEdges.filter(edge => visible.has(edge.source) && visible.has(edge.target));
    setEdges(visibleEdges.map(edge => {
      const issues = findingsByLocation.get(edge.id) || [];
      const color = issues.length ? flagColor(highestSeverity(issues)) : inspection?.id === edge.id ? '#1f2430' : '#4c6165';
      return { ...edge, data: { ...edge.data, findings: issues }, style: { ...edge.style, stroke: color, strokeWidth: inspection?.id === edge.id ? 5 : issues.length ? 3 : 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color }, zIndex: inspection?.id === edge.id ? 10 : 0 };
    }));
    const timer = window.setTimeout(() => {
      if (!flow) return;
      const revealedNodes = flow.getNodes().filter(node => visible.has(node.id));
      const active = revealedNodes.find(node => node.id === focused);
      if (inspection) {
        const node = revealedNodes.find(item => item.id === inspection.id);
        const edge = initEdges.find(item => item.id === inspection.id);
        if (node) flow.setCenter(node.position.x + (node.measured?.width ?? 200) / 2, node.position.y + (node.measured?.height ?? 80) / 2, { zoom: FOCUS_ZOOM, duration: 0 });
        else if (edge) flow.fitView({ nodes: revealedNodes.filter(n => n.id === edge.source || n.id === edge.target), padding: 0.3, maxZoom: FOCUS_ZOOM, duration: 0 });
        return;
      }
      if (playing && !showAll && visibleCount < order.length && active && canvasRef.current) {
        const contextNodes = revealedNodes.filter(node => node.id === focused || visibleEdges.some(edge =>
          (edge.source === focused && edge.target === node.id) || (edge.target === focused && edge.source === node.id)));
        const bounds = getNodesBounds(contextNodes);
        const canvas = canvasRef.current;
        const width = active.measured?.width ?? active.width ?? 200;
        const height = active.measured?.height ?? active.height ?? 80;
        const fitZoom = Math.min((canvas.clientWidth - 64) / Math.max(1, bounds.width),
          (canvas.clientHeight - 64) / Math.max(1, bounds.height));
        flow.setCenter(active.position.x + width / 2, active.position.y + height / 2,
          { zoom: Math.min(FOCUS_ZOOM, fitZoom), duration: 450 });
      } else if (revealedNodes.length) {
        flow.fitView({ nodes: revealedNodes, padding: 0.12, duration: 0 });
      }
    }, 70);
    return () => window.clearTimeout(timer);
  }, [init, initEdges, order, visibleCount, playing, showAll, flow, setNodes, setEdges, inspection, findingsByLocation, reducedMotion]);

  const handleNodeClick = useCallback((_: unknown, node: Node) => {
    setPaused(true);
    const width = node.measured?.width ?? node.width ?? 200;
    const height = node.measured?.height ?? node.height ?? 80;
    flow?.setCenter(node.position.x + width / 2, node.position.y + height / 2,
      { zoom: FOCUS_ZOOM, duration: reducedMotion ? 0 : 350 });
    const state = process.states.find(s => s.id === node.id);
    if (state && onNodeClick) onNodeClick(state);
  }, [process, onNodeClick, flow, reducedMotion]);

  const handleEdgeClick = useCallback((_: unknown, edge: Edge) => {
    const transition = process.transitions.find(t => t.id === edge.id);
    if (transition && onEdgeClick) onEdgeClick(transition);
  }, [process, onEdgeClick]);

  if (!process.states.length) {
    return (
      <div className={clsx('flex items-center justify-center h-64 rc-card', className)}>
        <p className="text-sm text-muted italic">No workflow steps extracted</p>
      </div>
    );
  }

  return (
    <div className={clsx('rc-card overflow-hidden flex flex-col', className)} style={{ height: 540 }}>
      <div className="flex flex-wrap gap-2 items-center px-3 py-2 border-b border-surface-200">
        {!!findings.length && <span className="text-xs">⚑ Red: error · Amber: warning · Blue: evidence review/info</span>}
        <span className="text-xs text-muted mr-auto" role="status" title={componentCount > 1
          ? `This extraction contains ${componentCount} separate connected paths. An unbranched path has one next step at each point; branch points show alternate outcomes.`
          : 'An unbranched path has one next step at each point. Branch points show alternate outcomes.'}>
          {visibleCount} / {order.length} steps shown · {branchCount
            ? `${branchCount} branch point${branchCount === 1 ? '' : 's'}`
            : 'Unbranched path · one next step per step'}
          {componentCount > 1 && ` · ${componentCount} separate paths`}
        </span>
        {playing && <><button className="rc-btn-ghost text-xs" disabled={count >= order.length} onClick={() => { setInspection(null); setPaused(value => !value); }}>{paused ? 'Resume' : 'Pause'}</button>
        <button className="rc-btn-ghost text-xs" onClick={() => setReplay(value => value + 1)}>Replay</button>
        <button className="rc-btn-ghost text-xs" onClick={() => { setInspection(null); setCount(order.length); setPaused(true); setShowAll(true); }}>Show all</button></>}
      </div>
      <div ref={canvasRef} className="flex-1 min-h-0">
      <ReactFlow
        onInit={setFlow}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={minZoom}
        fitView={!playing}
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: true }}
        className="bg-surface-50"
      >
        <Background color="#c6d3c4" gap={22} size={1} />
        <Controls showInteractive={false} />
        <MiniMap
          nodeColor={node => {
            const s = (node.data as any)?.state;
            if (s?.kind === 'start') return '#7da3bb';
            if (s?.kind === 'terminal') return '#ddad95';
            return '#b0aec6';
          }}
          maskColor="rgba(241,236,234,0.72)"
        />
      </ReactFlow>
      </div>
    </div>
  );
}
