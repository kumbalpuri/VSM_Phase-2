import React, { useState, useMemo } from 'react';
import {
  TrendingDown,
  TrendingUp,
  History,
  RefreshCw,
  Eye,
  CheckCircle2,
  BarChart3,
  Layers,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import { MultiLineNetwork } from '../types/multiLine';
import { SsmProject } from '../types/ssm';
import { findStrictFutureForCurrent } from '../utils/vsmMath';
import {
  buildMultiLineKpiJourney,
  buildPortfolioKpiSummary,
  buildSingleLineKpiJourney,
  buildSsmKpiJourney,
  KpiProgressionPoint,
  ProjectKpiJourney,
} from '../utils/vsmEvolution';
import { WorkspaceMode } from './WorkspaceSelectorScreen';

interface KpiEvolutionDashboardProps {
  workspaceMode: WorkspaceMode;
  singleLineMaps: ValueStreamMap[];
  multiLineNetworks: MultiLineNetwork[];
  ssmProjects: SsmProject[];
  activeProjectId?: string;
  onOpenReviewModal: (
    kind: 'single' | 'multiline' | 'service_ssm',
    projectId: string,
    tab: 'promote' | 'history',
    snapshotId?: string
  ) => void;
  onOpenProjectDiagram: (kind: 'single' | 'multiline' | 'service_ssm', projectId: string) => void;
}

/** Crisp responsive SVG Line Chart for Lead Time or PCE progression across VSM cycles */
const ProgressionLineChart: React.FC<{
  points: KpiProgressionPoint[];
  valueSelector: (p: KpiProgressionPoint) => number;
  unitSuffix: string;
  strokeColor: string;
  fillColor: string;
  title: string;
  subtitle: string;
  lowerIsBetter?: boolean;
}> = ({
  points,
  valueSelector,
  unitSuffix,
  strokeColor,
  fillColor,
  title,
  subtitle,
  lowerIsBetter = false,
}) => {
  const width = 540;
  const height = 200;
  const padL = 48;
  const padR = 28;
  const padT = 24;
  const padB = 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const values = points.map(valueSelector);
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const span = Math.max(maxVal - minVal, maxVal * 0.25, 0.1);
  const yTop = maxVal + span * 0.15;
  const yBot = Math.max(0, minVal - span * 0.1);

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? padL + plotW / 2
        : padL + (i / (points.length - 1)) * plotW;
    const val = valueSelector(pt);
    const y = padT + (1 - (val - yBot) / Math.max(yTop - yBot, 0.001)) * plotH;
    return { x, y, val, pt };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const firstVal = values[0] ?? 0;
  const lastCurrentIdx = Math.max(
    0,
    points.findIndex((p) => p.stageKind === 'current')
  );
  const currVal = values[lastCurrentIdx] ?? values[values.length - 1] ?? 0;
  const delta = currVal - firstVal;
  const improved = lowerIsBetter ? delta <= 0 : delta >= 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <h3 className="text-xs font-extrabold text-slate-900">{title}</h3>
          <p className="text-[11px] text-slate-500">{subtitle}</p>
        </div>
        <div
          className={`text-xs font-mono font-bold tabular-nums ${
            improved ? 'text-emerald-700' : 'text-amber-700'
          }`}
        >
          {firstVal}
          {unitSuffix} → {currVal}
          {unitSuffix}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-48 overflow-visible"
        role="img"
        aria-label={title}
      >
        {/* Horizontal Gridlines */}
        {[0, 0.5, 1].map((t) => {
          const y = padT + t * plotH;
          const labelVal = yTop - t * (yTop - yBot);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {labelVal >= 10 ? Math.round(labelVal) : labelVal.toFixed(1)}
                {unitSuffix}
              </text>
            </g>
          );
        })}

        {/* Area Fill */}
        {areaPath && <path d={areaPath} fill={fillColor} opacity={0.18} />}

        {/* Main Trajectory Line */}
        {coords.length >= 2 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Nodes + Value Labels */}
        {coords.map((c) => {
          const isFuture = c.pt.stageKind === 'future';
          const isCurrent = c.pt.stageKind === 'current';
          return (
            <g key={c.pt.key}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isCurrent ? 5.5 : 4.5}
                fill={isFuture ? '#ffffff' : strokeColor}
                stroke={strokeColor}
                strokeWidth={2.5}
                strokeDasharray={isFuture ? '2 1' : undefined}
              />
              <text
                x={c.x}
                y={c.y - 10}
                textAnchor="middle"
                className="fill-slate-800 text-[10px] font-mono font-bold"
              >
                {c.val}
                {unitSuffix}
              </text>
              <text
                x={c.x}
                y={height - 10}
                textAnchor="middle"
                className={`text-[10px] ${
                  isCurrent
                    ? 'fill-slate-900 font-bold'
                    : isFuture
                    ? 'fill-emerald-700 font-semibold'
                    : 'fill-slate-500'
                }`}
              >
                {c.pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const KpiEvolutionDashboard: React.FC<KpiEvolutionDashboardProps> = ({
  workspaceMode,
  singleLineMaps,
  multiLineNetworks,
  ssmProjects,
  activeProjectId,
  onOpenReviewModal,
  onOpenProjectDiagram,
}) => {
  const isProduct = workspaceMode === 'product_vsm';

  const journeys = useMemo<ProjectKpiJourney[]>(() => {
    if (isProduct) {
      const currentSingle = singleLineMaps.filter((m) => m.stateType === 'current');
      const singleJourneys = currentSingle.map((m) =>
        buildSingleLineKpiJourney(m, findStrictFutureForCurrent(m, singleLineMaps))
      );
      const multiJourneys = multiLineNetworks.map((n) => buildMultiLineKpiJourney(n));
      return [...singleJourneys, ...multiJourneys];
    }
    return ssmProjects.map((p) => buildSsmKpiJourney(p));
  }, [isProduct, singleLineMaps, multiLineNetworks, ssmProjects]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');

  const activeJourney = useMemo(() => {
    if (journeys.length === 0) return null;
    if (selectedProjectId) {
      const manual = journeys.find((j) => j.projectId === selectedProjectId);
      if (manual) return manual;
    }
    if (activeProjectId) {
      const currentActive = journeys.find((j) => j.projectId === activeProjectId);
      if (currentActive) return currentActive;
    }
    const mostReviewed = [...journeys].sort((a, b) => b.points.length - a.points.length)[0];
    return mostReviewed || journeys[0];
  }, [journeys, selectedProjectId, activeProjectId]);

  const portfolio = useMemo(() => buildPortfolioKpiSummary(journeys), [journeys]);

  const ltUnit = isProduct ? 'd' : 'h';
  const getLeadTimeValue = (pt: KpiProgressionPoint) =>
    isProduct ? pt.metrics.leadTimeDays : pt.metrics.leadTimeHours;

  const maxPortfolioLt = Math.max(
    ...journeys.map((j) => {
      const pts = j.points.map(getLeadTimeValue);
      return Math.max(...pts, 0.1);
    }),
    1
  );

  return (
    <div className="flex flex-col h-full bg-slate-50 overflow-auto p-6 space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
              isProduct
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-teal-50 border-teal-200 text-teal-700'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-extrabold text-slate-900 tracking-tight">
              {isProduct
                ? 'Product VSM KPI Progression Dashboard'
                : 'Service VSM KPI Progression Dashboard'}
            </h1>
            <p className="text-xs text-slate-500">
              Track Lead Time reduction, PCE % gains, and historical VSM review cycles across every value stream.
            </p>
          </div>
        </div>

        {journeys.length > 0 && activeJourney && (
          <div className="flex items-center gap-2">
            <label htmlFor="kpi-project-select" className="text-xs font-semibold text-slate-600">
              Inspect Value Stream:
            </label>
            <select
              id="kpi-project-select"
              value={activeJourney.projectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 max-w-[300px] truncate"
            >
              {journeys.map((j) => (
                <option key={j.projectId} value={j.projectId}>
                  #{j.trackingNumber} — {j.title} (Rev {j.revisionNumber})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Portfolio KPI Summary Row (4 clean cards, tabular figures) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 shrink-0">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-500">Active Value Streams</div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {portfolio.totalProjects}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {portfolio.futureBuiltCount} with active Future State
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-500">Review Cycles Completed</div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {portfolio.totalCompletedReviews}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Archived historical VSM snapshots preserved
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-500">Avg Lead Time Reduction</div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-emerald-700 flex items-center gap-1.5">
            <TrendingDown className="w-5 h-5" />
            <span>
              {portfolio.totalCompletedReviews > 0
                ? `${portfolio.avgLeadTimeReductionPct}%`
                : '—'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Baseline Rev 1 → Current across reviewed VSMs
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-500">Average Current PCE %</div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-blue-700 flex items-center gap-1.5">
            <TrendingUp className="w-5 h-5" />
            <span>{portfolio.avgCurrentPcePct}%</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {portfolio.totalCompletedReviews > 0
              ? `${portfolio.avgPceGainPts >= 0 ? '+' : ''}${portfolio.avgPceGainPts} pts vs baseline`
              : 'Conduct a review cycle to track delta'}
          </div>
        </div>
      </div>

      {!activeJourney ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2 shrink-0">
          <Layers className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-sm font-bold text-slate-900">No Value Streams Yet</h2>
          <p className="text-xs text-slate-500">
            Create your first VSM to start tracking Lead Time and Process Cycle Efficiency progression.
          </p>
        </div>
      ) : (
        <>
          {/* Selected Value Stream Trajectory Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 shrink-0">
            <ProgressionLineChart
              points={activeJourney.points}
              valueSelector={getLeadTimeValue}
              unitSuffix={ltUnit}
              strokeColor={isProduct ? '#2563eb' : '#0f766e'}
              fillColor={isProduct ? '#3b82f6' : '#14b8a6'}
              title={`Lead Time Trajectory — ${activeJourney.title}`}
              subtitle={`Across ${activeJourney.points.length} VSM stages (lower is better)`}
              lowerIsBetter={true}
            />

            <ProgressionLineChart
              points={activeJourney.points}
              valueSelector={(p) => p.metrics.pcePct}
              unitSuffix="%"
              strokeColor="#059669"
              fillColor="#10b981"
              title={`Process Cycle Efficiency (PCE %) — ${activeJourney.title}`}
              subtitle="Value-Added ratio improvement per VSM review cycle (higher is better)"
              lowerIsBetter={false}
            />
          </div>

          {/* Revision-by-Revision Audit Timeline for Active VSM */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shrink-0">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-extrabold text-slate-900">
                  Revision History &amp; Review Lineage — #{activeJourney.trackingNumber}{' '}
                  {activeJourney.title}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Every past VSM is preserved as an immutable snapshot whenever Future State is promoted to Current State.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenProjectDiagram(activeJourney.projectKind, activeJourney.projectId)
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Open Live Diagram
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenReviewModal(
                      activeJourney.projectKind,
                      activeJourney.projectId,
                      'promote'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Conduct Review &amp; Promote</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                    <th className="py-2.5 px-4">Revision / Stage</th>
                    <th className="py-2.5 px-3">Review Date</th>
                    <th className="py-2.5 px-3 text-right">Lead Time</th>
                    <th className="py-2.5 px-3 text-right">PCE %</th>
                    <th className="py-2.5 px-3 text-right">
                      {isProduct ? 'Takt Time' : 'Rolled %C&A'}
                    </th>
                    <th className="py-2.5 px-3">Notes / Reviewer</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeJourney.points.map((pt) => (
                    <tr key={pt.key} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                        {pt.label}
                        <span className="ml-2 text-[11px] font-normal text-slate-500">
                          {pt.stageKind === 'historical'
                            ? 'Archived'
                            : pt.stageKind === 'current'
                            ? 'Active Baseline'
                            : 'Next Target'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {pt.date}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {getLeadTimeValue(pt)}
                        {ltUnit}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-blue-700 tabular-nums whitespace-nowrap">
                        {pt.metrics.pcePct}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {isProduct
                          ? `${pt.metrics.taktTimeSec}s`
                          : `${pt.metrics.rolledCaPct ?? 0}%`}
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-xs truncate">
                        {pt.reviewNotes
                          ? `${pt.reviewNotes}${pt.reviewer ? ` — ${pt.reviewer}` : ''}`
                          : pt.stageKind === 'current'
                          ? 'Active Current State'
                          : 'Target improvement state'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {pt.stageKind === 'historical' && pt.snapshotId ? (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenReviewModal(
                                activeJourney.projectKind,
                                activeJourney.projectId,
                                'history',
                                pt.snapshotId
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold"
                          >
                            <Eye className="w-3.5 h-3.5 text-blue-600" />
                            <span>View Old VSM</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenProjectDiagram(
                                activeJourney.projectKind,
                                activeJourney.projectId
                              )
                            }
                            className="text-blue-700 hover:underline font-semibold"
                          >
                            Open Diagram
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Portfolio Lead Time Comparison Across All VSMs in Workspace */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-extrabold text-slate-900">
                  Portfolio Comparison — All {isProduct ? 'Product' : 'Service'} VSMs
                </h2>
                <p className="text-[11px] text-slate-500">
                  Compare Current Lead Time vs. Target Future Lead Time across every project in this workspace.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Unit: {isProduct ? 'Days' : 'Hours'}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              {journeys.map((j) => {
                const currPt = j.points.find((p) => p.stageKind === 'current') || j.points[0];
                const futPt = j.points.find((p) => p.stageKind === 'future') || null;
                const currVal = getLeadTimeValue(currPt);
                const futVal = futPt ? getLeadTimeValue(futPt) : null;
                const currPct = Math.max(6, Math.round((currVal / maxPortfolioLt) * 100));
                const futPct =
                  futVal !== null ? Math.max(6, Math.round((futVal / maxPortfolioLt) * 100)) : 0;

                return (
                  <div
                    key={j.projectId}
                    className="p-3 rounded-lg border border-slate-100 hover:border-slate-300 transition-colors space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedProjectId(j.projectId)}
                        className="font-bold text-slate-900 hover:text-blue-700 text-left"
                      >
                        <span className="font-mono text-slate-400 mr-1.5">
                          #{j.trackingNumber}
                        </span>
                        {j.title}
                        <span className="ml-2 font-normal text-slate-500">
                          · Rev {j.revisionNumber} · {j.reviewCyclesCompleted} review
                          {j.reviewCyclesCompleted !== 1 ? 's' : ''}
                        </span>
                      </button>

                      <div className="flex items-center gap-3 font-mono tabular-nums text-[11px]">
                        <span className="text-slate-700 font-bold">
                          Current: {currVal}
                          {ltUnit} ({j.currentPcePct}% PCE)
                        </span>
                        {futVal !== null && (
                          <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Future: {futVal}
                            {ltUnit}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onOpenReviewModal(j.projectKind, j.projectId, 'history')
                          }
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline font-sans font-semibold"
                        >
                          <History className="w-3 h-3" />
                          <span>History</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isProduct ? 'bg-blue-600' : 'bg-teal-700'
                          }`}
                          style={{ width: `${currPct}%` }}
                        />
                      </div>
                      {futVal !== null && (
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${futPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
