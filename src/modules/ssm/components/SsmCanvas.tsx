import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, ZoomBehavior } from 'd3-zoom';
import {
  Maximize2,
  ZoomIn,
  ZoomOut,
  Flame,
  Sparkles,
  Plus,
  Trash2,
  X,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import {
  SsmActionType,
  SsmAutoDetectedOpportunity,
  SsmKaizenItem,
  SsmKaizenStatus,
  SsmStateData,
  SsmStep,
  SsmWasteCategory,
} from '../../../types/ssm';
import {
  autoDetectSsmOpportunities,
  calculateSsmMetrics,
  formatMinutesSmart,
  roundSsm,
} from '../calculations';

interface SsmCanvasProps {
  state: SsmStateData;
  onUpdateState?: (next: SsmStateData) => void;
  readOnly?: boolean;
  canvasSvgId?: string;
  compactHeight?: boolean;
  stateLabel?: string;
}

const LANE_HEADER_W = 228;
const STEP_W = 228;
const STEP_H = 154;
const STEP_GAP_X = 96;
const LANE_H = 224;
const TOP_HEADER_H = 74;
const LADDER_H = 228;
const SHEET_PAD = 24;

const WASTE_CATEGORIES: SsmWasteCategory[] = [
  'Waiting',
  'Defects_Rework',
  'Overprocessing',
  'Handoffs',
  'Backlog',
  'Motion_Clicks',
  'Overproduction',
  'Unused_Talent',
];

const ACTION_TYPES: SsmActionType[] = [
  'Eliminate',
  'Combine',
  'Automate',
  'Standardize',
  'Rebalance',
];

function getValueClassColors(vc: SsmStep['valueClass']) {
  if (vc === 'VA') {
    return { bar: '#059669', bg: '#ECFDF5', text: '#047857', label: 'VA' };
  }
  if (vc === 'BNVA') {
    return { bar: '#D97706', bg: '#FFFBEB', text: '#B45309', label: 'BNVA' };
  }
  return { bar: '#DC2626', bg: '#FEF2F2', text: '#B91C1C', label: 'NVA' };
}

function getStepTypeBadge(st: SsmStep['stepType']) {
  switch (st) {
    case 'approval':
      return { glyph: '✓', label: 'APPROVAL', stroke: '#7C3AED', dash: undefined };
    case 'decision':
      return { glyph: '◆', label: 'DECISION', stroke: '#0284C7', dash: undefined };
    case 'automated':
      return { glyph: '⚙', label: 'AUTOMATED', stroke: '#0D9488', dash: undefined };
    case 'external_wait':
      return { glyph: '⧗', label: 'EXT. WAIT', stroke: '#64748B', dash: '6 3' };
    default:
      return { glyph: '▪', label: 'TASK', stroke: '#0F172A', dash: undefined };
  }
}

function getStarburstPoints(cx: number, cy: number, outerR: number, innerR: number, spikes = 12): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI * i) / spikes - Math.PI / 2;
    pts.push(`${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}

function truncateText(text: string, max: number): string {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const SsmCanvas: React.FC<SsmCanvasProps> = ({
  state,
  onUpdateState,
  readOnly = false,
  canvasSvgId = 'ssm-swimlane-svg',
  compactHeight = false,
  stateLabel,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [transform, setTransform] = useState({ x: 16, y: 16, k: 0.75 });
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [showAutoDetect, setShowAutoDetect] = useState<boolean>(false);

  // New Kaizen form state inside inspector
  const [kzWaste, setKzWaste] = useState<SsmWasteCategory>('Waiting');
  const [kzAction, setKzAction] = useState<SsmActionType>('Automate');
  const [kzProblem, setKzProblem] = useState('');
  const [kzCountermeasure, setKzCountermeasure] = useState('');
  const [kzOwner, setKzOwner] = useState('');
  const [kzTargetDate, setKzTargetDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });

  const metrics = useMemo(() => calculateSsmMetrics(state), [state]);
  const opportunities = useMemo(() => autoDetectSsmOpportunities(state), [state]);

  const activeSteps = useMemo(
    () =>
      [...state.steps]
        .filter((s) => !s.eliminated)
        .sort((a, b) => a.stepOrder - b.stepOrder),
    [state.steps]
  );

  const sysById = useMemo(
    () => new Map(state.systems.map((s) => [s.systemId, s])),
    [state.systems]
  );

  // Compute deterministic Swimlane & Step coordinates
  const layout = useMemo(() => {
    const roles = state.roles.length > 0 ? state.roles : [];
    const roleIndexMap = new Map(roles.map((r, idx) => [r.roleId, idx]));

    // Assign horizontal columns so parallel branches stack neatly in the same column
    const colByStep = new Map<string, number>();
    const parallelTargets = new Set<string>();
    const parallelParent = new Map<string, string>();
    state.handoffs.forEach((h) => {
      if (h.flowType === 'parallel') {
        parallelTargets.add(h.toStepId);
        parallelParent.set(h.toStepId, h.fromStepId);
      }
    });

    let nextCol = 0;
    const parentColAssigned = new Map<string, number>();
    activeSteps.forEach((step) => {
      if (parallelTargets.has(step.stepId)) {
        const parentId = parallelParent.get(step.stepId)!;
        if (parentColAssigned.has(parentId)) {
          colByStep.set(step.stepId, parentColAssigned.get(parentId)!);
          return;
        }
        parentColAssigned.set(parentId, nextCol);
      }
      colByStep.set(step.stepId, nextCol);
      nextCol += 1;
    });

    const totalCols = Math.max(1, nextCol);
    const lanesTop = SHEET_PAD + TOP_HEADER_H;
    const lanesHeight = Math.max(1, roles.length) * LANE_H;
    const ladderTop = lanesTop + lanesHeight + 20;

    const minContentW =
      SHEET_PAD * 2 + LANE_HEADER_W + 48 + totalCols * STEP_W + Math.max(0, totalCols - 1) * STEP_GAP_X + 40;
    const canvasW = Math.max(1380, minContentW);
    const canvasH = ladderTop + LADDER_H + SHEET_PAD;

    const stepCoords = new Map<
      string,
      { x: number; y: number; cx: number; cy: number; col: number; laneIdx: number }
    >();

    // Track lane collisions in same column (rare, offset vertically if needed)
    const cellCounts = new Map<string, number>();
    activeSteps.forEach((step) => {
      const col = colByStep.get(step.stepId) ?? 0;
      const laneIdx = roleIndexMap.get(step.roleId) ?? 0;
      const cellKey = `${col}:${laneIdx}`;
      const countInCell = cellCounts.get(cellKey) || 0;
      cellCounts.set(cellKey, countInCell + 1);

      const x = SHEET_PAD + LANE_HEADER_W + 44 + col * (STEP_W + STEP_GAP_X) + countInCell * 24;
      const y = lanesTop + laneIdx * LANE_H + Math.round((LANE_H - STEP_H) / 2);
      stepCoords.set(step.stepId, {
        x,
        y,
        cx: x + STEP_W / 2,
        cy: y + STEP_H / 2,
        col,
        laneIdx,
      });
    });

    return {
      canvasW,
      canvasH,
      lanesTop,
      lanesHeight,
      ladderTop,
      totalCols,
      stepCoords,
    };
  }, [state.roles, state.handoffs, activeSteps]);

  const applyFitToScreen = useCallback(() => {
    if (!svgRef.current || !viewportRef.current || !zoomRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const vw = Math.max(320, rect.width);
    const vh = Math.max(240, rect.height);
    const pad = 16;
    const k = Math.min(
      1.08,
      Math.max(0.22, Math.min((vw - pad * 2) / layout.canvasW, (vh - pad * 2) / layout.canvasH))
    );
    const tx = (vw - layout.canvasW * k) / 2;
    const ty = Math.max(10, (vh - layout.canvasH * k) / 2);
    select(svgRef.current).call(zoomRef.current.transform, zoomIdentity.translate(tx, ty).scale(k));
  }, [layout.canvasW, layout.canvasH]);

  const handleStepZoom = useCallback((factor: number) => {
    if (!svgRef.current || !zoomRef.current) return;
    select(svgRef.current).call(zoomRef.current.scaleBy, factor);
  }, []);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = select(svgRef.current);
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.18, 2.5])
      .on('zoom', (event) => {
        setTransform({
          x: event.transform.x,
          y: event.transform.y,
          k: event.transform.k,
        });
      });
    zoomRef.current = behavior;
    svg.call(behavior);
    const timer = window.setTimeout(() => applyFitToScreen(), 40);
    return () => {
      window.clearTimeout(timer);
      svg.on('.zoom', null);
    };
  }, [applyFitToScreen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleStepZoom(1.18);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleStepZoom(0.84);
      } else if (e.key === '0' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        applyFitToScreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStepZoom, applyFitToScreen]);

  const selectedStep = useMemo(
    () => activeSteps.find((s) => s.stepId === selectedStepId) || null,
    [activeSteps, selectedStepId]
  );

  const selectedStepKaizens = useMemo(
    () => state.kaizenLog.filter((k) => k.linkedStepId === selectedStepId),
    [state.kaizenLog, selectedStepId]
  );

  const handleAddKaizen = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStep || !onUpdateState || !kzProblem.trim()) return;
    const nextNum =
      state.kaizenLog.reduce((max, k) => {
        const m = /^K(\d+)$/i.exec(k.kaizenId);
        return m ? Math.max(max, Number(m[1])) : max;
      }, 0) + 1;

    const newItem: SsmKaizenItem = {
      kaizenId: `K${nextNum}`,
      linkedStepId: selectedStep.stepId,
      wasteCategory: kzWaste,
      problemSummary: kzProblem.trim(),
      countermeasure: kzCountermeasure.trim() || 'Streamline process and eliminate wait.',
      actionType: kzAction,
      owner: kzOwner.trim() || 'Process Owner',
      targetDate: kzTargetDate,
      status: 'open',
    };
    onUpdateState({
      ...state,
      kaizenLog: [...state.kaizenLog, newItem],
    });
    setKzProblem('');
    setKzCountermeasure('');
  };

  const handlePinOpportunity = (opp: SsmAutoDetectedOpportunity) => {
    if (!onUpdateState) return;
    const nextNum =
      state.kaizenLog.reduce((max, k) => {
        const m = /^K(\d+)$/i.exec(k.kaizenId);
        return m ? Math.max(max, Number(m[1])) : max;
      }, 0) + 1;
    const d = new Date();
    d.setDate(d.getDate() + 30);

    const newItem: SsmKaizenItem = {
      kaizenId: `K${nextNum}`,
      linkedStepId: opp.linkedStepId,
      wasteCategory: opp.wasteCategory,
      problemSummary: opp.problemSummary,
      countermeasure: opp.suggestedCountermeasure,
      actionType: opp.suggestedActionType,
      owner: 'Service Owner',
      targetDate: d.toISOString().slice(0, 10),
      status: 'open',
    };
    onUpdateState({
      ...state,
      kaizenLog: [...state.kaizenLog, newItem],
    });
  };

  const handleDeleteKaizen = (kaizenId: string) => {
    if (!onUpdateState) return;
    onUpdateState({
      ...state,
      kaizenLog: state.kaizenLog.filter((k) => k.kaizenId !== kaizenId),
    });
  };

  const handleUpdateKaizenStatus = (kaizenId: string, status: SsmKaizenStatus) => {
    if (!onUpdateState) return;
    onUpdateState({
      ...state,
      kaizenLog: state.kaizenLog.map((k) => (k.kaizenId === kaizenId ? { ...k, status } : k)),
    });
  };

  // Summary block positioning in Time Ladder band
  const summaryW = 368;
  const summaryX = layout.canvasW - SHEET_PAD - summaryW - 12;
  const ladderWaveStart = SHEET_PAD + LANE_HEADER_W + 44;
  const ladderWaveEnd = Math.max(ladderWaveStart + 300, summaryX - 28);
  const ladderMidY = layout.ladderTop + 114;

  const slaColor =
    metrics.slaStatus === 'On Track'
      ? { bg: '#ECFDF5', border: '#10B981', text: '#047857' }
      : metrics.slaStatus === 'At Risk'
      ? { bg: '#FFFBEB', border: '#F59E0B', text: '#B45309' }
      : { bg: '#FEF2F2', border: '#EF4444', text: '#B91C1C' };

  return (
    <div
      className={`w-full flex flex-col bg-slate-100 border border-slate-200 rounded-xl overflow-hidden ${
        compactHeight ? 'h-[520px]' : 'h-[calc(100vh-225px)] min-h-[540px]'
      }`}
    >
      {/* Compact Canvas Toolbar */}
      <div className="px-3.5 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-extrabold text-slate-900 tracking-tight">
            {stateLabel || (state.profile.stateType === 'future' ? 'Future State Swimlane SSM' : 'Current State Swimlane SSM')}
          </span>
          <span className="text-slate-300">|</span>
          <span className="text-[11px] text-slate-500">
            Click any process step to inspect metrics &amp; pin Kaizen Bursts
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!readOnly && (
            <button
              type="button"
              onClick={() => setShowAutoDetect((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap ${
                showAutoDetect
                  ? 'bg-teal-700 text-white'
                  : 'bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto-Detect Bottlenecks &amp; Wastes ({opportunities.length})</span>
            </button>
          )}

          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={applyFitToScreen}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white rounded-md"
              title="Fit Swimlane Map (0 or F)"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Fit</span>
            </button>
            <button
              type="button"
              aria-label="Zoom out SSM map"
              onClick={() => handleStepZoom(0.84)}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[11px] font-bold text-slate-700 px-1.5 min-w-[38px] text-center tabular-nums">
              {Math.round(transform.k * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in SSM map"
              onClick={() => handleStepZoom(1.18)}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Viewport + Optional Inspector / Auto-Detect Drawer */}
      <div className="flex-1 flex overflow-hidden relative">
        <div
          ref={viewportRef}
          className="flex-1 h-full overflow-hidden bg-white cursor-grab active:cursor-grabbing relative"
        >
          <svg
            ref={svgRef}
            id={canvasSvgId}
            data-testid={canvasSvgId}
            width="100%"
            height="100%"
            className="w-full h-full block bg-white"
          >
            <defs>
              <pattern id={`${canvasSvgId}-minor`} width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#F1F5F9" strokeWidth="0.75" />
              </pattern>
              <pattern id={`${canvasSvgId}-grid`} width="96" height="96" patternUnits="userSpaceOnUse">
                <rect width="96" height="96" fill={`url(#${canvasSvgId}-minor)`} />
                <path d="M 96 0 L 0 0 0 96" fill="none" stroke="#E2E8F0" strokeWidth="1.1" />
              </pattern>
              <marker id={`${canvasSvgId}-arr-dark`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0F172A" />
              </marker>
              <marker id={`${canvasSvgId}-arr-teal`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0D9488" />
              </marker>
              <marker id={`${canvasSvgId}-arr-blue`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#2563EB" />
              </marker>
              <marker id={`${canvasSvgId}-arr-red`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#DC2626" />
              </marker>
              <filter id={`${canvasSvgId}-shadow`} x="-8%" y="-8%" width="116%" height="120%">
                <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#0F172A" floodOpacity="0.06" />
              </filter>
            </defs>

            <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
              {/* Engineering Sheet */}
              <rect
                x="0"
                y="0"
                width={layout.canvasW}
                height={layout.canvasH}
                rx="12"
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth="1.5"
              />
              <rect
                x="0"
                y="0"
                width={layout.canvasW}
                height={layout.canvasH}
                rx="12"
                fill={`url(#${canvasSvgId}-grid)`}
                pointerEvents="none"
              />

              {/* Top Service Header Banner (Trigger -> Stream Title -> Customer End Event) */}
              <g transform={`translate(${SHEET_PAD}, ${SHEET_PAD})`}>
                <rect
                  x="0"
                  y="0"
                  width={layout.canvasW - SHEET_PAD * 2}
                  height={TOP_HEADER_H - 12}
                  rx="10"
                  fill="#0F172A"
                />
                <text x="18" y="24" fontSize="11" fontWeight="700" fill="#5EEAD4">
                  SERVICE STREAM MAP · {state.profile.serviceFamily.toUpperCase()} · {state.profile.stateType === 'future' ? 'FUTURE STATE' : 'CURRENT STATE'}
                </text>
                <text x="18" y="47" fontSize="16" fontWeight="900" fill="#FFFFFF">
                  {truncateText(state.profile.ssmTitle, 64)}
                </text>

                {/* Trigger & End Event Info */}
                <text
                  x={layout.canvasW - SHEET_PAD * 2 - 18}
                  y="24"
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="700"
                  fill="#CBD5E1"
                >
                  Trigger: {truncateText(state.profile.serviceTrigger, 36)} → End: {truncateText(state.profile.serviceEndEvent, 36)}
                </text>
                <text
                  x={layout.canvasW - SHEET_PAD * 2 - 18}
                  y="46"
                  textAnchor="end"
                  fontSize="11.5"
                  fontWeight="800"
                  fill="#F8FAFC"
                  className="font-mono"
                >
                  Customer: {truncateText(state.profile.customerName, 28)} · Demand {metrics.dailyDemand}/day ({state.profile.workUnitName}) · Takt {metrics.taktTimeMin}m · SLA {state.profile.targetSlaHrs}h
                </text>
              </g>

              {/* Horizontal Role Swimlanes */}
              {state.roles.map((role, rIdx) => {
                const laneY = layout.lanesTop + rIdx * LANE_H;
                const util = metrics.roleUtilizations.find((u) => u.roleId === role.roleId);
                const utilPct = util?.roleUtilizationPct ?? 0;
                const utilColor =
                  utilPct >= 85 ? '#DC2626' : utilPct >= 75 ? '#D97706' : '#059669';
                const utilBarW = Math.min(184, Math.max(4, Math.round((Math.min(utilPct, 120) / 120) * 184)));

                return (
                  <g key={`lane-${role.roleId}`}>
                    {/* Full Lane Band */}
                    <rect
                      x={SHEET_PAD}
                      y={laneY}
                      width={layout.canvasW - SHEET_PAD * 2}
                      height={LANE_H}
                      fill={rIdx % 2 === 0 ? 'rgba(248, 250, 252, 0.72)' : 'rgba(255, 255, 255, 0.8)'}
                      stroke="#CBD5E1"
                      strokeWidth="1.25"
                    />
                    {/* Left Role Header Box */}
                    <rect
                      x={SHEET_PAD}
                      y={laneY}
                      width={LANE_HEADER_W}
                      height={LANE_H}
                      fill={utilPct >= 85 ? '#FEF2F2' : '#F8FAFC'}
                      stroke="#CBD5E1"
                      strokeWidth="1.25"
                    />
                    <text
                      x={SHEET_PAD + 14}
                      y={laneY + 26}
                      fontSize="10.5"
                      fontWeight="800"
                      fill="#0F766E"
                      className="font-mono"
                    >
                      {role.roleId} · {truncateText(role.department, 20)}
                    </text>
                    <text
                      x={SHEET_PAD + 14}
                      y={laneY + 48}
                      fontSize="13.5"
                      fontWeight="900"
                      fill="#0F172A"
                    >
                      {truncateText(role.roleName, 22)}
                    </text>
                    <text
                      x={SHEET_PAD + 14}
                      y={laneY + 70}
                      fontSize="11"
                      fontWeight="700"
                      fill="#475569"
                      className="font-mono"
                    >
                      {role.totalHeadcountFte} FTE · {role.pctTimeOnThisService}% allocated
                    </text>

                    {/* Mini FTE Utilization Bar */}
                    <text
                      x={SHEET_PAD + 14}
                      y={laneY + 102}
                      fontSize="10"
                      fontWeight="800"
                      fill="#64748B"
                    >
                      FTE UTILIZATION
                    </text>
                    <text
                      x={SHEET_PAD + LANE_HEADER_W - 14}
                      y={laneY + 102}
                      textAnchor="end"
                      fontSize="11.5"
                      fontWeight="900"
                      fill={utilColor}
                      className="font-mono"
                    >
                      {utilPct}% {utilPct >= 85 ? '⚠' : ''}
                    </text>
                    <rect
                      x={SHEET_PAD + 14}
                      y={laneY + 110}
                      width="184"
                      height="10"
                      rx="5"
                      fill="#E2E8F0"
                    />
                    <rect
                      x={SHEET_PAD + 14}
                      y={laneY + 110}
                      width={utilBarW}
                      height="10"
                      rx="5"
                      fill={utilColor}
                    />
                    {/* 85% Bottleneck Threshold Marker */}
                    <line
                      x1={SHEET_PAD + 14 + Math.round((85 / 120) * 184)}
                      y1={laneY + 107}
                      x2={SHEET_PAD + 14 + Math.round((85 / 120) * 184)}
                      y2={laneY + 123}
                      stroke="#0F172A"
                      strokeWidth="1.5"
                    />
                    <text
                      x={SHEET_PAD + 14}
                      y={laneY + 142}
                      fontSize="10"
                      fontWeight="700"
                      fill={utilPct >= 85 ? '#B91C1C' : '#64748B'}
                    >
                      {utilPct > 100
                        ? 'Overloaded (>100% Cap)'
                        : utilPct >= 85
                        ? 'Bottleneck Role (≥85%)'
                        : utilPct >= 75
                        ? 'Watch Capacity (75–85%)'
                        : 'Healthy Capacity (<75%)'}
                    </text>
                    <text
                      x={SHEET_PAD + 14}
                      y={laneY + 162}
                      fontSize="10"
                      fontWeight="600"
                      fill="#64748B"
                      className="font-mono"
                    >
                      Load: {util?.roleWorkloadMinPerDay ?? 0}m / {util?.roleAvailableMinPerDay ?? 0}m
                    </text>
                  </g>
                );
              })}

              {/* Flow Connectors (Sequential, Parallel, Conditional, Rework) */}
              {state.handoffs.map((edge, eIdx) => {
                const fromPos = layout.stepCoords.get(edge.fromStepId);
                const toPos = layout.stepCoords.get(edge.toStepId);
                const fromStep = activeSteps.find((s) => s.stepId === edge.fromStepId);
                const toStep = activeSteps.find((s) => s.stepId === edge.toStepId);
                if (!fromPos || !toPos || !fromStep || !toStep) return null;

                const isRework = edge.flowType === 'rework';
                const isParallel = edge.flowType === 'parallel';
                const isConditional = edge.flowType === 'conditional';
                const isCrossLane = fromStep.roleId !== toStep.roleId;

                const fromSys = sysById.get(fromStep.primarySystemId);
                const toSys = sysById.get(toStep.primarySystemId);
                const isManualCopySwitch =
                  !isRework &&
                  fromStep.primarySystemId !== toStep.primarySystemId &&
                  (fromSys?.integrationLevel === 'manual_copy_paste' ||
                    toSys?.integrationLevel === 'manual_copy_paste' ||
                    fromSys?.integrationLevel === 'standalone' ||
                    toSys?.integrationLevel === 'standalone');

                if (isRework) {
                  // Curved crimson rework loop-back arc routed cleanly below/above
                  const startX = fromPos.cx;
                  const startY = fromPos.y + STEP_H;
                  const endX = toPos.cx;
                  const endY = toPos.y + STEP_H;
                  const arcY = Math.max(startY, endY) + 34 + (eIdx % 2) * 16;
                  const midX = (startX + endX) / 2;
                  return (
                    <g key={`edge-${edge.id}`}>
                      <path
                        d={`M ${startX} ${startY} C ${startX} ${arcY}, ${endX} ${arcY}, ${endX} ${endY + 2}`}
                        fill="none"
                        stroke="#DC2626"
                        strokeWidth="2.25"
                        strokeDasharray="6 4"
                        markerEnd={`url(#${canvasSvgId}-arr-red)`}
                      />
                      <g transform={`translate(${midX - 58}, ${arcY - 22})`}>
                        <rect
                          x="0"
                          y="0"
                          width="116"
                          height="20"
                          rx="4"
                          fill="#FEF2F2"
                          stroke="#FCA5A5"
                          strokeWidth="1.25"
                        />
                        <text
                          x="58"
                          y="13.5"
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="800"
                          fill="#B91C1C"
                          className="font-mono"
                        >
                          ↺ Rework {edge.trafficSplitPct}% ({edge.transferDelayMin}m)
                        </text>
                      </g>
                    </g>
                  );
                }

                // Forward connector: from right edge of fromStep to left edge of toStep
                const sx = fromPos.x + STEP_W;
                const sy = fromPos.cy;
                const ex = toPos.x;
                const ey = toPos.cy;
                const midX = sx + Math.max(24, (ex - sx) / 2);

                const strokeCol = isParallel
                  ? '#0D9488'
                  : isConditional
                  ? '#2563EB'
                  : '#0F172A';
                const markerId = isParallel
                  ? `url(#${canvasSvgId}-arr-teal)`
                  : isConditional
                  ? `url(#${canvasSvgId}-arr-blue)`
                  : `url(#${canvasSvgId}-arr-dark)`;

                const pathD =
                  Math.abs(sy - ey) < 4
                    ? `M ${sx} ${sy} L ${ex - 3} ${ey}`
                    : `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ey} L ${ex - 3} ${ey}`;

                const badgeX = midX;
                const badgeY = Math.abs(sy - ey) < 4 ? sy - 16 : (sy + ey) / 2;

                return (
                  <g key={`edge-${edge.id}`}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={strokeCol}
                      strokeWidth={isParallel || isConditional ? '2.5' : '2.25'}
                      strokeDasharray={isConditional ? '7 4' : undefined}
                      markerEnd={markerId}
                    />
                    {(isParallel || isConditional || isCrossLane || edge.transferDelayMin > 0) && (
                      <g transform={`translate(${badgeX - 42}, ${badgeY - 11})`}>
                        <rect
                          x="0"
                          y="0"
                          width="84"
                          height="22"
                          rx="4"
                          fill="#FFFFFF"
                          stroke={isManualCopySwitch ? '#D97706' : '#CBD5E1'}
                          strokeWidth="1.25"
                        />
                        <text
                          x="42"
                          y="10"
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="800"
                          fill={strokeCol}
                          className="font-mono"
                        >
                          {isParallel
                            ? `∥ PARALLEL`
                            : isConditional
                            ? `${edge.trafficSplitPct}% SPLIT`
                            : edge.handoffChannel.replace('_', ' ')}
                        </text>
                        <text
                          x="42"
                          y="19"
                          textAnchor="middle"
                          fontSize="8"
                          fontWeight="700"
                          fill={isManualCopySwitch ? '#B45309' : '#64748B'}
                          className="font-mono"
                        >
                          {isManualCopySwitch ? '⚠ Copy ' : ''}
                          {edge.transferDelayMin > 0 ? `+${edge.transferDelayMin}m` : 'Handoff'}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Process Nodes inside Swimlanes */}
              {activeSteps.map((step) => {
                const pos = layout.stepCoords.get(step.stepId);
                if (!pos) return null;
                const vc = getValueClassColors(step.valueClass);
                const stBadge = getStepTypeBadge(step.stepType);
                const sys = sysById.get(step.primarySystemId);
                const linkedKaizens = state.kaizenLog.filter((k) => k.linkedStepId === step.stepId);
                const isSelected = selectedStepId === step.stepId;
                const isLowCa = step.pctCompleteAccurate < 88;
                const isHighWait = step.waitTimeMin >= 240;

                return (
                  <g
                    key={`node-${step.stepId}`}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedStepId(step.stepId);
                    }}
                    className="cursor-pointer"
                    filter={`url(#${canvasSvgId}-shadow)`}
                  >
                    {/* Selected Halo */}
                    {isSelected && (
                      <rect
                        x="-5"
                        y="-5"
                        width={STEP_W + 10}
                        height={STEP_H + 10}
                        rx="13"
                        fill="none"
                        stroke="#0D9488"
                        strokeWidth="2.5"
                        strokeDasharray="5 3"
                      />
                    )}

                    {/* Node Container */}
                    <rect
                      x="0"
                      y="0"
                      width={STEP_W}
                      height={STEP_H}
                      rx="9"
                      fill="#FFFFFF"
                      stroke={isSelected ? '#0D9488' : stBadge.stroke}
                      strokeWidth={step.stepType === 'approval' ? '2.5' : '1.85'}
                      strokeDasharray={stBadge.dash}
                    />

                    {/* Top Value Class Color Bar (VA=Green, BNVA=Amber, NVA=Red) */}
                    <path
                      d={`M 0 9 C 0 4 4 0 9 0 L ${STEP_W - 9} 0 C ${STEP_W - 4} 0 ${STEP_W} 4 ${STEP_W} 9 L ${STEP_W} 24 L 0 24 Z`}
                      fill={vc.bar}
                    />
                    <text
                      x="10"
                      y="15.5"
                      fontSize="9.5"
                      fontWeight="900"
                      fill="#FFFFFF"
                      className="font-mono"
                    >
                      {step.stepId} · {vc.label}
                    </text>
                    <text
                      x={STEP_W - 10}
                      y="15.5"
                      textAnchor="end"
                      fontSize="9"
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      {stBadge.glyph} {stBadge.label}
                    </text>

                    {/* Step Name */}
                    <text
                      x="10"
                      y="43"
                      fontSize="12"
                      fontWeight="900"
                      fill="#0F172A"
                    >
                      {truncateText(step.stepName, 26)}
                    </text>

                    {/* Compact Data Table inside Node */}
                    <line x1="0" y1="52" x2={STEP_W} y2="52" stroke="#E2E8F0" strokeWidth="1" />
                    <line x1={STEP_W / 2} y1="52" x2={STEP_W / 2} y2="122" stroke="#E2E8F0" strokeWidth="1" />
                    <line x1="0" y1="87" x2={STEP_W} y2="87" stroke="#E2E8F0" strokeWidth="1" />

                    {/* Cell 1: Touch Time (PT) */}
                    <text x="10" y="66" fontSize="8.5" fontWeight="700" fill="#64748B">
                      TOUCH (PT)
                    </text>
                    <text x="10" y="81" fontSize="12" fontWeight="900" fill="#047857" className="font-mono">
                      {formatMinutesSmart(step.processTimeMin, state.profile.netOperatingHrsPerDay)}
                    </text>

                    {/* Cell 2: Wait Time (WT) */}
                    <text x={STEP_W / 2 + 10} y="66" fontSize="8.5" fontWeight="700" fill="#64748B">
                      WAIT (WT)
                    </text>
                    <text
                      x={STEP_W / 2 + 10}
                      y="81"
                      fontSize="12"
                      fontWeight="900"
                      fill={isHighWait ? '#B45309' : '#0F172A'}
                      className="font-mono"
                    >
                      {formatMinutesSmart(step.waitTimeMin, state.profile.netOperatingHrsPerDay)}
                    </text>

                    {/* Cell 3: Queue / Backlog */}
                    <text x="10" y="101" fontSize="8.5" fontWeight="700" fill="#64748B">
                      QUEUE / BATCH
                    </text>
                    <text x="10" y="116" fontSize="11.5" fontWeight="800" fill="#0F172A" className="font-mono">
                      {step.backlogQueueUnits} q · b{step.batchSize}
                    </text>

                    {/* Cell 4: %C&A */}
                    <text x={STEP_W / 2 + 10} y="101" fontSize="8.5" fontWeight="700" fill="#64748B">
                      % C&amp;A
                    </text>
                    <text
                      x={STEP_W / 2 + 10}
                      y="116"
                      fontSize="12"
                      fontWeight="900"
                      fill={isLowCa ? '#DC2626' : '#059669'}
                      className="font-mono"
                    >
                      {step.pctCompleteAccurate}%
                    </text>

                    {/* Bottom Strip: System Badge + Execution Mode */}
                    <path
                      d={`M 0 122 L ${STEP_W} 122 L ${STEP_W} ${STEP_H - 9} C ${STEP_W} ${STEP_H - 4} ${STEP_W - 4} ${STEP_H} ${STEP_W - 9} ${STEP_H} L 9 ${STEP_H} C 4 ${STEP_H} 0 ${STEP_H - 4} 0 ${STEP_H - 9} Z`}
                      fill="#F8FAFC"
                    />
                    <line x1="0" y1="122" x2={STEP_W} y2="122" stroke="#E2E8F0" strokeWidth="1" />
                    <text x="10" y="142" fontSize="9.5" fontWeight="800" fill="#334155">
                      {truncateText(sys?.systemName || step.primarySystemId || 'Manual', 19)}
                    </text>
                    <text
                      x={STEP_W - 10}
                      y="142"
                      textAnchor="end"
                      fontSize="9"
                      fontWeight="800"
                      fill={
                        step.executionMode === 'automated'
                          ? '#0D9488'
                          : step.executionMode === 'semi_auto'
                          ? '#2563EB'
                          : '#64748B'
                      }
                      className="font-mono"
                    >
                      {step.executionMode === 'automated'
                        ? '⚙ AUTO'
                        : step.executionMode === 'semi_auto'
                        ? '◐ SEMI'
                        : '✋ MAN'}
                    </text>

                    {/* Numbered Spiky Kaizen Bursts pinned to this Step */}
                    {linkedKaizens.map((kz, kIdx) => {
                      const bx = STEP_W - 8 - kIdx * 36;
                      const by = -6;
                      return (
                        <g key={`burst-${kz.kaizenId}`} transform={`translate(${bx}, ${by})`}>
                          <polygon
                            points={getStarburstPoints(0, 0, 20, 13, 12)}
                            fill={kz.status === 'done' ? '#10B981' : '#F59E0B'}
                            stroke="#78350F"
                            strokeWidth="1.5"
                          />
                          <text
                            x="0"
                            y="4"
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight="900"
                            fill="#FFFFFF"
                            className="font-mono"
                          >
                            {kz.kaizenId}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Bottom Sawtooth Time Ladder Band */}
              <g>
                <rect
                  x={SHEET_PAD}
                  y={layout.ladderTop}
                  width={layout.canvasW - SHEET_PAD * 2}
                  height={LADDER_H}
                  rx="12"
                  fill="rgba(248, 250, 252, 0.85)"
                  stroke="#CBD5E1"
                  strokeWidth="1.25"
                />
                <text
                  x={SHEET_PAD + 16}
                  y={layout.ladderTop + 22}
                  fontSize="11.5"
                  fontWeight="800"
                  fill="#475569"
                  letterSpacing="0.06em"
                >
                  SAWTOOTH SERVICE TIME LADDER — WAIT &amp; TRANSFER DELAY (TOP) VS. TOUCH TIME (BOTTOM)
                </text>

                {/* Legend Boxes */}
                <g transform={`translate(${SHEET_PAD + 16}, ${layout.ladderTop + 56})`}>
                  <rect x="0" y="0" width="186" height="44" rx="6" fill="#FFFBEB" stroke="#D97706" strokeWidth="1.5" />
                  <text x="93" y="18" textAnchor="middle" fontSize="10.5" fontWeight="900" fill="#92400E">
                    WAIT + TRANSFER DELAY
                  </text>
                  <text x="93" y="34" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#B45309">
                    Queue, Batch &amp; Handoff NVA
                  </text>

                  <rect x="0" y="54" width="186" height="44" rx="6" fill="#ECFDF5" stroke="#059669" strokeWidth="1.5" />
                  <text x="93" y="72" textAnchor="middle" fontSize="10.5" fontWeight="900" fill="#065F46">
                    PROCESS (TOUCH) TIME
                  </text>
                  <text x="93" y="88" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#047857">
                    VA · BNVA · NVA Effort
                  </text>
                </g>

                {/* Baseline */}
                <line
                  x1={ladderWaveStart}
                  y1={ladderMidY}
                  x2={ladderWaveEnd}
                  y2={ladderMidY}
                  stroke="#CBD5E1"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                />

                {/* Connected Wait Peaks & Touch Troughs per Active Step */}
                {activeSteps.length > 0 && (() => {
                  const span = ladderWaveEnd - ladderWaveStart;
                  const unitW = span / activeSteps.length;
                  const waitW = unitW * 0.48;
                  const touchW = unitW * 0.52;

                  return activeSteps.map((step, idx) => {
                    const x0 = ladderWaveStart + idx * unitW;
                    const xMid = x0 + waitW;
                    const xEnd = x0 + unitW;
                    const sm = metrics.stepMetricsById[step.stepId];
                    const waitTotal = (step.waitTimeMin || 0) + (sm?.weightedTransferDelayMin || 0);
                    const peakH = waitTotal > 0 ? 40 : 12;
                    const troughH = 40;
                    const vc = getValueClassColors(step.valueClass);

                    return (
                      <g key={`ladder-${step.stepId}`}>
                        {/* Upper Wait + Transfer Peak */}
                        <rect
                          x={x0}
                          y={ladderMidY - peakH}
                          width={waitW}
                          height={peakH}
                          fill="#FEF3C7"
                          opacity="0.65"
                        />
                        <path
                          d={`M ${x0} ${ladderMidY} L ${x0} ${ladderMidY - peakH} L ${xMid} ${ladderMidY - peakH} L ${xMid} ${ladderMidY}`}
                          fill="none"
                          stroke="#0F172A"
                          strokeWidth="2.5"
                        />
                        <text
                          x={(x0 + xMid) / 2}
                          y={ladderMidY - peakH - 6}
                          textAnchor="middle"
                          fontSize="10.5"
                          fontWeight="900"
                          fill="#0F172A"
                          className="font-mono"
                        >
                          {formatMinutesSmart(waitTotal, state.profile.netOperatingHrsPerDay)}
                        </text>

                        {/* Lower Process (Touch) Trough */}
                        <rect
                          x={xMid}
                          y={ladderMidY}
                          width={touchW}
                          height={troughH}
                          fill={vc.bg}
                          opacity="0.85"
                        />
                        <path
                          d={`M ${xMid} ${ladderMidY} L ${xMid} ${ladderMidY + troughH} L ${xEnd} ${ladderMidY + troughH} L ${xEnd} ${ladderMidY}`}
                          fill="none"
                          stroke={vc.bar}
                          strokeWidth="3"
                        />
                        <text
                          x={(xMid + xEnd) / 2}
                          y={ladderMidY + troughH + 15}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="900"
                          fill={vc.text}
                          className="font-mono"
                        >
                          {formatMinutesSmart(step.processTimeMin, state.profile.netOperatingHrsPerDay)}
                        </text>
                        <text
                          x={(xMid + xEnd) / 2}
                          y={ladderMidY + troughH + 28}
                          textAnchor="middle"
                          fontSize="9"
                          fontWeight="800"
                          fill="#64748B"
                          className="font-mono"
                        >
                          {step.stepId} ({step.valueClass})
                        </text>
                      </g>
                    );
                  });
                })()}

                {/* Right-Side Executive Summary Totals Block */}
                <g transform={`translate(${summaryX}, ${layout.ladderTop + 16})`}>
                  <rect
                    x="0"
                    y="0"
                    width={summaryW}
                    height="196"
                    rx="10"
                    fill="#FFFFFF"
                    stroke="#0F172A"
                    strokeWidth="2"
                  />
                  <path
                    d={`M 0 10 C 0 4 4 0 10 0 L ${summaryW - 10} 0 C ${summaryW - 4} 0 ${summaryW} 4 ${summaryW} 10 L ${summaryW} 30 L 0 30 Z`}
                    fill="#0F172A"
                  />
                  <text x="14" y="19" fontSize="10.5" fontWeight="900" fill="#FFFFFF" letterSpacing="0.06em">
                    SERVICE STREAM SUMMARY TOTALS
                  </text>
                  <rect
                    x={summaryW - 86}
                    y="5"
                    width="76"
                    height="20"
                    rx="4"
                    fill={slaColor.bg}
                    stroke={slaColor.border}
                    strokeWidth="1"
                  />
                  <text
                    x={summaryW - 48}
                    y="18.5"
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="900"
                    fill={slaColor.text}
                  >
                    {metrics.slaStatus.toUpperCase()}
                  </text>

                  {/* Metrics Grid */}
                  <text x="14" y="52" fontSize="10.5" fontWeight="700" fill="#475569">
                    Total Lead Time (Expected / Worst):
                  </text>
                  <text x={summaryW - 14} y="52" textAnchor="end" fontSize="11.5" fontWeight="900" fill="#0F172A" className="font-mono">
                    {metrics.totalLeadTimeHrs}h / {metrics.worstCaseCriticalPathHrs}h
                  </text>

                  <text x="14" y="74" fontSize="10.5" fontWeight="700" fill="#475569">
                    Touch Time (VA / BNVA / NVA):
                  </text>
                  <text x={summaryW - 14} y="74" textAnchor="end" fontSize="11" fontWeight="900" fill="#047857" className="font-mono">
                    {roundSsm(metrics.vaMin, 1)}m / {roundSsm(metrics.bnvaMin, 1)}m / {roundSsm(metrics.nvaMin, 1)}m
                  </text>

                  <text x="14" y="96" fontSize="10.5" fontWeight="700" fill="#475569">
                    Process Cycle Efficiency (PCE %):
                  </text>
                  <text x={summaryW - 14} y="96" textAnchor="end" fontSize="11.5" fontWeight="900" fill="#0D9488" className="font-mono">
                    {metrics.pcePct}%
                  </text>

                  <text x="14" y="118" fontSize="10.5" fontWeight="700" fill="#475569">
                    Rolled First-Pass Quality (%C&amp;A):
                  </text>
                  <text x={summaryW - 14} y="118" textAnchor="end" fontSize="11.5" fontWeight="900" fill={metrics.rolledCaPct < 75 ? '#DC2626' : '#059669'} className="font-mono">
                    {metrics.rolledCaPct}%
                  </text>

                  <text x="14" y="140" fontSize="10.5" fontWeight="700" fill="#475569">
                    Handoffs / System Switches:
                  </text>
                  <text x={summaryW - 14} y="140" textAnchor="end" fontSize="11.5" fontWeight="900" fill="#0F172A" className="font-mono">
                    {metrics.totalHandoffs} handoffs · {metrics.systemSwitches} switches
                  </text>

                  <text x="14" y="162" fontSize="10.5" fontWeight="700" fill="#475569">
                    Total Queue Backlog / Takt:
                  </text>
                  <text x={summaryW - 14} y="162" textAnchor="end" fontSize="11.5" fontWeight="900" fill="#0F172A" className="font-mono">
                    {metrics.totalBacklogUnits} {truncateText(state.profile.workUnitName, 10)} · {metrics.taktTimeMin}m
                  </text>

                  <line x1="12" y1="173" x2={summaryW - 12} y2="173" stroke="#E2E8F0" strokeWidth="1" />
                  <text x="14" y="188" fontSize="9.5" fontWeight="800" fill="#64748B">
                    Bottleneck Role: {metrics.bottleneckRole ? `${metrics.bottleneckRole.roleName} (${metrics.bottleneckRole.roleUtilizationPct}%)` : 'None'}
                  </text>
                </g>
              </g>
            </g>
          </svg>
        </div>

        {/* Right Slide-Over: Auto-Detect Opportunities OR Step Kaizen Pinning Inspector */}
        {!readOnly && showAutoDetect && (
          <aside className="w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 overflow-hidden">
            <div className="px-4 py-3 bg-teal-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Sparkles className="w-4 h-4 text-teal-300" />
                <span>Auto-Detected Wastes ({opportunities.length})</span>
              </div>
              <button
                type="button"
                aria-label="Close auto-detect panel"
                onClick={() => setShowAutoDetect(false)}
                className="p-1 text-teal-200 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto space-y-2.5 flex-1 text-xs">
              {opportunities.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1" />
                  No major wastes detected above thresholds.
                </div>
              ) : (
                opportunities.map((opp) => {
                  const alreadyPinned = state.kaizenLog.some(
                    (k) =>
                      k.linkedStepId === opp.linkedStepId &&
                      k.wasteCategory === opp.wasteCategory
                  );
                  return (
                    <div
                      key={opp.id}
                      className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] font-extrabold text-teal-800">
                          {opp.linkedStepId} · {opp.wasteCategory.replace('_', ' ')}
                        </span>
                        <span
                          className={`text-[10px] font-bold ${
                            opp.severity === 'high' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {opp.severity === 'high' ? 'High Priority' : 'Medium'}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900">{opp.stepName}</div>
                      <p className="text-[11px] text-slate-600">{opp.problemSummary}</p>
                      <p className="text-[11px] text-teal-800 font-medium">
                        Suggestion: {opp.suggestedCountermeasure}
                      </p>
                      <button
                        type="button"
                        disabled={alreadyPinned}
                        onClick={() => handlePinOpportunity(opp)}
                        className="w-full mt-1 py-1.5 px-2.5 rounded-md text-[11px] font-bold bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-500 text-white transition-colors"
                      >
                        {alreadyPinned ? 'Pinned as Kaizen Burst' : `Pin Kaizen Burst (${opp.suggestedActionType})`}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {!readOnly && !showAutoDetect && selectedStep && (
          <aside className="w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 overflow-hidden">
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-[10.5px] font-mono text-teal-300 font-bold">
                  {selectedStep.stepId} · {selectedStep.valueClass} · {selectedStep.stepType.toUpperCase()}
                </div>
                <div className="text-xs font-extrabold truncate">{selectedStep.stepName}</div>
              </div>
              <button
                type="button"
                aria-label="Close step inspector"
                onClick={() => setSelectedStepId(null)}
                className="p-1 text-slate-300 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 overflow-y-auto space-y-4 flex-1 text-xs">
              {/* Step Live Telemetry */}
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono">
                <div>
                  <div className="text-[10px] text-slate-500">Touch Time</div>
                  <div className="font-bold text-slate-900">{selectedStep.processTimeMin} min</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Wait Time</div>
                  <div className="font-bold text-amber-700">{selectedStep.waitTimeMin} min</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">%C&amp;A Quality</div>
                  <div className="font-bold text-slate-900">{selectedStep.pctCompleteAccurate}%</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Eff. Daily Vol</div>
                  <div className="font-bold text-slate-900">
                    {metrics.stepMetricsById[selectedStep.stepId]?.effectiveVolumePerDay ?? 0}/d
                  </div>
                </div>
              </div>

              {/* Existing Pinned Kaizen Bursts on this Step */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                  <span>Pinned Kaizen Bursts ({selectedStepKaizens.length})</span>
                </div>
                {selectedStepKaizens.length === 0 ? (
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0" />
                    No Kaizen bursts pinned to this step yet.
                  </p>
                ) : (
                  selectedStepKaizens.map((kz) => (
                    <div
                      key={kz.kaizenId}
                      className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/70 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-extrabold text-amber-900">
                          {kz.kaizenId} · {kz.actionType}
                        </span>
                        <div className="flex items-center gap-1">
                          <select
                            aria-label={`Status for ${kz.kaizenId}`}
                            value={kz.status}
                            onChange={(e) =>
                              handleUpdateKaizenStatus(kz.kaizenId, e.target.value as SsmKaizenStatus)
                            }
                            className="text-[10px] font-bold bg-white border border-amber-300 rounded px-1 py-0.5"
                          >
                            <option value="open">Open</option>
                            <option value="in_progress">In Progress</option>
                            <option value="done">Done</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Delete ${kz.kaizenId}`}
                            onClick={() => handleDeleteKaizen(kz.kaizenId)}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="text-[11px] font-semibold text-slate-900">{kz.problemSummary}</div>
                      <div className="text-[11px] text-slate-600">Action: {kz.countermeasure}</div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {kz.wasteCategory.replace('_', ' ')} · {kz.owner} · Due {kz.targetDate}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Pin New Kaizen Burst Form */}
              <form onSubmit={handleAddKaizen} className="space-y-2.5 pt-2 border-t border-slate-200">
                <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-teal-600" />
                  <span>Pin New Kaizen Burst to {selectedStep.stepId}</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10.5px] font-bold text-slate-600">Waste Category</span>
                    <select
                      value={kzWaste}
                      onChange={(e) => setKzWaste(e.target.value as SsmWasteCategory)}
                      className="mt-0.5 w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      {WASTE_CATEGORIES.map((w) => (
                        <option key={w} value={w}>
                          {w.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[10.5px] font-bold text-slate-600">Action Type</span>
                    <select
                      value={kzAction}
                      onChange={(e) => setKzAction(e.target.value as SsmActionType)}
                      className="mt-0.5 w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      {ACTION_TYPES.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="text-[10.5px] font-bold text-slate-600">Problem Summary *</span>
                  <input
                    type="text"
                    required
                    value={kzProblem}
                    onChange={(e) => setKzProblem(e.target.value)}
                    placeholder="e.g., Manual batch approval adds 6h queue wait"
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </label>

                <label className="block">
                  <span className="text-[10.5px] font-bold text-slate-600">Countermeasure</span>
                  <input
                    type="text"
                    value={kzCountermeasure}
                    onChange={(e) => setKzCountermeasure(e.target.value)}
                    placeholder="e.g., Auto-approve requests under threshold"
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10.5px] font-bold text-slate-600">Owner</span>
                    <input
                      type="text"
                      value={kzOwner}
                      onChange={(e) => setKzOwner(e.target.value)}
                      placeholder="Process Owner"
                      className="mt-0.5 w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10.5px] font-bold text-slate-600">Target Date</span>
                    <input
                      type="date"
                      value={kzTargetDate}
                      onChange={(e) => setKzTargetDate(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-2xs transition-colors"
                >
                  Pin Kaizen Burst to Step
                </button>
              </form>
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Legend Bar */}
      <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> VA
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> BNVA
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" /> NVA
          </span>
          <span className="text-slate-300">|</span>
          <span>Solid: Sequential</span>
          <span className="text-teal-700 font-semibold">Teal: Parallel</span>
          <span className="text-blue-700 font-semibold">Dashed Blue: Conditional</span>
          <span className="text-red-700 font-semibold">Dashed Red: Rework</span>
          {metrics.manualCopyPasteSwitches > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
              <AlertTriangle className="w-3 h-3" /> {metrics.manualCopyPasteSwitches} Manual Copy-Paste Switch
            </span>
          )}
        </div>
        <span className="font-mono text-[10.5px] text-slate-500">
          Zoom: + / - · Fit: 0 · Drag to pan
        </span>
      </div>
    </div>
  );
};
