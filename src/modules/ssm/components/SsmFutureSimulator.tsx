import React, { useMemo, useState } from 'react';
import {
  GitBranch,
  Flame,
  Download,
  RotateCcw,
  CheckCircle2,
  ArrowRight,
  Sliders,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { SsmProject, SsmStateData, SsmStep } from '../../../types/ssm';
import {
  applyKaizenActionToFutureState,
  cloneSsmCurrentToFuture,
  compareSsmStates,
  formatMinutesSmart,
  roundSsm,
} from '../calculations';
import { SsmCanvas } from './SsmCanvas';
import { SsmExportModal } from './SsmExportModal';
import { downloadSsmKaizenPlan, downloadSsmProjectExcel } from '../excelService';

interface SsmFutureSimulatorProps {
  project: SsmProject;
  onUpdateProject: (next: SsmProject) => void;
}

export const SsmFutureSimulator: React.FC<SsmFutureSimulatorProps> = ({
  project,
  onUpdateProject,
}) => {
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [simTab, setSimTab] = useState<'kaizen' | 'steps'>('kaizen');

  const futureState = project.futureState;

  const comparison = useMemo(
    () => (futureState ? compareSsmStates(project.currentState, futureState) : null),
    [project.currentState, futureState]
  );

  const handleCreateFutureState = () => {
    const cloned = cloneSsmCurrentToFuture(project.currentState);
    onUpdateProject({
      ...project,
      futureState: cloned,
      tracking: {
        ...project.tracking,
        futureStage: 'in_progress',
      },
    });
  };

  const handleResetFuture = () => {
    const cloned = cloneSsmCurrentToFuture(project.currentState);
    onUpdateProject({
      ...project,
      futureState: cloned,
    });
  };

  const handleToggleKaizen = (kaizenId: string, apply: boolean) => {
    if (!futureState) return;
    const updatedFuture = applyKaizenActionToFutureState(
      project.currentState,
      futureState,
      kaizenId,
      apply
    );
    const comp = compareSsmStates(project.currentState, updatedFuture);
    onUpdateProject({
      ...project,
      futureState: updatedFuture,
      tracking: {
        ...project.tracking,
        futureStage: 'done',
        analysisStage: 'done',
        calculatedSavingsText:
          comp.deltas.leadTimeReductionPct > 0
            ? `Lead Time -${comp.deltas.leadTimeReductionPct}% | PCE +${comp.deltas.pceGainPts}%`
            : project.tracking.calculatedSavingsText,
        savingsEuro:
          comp.deltas.annualCostSavings > 0
            ? Math.round(comp.deltas.annualCostSavings)
            : project.tracking.savingsEuro,
      },
    });
  };

  const handleUpdateFutureStep = (stepId: string, patch: Partial<SsmStep>) => {
    if (!futureState) return;
    const nextFuture: SsmStateData = {
      ...futureState,
      steps: futureState.steps.map((s) => (s.stepId === stepId ? { ...s, ...patch } : s)),
    };
    onUpdateProject({
      ...project,
      futureState: nextFuture,
    });
  };

  const handleRemoveReworkLoopsForStep = (stepId: string) => {
    if (!futureState) return;
    const nextFuture: SsmStateData = {
      ...futureState,
      handoffs: futureState.handoffs.filter(
        (h) => !(h.flowType === 'rework' && (h.fromStepId === stepId || h.toStepId === stepId))
      ),
      steps: futureState.steps.map((s) =>
        s.stepId === stepId
          ? { ...s, pctCompleteAccurate: Math.max(s.pctCompleteAccurate, 97), reworkEffortMin: 0 }
          : s
      ),
    };
    onUpdateProject({
      ...project,
      futureState: nextFuture,
    });
  };

  if (!futureState || !comparison) {
    return (
      <div className="max-w-3xl mx-auto my-8 bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center mx-auto">
          <GitBranch className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-extrabold text-slate-900">
          Future State Simulator &amp; Before/After Impact Dashboard
        </h2>
        <p className="text-xs text-slate-600 max-w-xl mx-auto leading-relaxed">
          Clone your Current State Service Stream ({project.currentState.steps.length} steps,{' '}
          {project.currentState.kaizenLog.length} pinned Kaizen bursts) to simulate automation,
          step elimination, wait reduction, rework removal, and role rebalancing in real time.
        </p>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleCreateFutureState}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold shadow-xs transition-colors"
          >
            <GitBranch className="w-4 h-4" />
            <span>Create Future State from Current State</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold"
          >
            <Download className="w-4 h-4 text-teal-700" />
            <span>Export Current State Deliverables</span>
          </button>
        </div>

        <SsmExportModal
          isOpen={isExportOpen}
          onClose={() => setIsExportOpen(false)}
          project={project}
        />
      </div>
    );
  }

  const { current, future, deltas } = comparison;
  const maxLtHrs = Math.max(0.1, current.totalLeadTimeHrs, future.totalLeadTimeHrs);
  const maxPce = Math.max(1, current.pcePct, future.pcePct);

  return (
    <div className="space-y-5 pb-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 no-print">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">
            Step 7: Future State Simulator, Before vs. After Dashboard &amp; Export Center
          </h2>
          <p className="text-xs text-slate-500">
            Toggle pinned Kaizen improvements or fine-tune step parameters to see Future State metrics &amp; Swimlane Map recalculate live.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetFuture}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Current</span>
          </button>
          <button
            type="button"
            onClick={() => downloadSsmProjectExcel(project, 'future')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Future SSM (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => downloadSsmKaizenPlan(project, 'csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Kaizen (.csv)</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Center (Excel / PNG / SVG / PDF)</span>
          </button>
        </div>
      </div>

      {/* Before vs. After KPI Impact Dashboard */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-bold text-slate-500">Lead Time</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xs text-slate-400 line-through">{current.totalLeadTimeHrs}h</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="text-base font-extrabold text-slate-900">{future.totalLeadTimeHrs}h</span>
          </div>
          <div className="mt-1 text-[11px] font-mono font-bold text-emerald-700 inline-flex items-center gap-1">
            <TrendingDown className="w-3 h-3" />
            {deltas.leadTimeReductionPct >= 0 ? `-${deltas.leadTimeReductionPct}%` : `+${Math.abs(deltas.leadTimeReductionPct)}%`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-bold text-slate-500">PCE % (VA Efficiency)</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xs text-slate-400">{current.pcePct}%</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="text-base font-extrabold text-teal-700">{future.pcePct}%</span>
          </div>
          <div className="mt-1 text-[11px] font-mono font-bold text-emerald-700 inline-flex items-center gap-1">
            <TrendingUp className="w-3 h-3" />
            {deltas.pceGainPts >= 0 ? `+${deltas.pceGainPts} pts` : `${deltas.pceGainPts} pts`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-bold text-slate-500">Rolled %C&amp;A</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xs text-slate-400">{current.rolledCaPct}%</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="text-base font-extrabold text-slate-900">{future.rolledCaPct}%</span>
          </div>
          <div className="mt-1 text-[11px] font-mono font-bold text-emerald-700">
            {deltas.rolledCaGainPts >= 0 ? `+${deltas.rolledCaGainPts} pts` : `${deltas.rolledCaGainPts} pts`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-bold text-slate-500">Handoffs / Switches</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xs text-slate-400">{current.totalHandoffs}</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
            <span className="text-base font-extrabold text-slate-900">{future.totalHandoffs}</span>
          </div>
          <div className="mt-1 text-[11px] font-mono font-bold text-teal-700">
            {deltas.handoffsEliminated} handoffs cut
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-bold text-slate-500">FTE Capacity Freed</div>
          <div className="mt-1 font-mono tabular-nums text-base font-extrabold text-slate-900">
            {deltas.fteHoursFreedPerMonth} hrs/mo
          </div>
          <div className="mt-1 text-[11px] font-mono font-bold text-emerald-700">
            {current.hasCostData
              ? `~$${deltas.monthlyCostSavings.toLocaleString()}/mo saved`
              : 'Add hourly rate for cost'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-bold text-slate-500">SLA Status ({current.targetSlaHrs}h)</div>
          <div className="mt-1 text-xs font-extrabold text-slate-900">
            {deltas.slaTransition}
          </div>
          <div
            className={`mt-1 text-[11px] font-mono font-bold ${
              future.slaStatus === 'On Track'
                ? 'text-emerald-700'
                : future.slaStatus === 'At Risk'
                ? 'text-amber-700'
                : 'text-red-700'
            }`}
          >
            Future: {future.slaRatioPct}% of SLA
          </div>
        </div>
      </div>

      {/* Visual Before vs. After Bar Charts + Interactive Simulator Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 no-print">
        {/* Left: Simulator Controls (5 cols) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setSimTab('kaizen')}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                  simTab === 'kaizen' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                  Kaizen Toggles ({futureState.kaizenLog.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSimTab('steps')}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                  simTab === 'steps' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <Sliders className="w-3.5 h-3.5 text-teal-600" />
                  Step Parameters ({futureState.steps.length})
                </span>
              </button>
            </div>
          </div>

          <div className="p-3.5 space-y-2.5 overflow-y-auto max-h-[380px] text-xs">
            {simTab === 'kaizen' ? (
              futureState.kaizenLog.length === 0 ? (
                <div className="p-6 text-center text-slate-500">
                  No Kaizen bursts pinned yet. Go back to Step 6 to pin Kaizen Bursts, or switch to the{' '}
                  <strong>Step Parameters</strong> tab to simulate improvements directly.
                </div>
              ) : (
                futureState.kaizenLog.map((kz) => {
                  const isOn = Boolean(kz.appliedInFuture);
                  return (
                    <label
                      key={kz.kaizenId}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                        isOn
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={(e) => handleToggleKaizen(kz.kaizenId, e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-teal-600 rounded"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-extrabold text-slate-900">
                            {kz.kaizenId} · {kz.linkedStepId} · {kz.actionType}
                          </span>
                          <span
                            className={`text-[10.5px] font-bold ${
                              isOn ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {isOn ? 'Applied' : 'Simulate'}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-800 mt-0.5">{kz.problemSummary}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {kz.countermeasure}
                        </div>
                      </div>
                    </label>
                  );
                })
              )
            ) : (
              futureState.steps
                .slice()
                .sort((a, b) => a.stepOrder - b.stepOrder)
                .map((step) => {
                  const hasRework = futureState.handoffs.some(
                    (h) => h.flowType === 'rework' && h.fromStepId === step.stepId
                  );
                  return (
                    <div
                      key={step.stepId}
                      className={`p-3 rounded-lg border space-y-2 ${
                        step.eliminated
                          ? 'bg-slate-100 border-slate-200 opacity-65'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 truncate">
                          <span className="font-mono text-teal-700 mr-1">{step.stepId}</span>
                          {step.stepName}
                        </div>
                        <label className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={Boolean(step.eliminated)}
                            onChange={(e) =>
                              handleUpdateFutureStep(step.stepId, { eliminated: e.target.checked })
                            }
                            className="accent-red-600"
                          />
                          <span>Eliminate</span>
                        </label>
                      </div>

                      {!step.eliminated && (
                        <div className="grid grid-cols-4 gap-2">
                          <label className="block">
                            <span className="text-[10px] font-bold text-slate-500">Touch (m)</span>
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={step.processTimeMin}
                              onChange={(e) =>
                                handleUpdateFutureStep(step.stepId, {
                                  processTimeMin: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold text-slate-500">Wait (m)</span>
                            <input
                              type="number"
                              min={0}
                              step="5"
                              value={step.waitTimeMin}
                              onChange={(e) =>
                                handleUpdateFutureStep(step.stepId, {
                                  waitTimeMin: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold text-slate-500">%C&amp;A</span>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={step.pctCompleteAccurate}
                              onChange={(e) =>
                                handleUpdateFutureStep(step.stepId, {
                                  pctCompleteAccurate: Math.min(
                                    100,
                                    Math.max(1, Number(e.target.value) || 1)
                                  ),
                                })
                              }
                              className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold text-slate-500">Role</span>
                            <select
                              value={step.roleId}
                              onChange={(e) =>
                                handleUpdateFutureStep(step.stepId, { roleId: e.target.value })
                              }
                              className="mt-0.5 w-full px-1.5 py-1 rounded border border-slate-300 text-[11px] bg-white"
                            >
                              {futureState.roles.map((r) => (
                                <option key={r.roleId} value={r.roleId}>
                                  {r.roleId}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}

                      {!step.eliminated && hasRework && (
                        <button
                          type="button"
                          onClick={() => handleRemoveReworkLoopsForStep(step.stepId)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 hover:underline"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove Rework Loop on {step.stepId}</span>
                        </button>
                      )}
                    </div>
                  );
                })
            )}
          </div>
        </div>

        {/* Right: Visual Before vs. After Comparison Charts (7 cols) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-900">
              Before vs. After Performance Comparison
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              {project.currentState.profile.workUnitName} · Target SLA {current.targetSlaHrs}h
            </span>
          </div>

          <div className="space-y-3.5 text-xs">
            {/* Bar 1: Total Lead Time */}
            <div className="space-y-1">
              <div className="flex justify-between font-semibold text-slate-700">
                <span>End-to-End Service Lead Time</span>
                <span className="font-mono text-emerald-700 font-bold">
                  Saved {formatMinutesSmart(Math.max(0, deltas.leadTimeMinReduction), current.netAvailableMinPerDay / 60)} (-{deltas.leadTimeReductionPct}%)
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[11px] text-slate-500">Current</span>
                  <div className="flex-1 bg-slate-100 rounded-md h-5 overflow-hidden">
                    <div
                      className="h-full bg-slate-500 rounded-md flex items-center justify-end pr-2 text-[10px] font-mono font-bold text-white"
                      style={{ width: `${Math.max(12, Math.round((current.totalLeadTimeHrs / maxLtHrs) * 100))}%` }}
                    >
                      {current.totalLeadTimeHrs}h
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[11px] font-bold text-teal-700">Future</span>
                  <div className="flex-1 bg-slate-100 rounded-md h-5 overflow-hidden">
                    <div
                      className="h-full bg-teal-600 rounded-md flex items-center justify-end pr-2 text-[10px] font-mono font-bold text-white transition-all"
                      style={{ width: `${Math.max(12, Math.round((future.totalLeadTimeHrs / maxLtHrs) * 100))}%` }}
                    >
                      {future.totalLeadTimeHrs}h
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bar 2: PCE % */}
            <div className="space-y-1">
              <div className="flex justify-between font-semibold text-slate-700">
                <span>Process Cycle Efficiency (VA / Lead Time)</span>
                <span className="font-mono text-teal-700 font-bold">
                  {current.pcePct}% → {future.pcePct}%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-slate-100 rounded-md h-5 overflow-hidden">
                  <div
                    className="h-full bg-slate-400 rounded-md flex items-center px-2 text-[10px] font-mono font-bold text-white"
                    style={{ width: `${Math.max(18, Math.round((current.pcePct / maxPce) * 100))}%` }}
                  >
                    Curr {current.pcePct}%
                  </div>
                </div>
                <div className="bg-slate-100 rounded-md h-5 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-md flex items-center px-2 text-[10px] font-mono font-bold text-white transition-all"
                    style={{ width: `${Math.max(18, Math.round((future.pcePct / maxPce) * 100))}%` }}
                  >
                    Fut {future.pcePct}%
                  </div>
                </div>
              </div>
            </div>

            {/* Bar 3: Rolled %C&A */}
            <div className="space-y-1">
              <div className="flex justify-between font-semibold text-slate-700">
                <span>Rolled First-Pass Quality (%C&amp;A)</span>
                <span className="font-mono text-emerald-700 font-bold">
                  {current.rolledCaPct}% → {future.rolledCaPct}%
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[11px] text-slate-500">Current</span>
                  <div className="flex-1 bg-slate-100 rounded-md h-4 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-md"
                      style={{ width: `${Math.min(100, current.rolledCaPct)}%` }}
                    />
                  </div>
                  <span className="w-12 text-right font-mono text-[11px] font-bold">{current.rolledCaPct}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[11px] font-bold text-emerald-700">Future</span>
                  <div className="flex-1 bg-slate-100 rounded-md h-4 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-md transition-all"
                      style={{ width: `${Math.min(100, future.rolledCaPct)}%` }}
                    />
                  </div>
                  <span className="w-12 text-right font-mono text-[11px] font-bold text-emerald-700">{future.rolledCaPct}%</span>
                </div>
              </div>
            </div>

            {/* Role FTE Utilization Comparison */}
            <div className="pt-2 border-t border-slate-100">
              <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                Role FTE Utilization (Current → Future)
              </div>
              <div className="grid grid-cols-2 gap-2">
                {future.roleUtilizations.map((fRole) => {
                  const cRole = current.roleUtilizations.find((r) => r.roleId === fRole.roleId);
                  return (
                    <div
                      key={fRole.roleId}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px]"
                    >
                      <span className="font-semibold text-slate-800 truncate pr-2">
                        {fRole.roleName}
                      </span>
                      <span className="font-mono font-bold tabular-nums shrink-0">
                        <span className="text-slate-400">{cRole?.roleUtilizationPct ?? 0}%</span>
                        <span className="mx-1 text-slate-400">→</span>
                        <span
                          className={
                            fRole.isBottleneck ? 'text-red-600' : 'text-emerald-700'
                          }
                        >
                          {fRole.roleUtilizationPct}%
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {current.hasCostData && (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Estimated Annual Labor Capacity Value Freed
                </span>
                <span className="font-mono font-extrabold text-emerald-800 text-sm tabular-nums">
                  ${roundSsm(deltas.annualCostSavings, 0).toLocaleString()} / yr ({deltas.fteHoursFreedPerMonth} hrs/mo)
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Future State Swimlane SSM Canvas */}
      <SsmCanvas
        state={futureState}
        onUpdateState={(nextFut) => onUpdateProject({ ...project, futureState: nextFut })}
        canvasSvgId="ssm-future-swimlane-svg"
        compactHeight={true}
        stateLabel="Future State Swimlane SSM (Live Simulation)"
      />

      <SsmExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        project={project}
        svgElementId="ssm-future-swimlane-svg"
      />
    </div>
  );
};
