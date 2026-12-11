import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { MultiLineEvaluationResult, MultiLineNetwork } from '../../types/multiLine';
import {
  evaluateMultiLineNetwork,
  isExternalDownstream,
  isExternalUpstream,
  roundTo,
} from '../../utils/multiLineMath';

interface MultiLineWhatIfSimulatorProps {
  network: MultiLineNetwork;
  baselineEvaluation: MultiLineEvaluationResult;
  onCommitScenario: (updatedNetwork: MultiLineNetwork) => void;
}

function formatDelta(val: number, unit: string, invertGood = false): { text: string; tone: string } {
  const rounded = roundTo(val, 2);
  if (Math.abs(rounded) < 0.01) {
    return { text: `0${unit}`, tone: 'text-slate-500' };
  }
  const sign = rounded > 0 ? '+' : '';
  const isGood = invertGood ? rounded > 0 : rounded < 0;
  return {
    text: `${sign}${rounded}${unit}`,
    tone: isGood ? 'text-emerald-700' : 'text-red-600',
  };
}

export const MultiLineWhatIfSimulator: React.FC<MultiLineWhatIfSimulatorProps> = ({
  network,
  baselineEvaluation,
  onCommitScenario,
}) => {
  const [draft, setDraft] = useState<MultiLineNetwork>(() => structuredClone(network));
  const [committedBanner, setCommittedBanner] = useState(false);

  // Sync draft when switching to a different network
  useEffect(() => {
    setDraft(structuredClone(network));
    setCommittedBanner(false);
  }, [network.id]);

  const simEvaluation = useMemo(() => evaluateMultiLineNetwork(draft), [draft]);

  // Identify terminal lines whose product demands drive the entire value stream
  const terminalLineIds = useMemo(() => {
    const validIds = new Set(draft.lines.map((l) => l.lineId));
    return draft.lines
      .map((l) => l.lineId)
      .filter((id) => {
        const hasCustEdge = draft.connections.some(
          (c) => c.fromLineId === id && isExternalDownstream(c.toLineId)
        );
        const hasOutInternal = draft.connections.some(
          (c) => c.fromLineId === id && validIds.has(c.toLineId)
        );
        return hasCustEdge || !hasOutInternal;
      });
  }, [draft.lines, draft.connections]);

  const primaryDemandLineId = terminalLineIds[0] || draft.lines[0]?.lineId || '';

  const primaryProducts = useMemo(
    () => draft.productMix.filter((p) => p.lineId === primaryDemandLineId),
    [draft.productMix, primaryDemandLineId]
  );

  // Update product demand across terminal line AND mirror matching Product_ID mix share onto upstream lines so mixed-model ratios ripple consistently!
  const handleProductDemandChange = (productId: string, newDemand: number) => {
    setCommittedBanner(false);
    const clamped = Math.max(0, Math.round(newDemand));

    // Compute updated primary product demands to derive new mix ratios
    const updatedPrimaryDemands: Record<string, number> = {};
    let totalPrimary = 0;
    for (const p of primaryProducts) {
      const val = p.productId === productId ? clamped : p.dailyDemandUnits;
      updatedPrimaryDemands[p.productId] = val;
      totalPrimary += val;
    }

    setDraft((prev) => ({
      ...prev,
      productMix: prev.productMix.map((p) => {
        if (p.lineId === primaryDemandLineId && p.productId === productId) {
          return { ...p, dailyDemandUnits: clamped };
        }
        // Keep upstream feeder mix shares synchronized when Product_ID matches
        if (
          p.lineId !== primaryDemandLineId &&
          p.productId in updatedPrimaryDemands &&
          totalPrimary > 0
        ) {
          const lineTotal = prev.productMix
            .filter((x) => x.lineId === p.lineId)
            .reduce((s, x) => s + x.dailyDemandUnits, 0);
          const share = updatedPrimaryDemands[p.productId] / totalPrimary;
          return { ...p, dailyDemandUnits: Math.round((lineTotal || totalPrimary) * share) };
        }
        return p;
      }),
    }));
  };

  const handleShiftChange = (lineId: string, shifts: number) => {
    setCommittedBanner(false);
    const clamped = Math.max(0.5, Math.min(4, shifts));
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((l) =>
        l.lineId === lineId
          ? {
              ...l,
              shiftsPerDay: clamped,
              netAvailableSecPerDay: Math.round(clamped * 7.5 * 3600),
            }
          : l
      ),
    }));
  };

  const handleBufferChange = (connId: string, wipUnits: number) => {
    setCommittedBanner(false);
    setDraft((prev) => ({
      ...prev,
      connections: prev.connections.map((c) =>
        c.id === connId ? { ...c, interLineWipUnits: Math.max(0, Math.round(wipUnits)) } : c
      ),
    }));
  };

  const handleReset = () => {
    setDraft(structuredClone(network));
    setCommittedBanner(false);
  };

  const handleCommit = () => {
    onCommitScenario({ ...draft, updatedAt: new Date().toISOString() });
    setCommittedBanner(true);
  };

  const baseSum = baselineEvaluation.summary;
  const simSum = simEvaluation.summary;

  const ltDelta = formatDelta(simSum.combinedLeadTimeDays - baseSum.combinedLeadTimeDays, 'd', false);
  const varDelta = formatDelta(simSum.valueAddedRatioPct - baseSum.valueAddedRatioPct, '%', true);
  const bnDelta = formatDelta(
    simSum.combinedBottleneckCtSec - baseSum.combinedBottleneckCtSec,
    's',
    false
  );
  const fteDelta = formatDelta(simSum.totalWeightedFte - baseSum.totalWeightedFte, ' FTE', false);

  const editableBuffers = draft.connections.filter(
    (c) => !(isExternalUpstream(c.fromLineId) && isExternalDownstream(c.toLineId))
  );

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-blue-600" />
            <span>Interactive What-If Scenario Simulator</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Adjust product mix demands, shift patterns, and inter-line WIP supermarkets to test ripple effects across every connected line before committing.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Baseline</span>
          </button>
          <button
            type="button"
            onClick={handleCommit}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply Scenario to Network</span>
          </button>
        </div>
      </div>

      {committedBanner && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Scenario applied as the active baseline for {network.name}.</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Interactive Levers (5 cols) */}
        <div className="xl:col-span-5 space-y-4">
          {/* Lever 1: Customer Product Mix Demand */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                1. Product Demand Mix ({primaryDemandLineId})
              </h3>
              <span className="text-xs font-mono font-bold text-blue-700 tabular-nums">
                Total: {Math.round(simSum.customerDailyDemand).toLocaleString()} u/day
              </span>
            </div>
            <div className="space-y-3">
              {primaryProducts.map((p) => {
                const simLine = simEvaluation.linesById[primaryDemandLineId];
                const share =
                  simLine?.products.find((sp) => sp.productId === p.productId)?.mixShare ?? 0;
                return (
                  <div key={p.productId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor={`sim-prod-${p.productId}`}
                        className="font-semibold text-slate-800"
                      >
                        <span className="font-mono font-bold text-blue-700 mr-1.5">
                          {p.productId}
                        </span>
                        {p.productName}
                      </label>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {p.dailyDemandUnits} u ({roundTo(share * 100, 1)}%)
                      </span>
                    </div>
                    <input
                      id={`sim-prod-${p.productId}`}
                      type="range"
                      min={0}
                      max={Math.max(1500, p.dailyDemandUnits * 2)}
                      step={25}
                      value={p.dailyDemandUnits}
                      onChange={(e) =>
                        handleProductDemandChange(p.productId, parseFloat(e.target.value))
                      }
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Lever 2: Line Shift Patterns */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              2. Line Shift Patterns (Capacity &amp; Takt)
            </h3>
            <div className="space-y-3">
              {draft.lines.map((l) => {
                const simLm = simEvaluation.linesById[l.lineId];
                return (
                  <div key={l.lineId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor={`sim-shift-${l.lineId}`}
                        className="font-semibold text-slate-800"
                      >
                        {l.lineName}{' '}
                        <span className="font-mono text-slate-400">({l.lineId})</span>
                      </label>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {l.shiftsPerDay} shifts · Takt {simLm ? roundTo(simLm.taktTimeSec, 1) : 0}s
                      </span>
                    </div>
                    <input
                      id={`sim-shift-${l.lineId}`}
                      type="range"
                      min={1}
                      max={3.5}
                      step={0.25}
                      value={l.shiftsPerDay}
                      onChange={(e) => handleShiftChange(l.lineId, parseFloat(e.target.value))}
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Lever 3: Inter-Line Supermarkets & Buffers */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              3. Inter-Line Supermarkets &amp; WIP Buffers
            </h3>
            <div className="space-y-3">
              {editableBuffers.map((c) => (
                <div key={c.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor={`sim-wip-${c.id}`}
                      className="font-semibold text-slate-800 font-mono"
                    >
                      {c.fromLineId} → {c.toLineId}
                    </label>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {c.interLineWipUnits.toLocaleString()} units
                    </span>
                  </div>
                  <input
                    id={`sim-wip-${c.id}`}
                    type="range"
                    min={0}
                    max={Math.max(3000, c.interLineWipUnits * 2)}
                    step={50}
                    value={c.interLineWipUnits}
                    onChange={(e) => handleBufferChange(c.id, parseFloat(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right: Baseline vs Simulated Impact Panel (7 cols) */}
        <div className="xl:col-span-7 space-y-4">
          {/* Delta KPI Cards */}
          <section
            aria-label="Simulated vs Baseline KPI Deltas"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Critical-Path Lead Time
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {roundTo(simSum.combinedLeadTimeDays, 2)}d
                </span>
                <span className={`text-xs font-mono font-extrabold tabular-nums ${ltDelta.tone}`}>
                  {ltDelta.text} vs {roundTo(baseSum.combinedLeadTimeDays, 2)}d
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Value-Added Ratio (VAR %)
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {roundTo(simSum.valueAddedRatioPct, 3)}%
                </span>
                <span className={`text-xs font-mono font-extrabold tabular-nums ${varDelta.tone}`}>
                  {varDelta.text}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                System Bottleneck CT vs Customer Takt
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {roundTo(simSum.combinedBottleneckCtSec, 1)}s{' '}
                  <span className="text-xs font-semibold text-slate-500">
                    / {roundTo(simSum.customerTaktSec, 1)}s
                  </span>
                </span>
                <span className={`text-xs font-mono font-extrabold tabular-nums ${bnDelta.tone}`}>
                  {bnDelta.text}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Total Weighted FTEs (Peak HC)
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {roundTo(simSum.totalWeightedFte, 2)}{' '}
                  <span className="text-xs font-semibold text-slate-500">
                    (Peak {roundTo(simSum.totalPeakShiftHeadcount, 1)})
                  </span>
                </span>
                <span className={`text-xs font-mono font-extrabold tabular-nums ${fteDelta.tone}`}>
                  {fteDelta.text}
                </span>
              </div>
            </div>
          </section>

          {/* Starvation Risk Status Change */}
          <section
            className={`border rounded-xl p-4 ${
              simSum.hasStarvationRisk
                ? 'bg-red-50/70 border-red-200'
                : 'bg-emerald-50/60 border-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {simSum.hasStarvationRisk ? (
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                <span
                  className={`text-xs font-extrabold ${
                    simSum.hasStarvationRisk ? 'text-red-800' : 'text-emerald-800'
                  }`}
                >
                  {simSum.hasStarvationRisk
                    ? `Simulated State: ${simSum.synchronizationAlerts.filter((a) => a.severity === 'critical').length} Critical Synchronization Alert(s)`
                    : 'Simulated State: All Feeder & Main Lines Synchronized to Takt'}
                </span>
              </div>
              {baseSum.hasStarvationRisk && !simSum.hasStarvationRisk && (
                <span className="text-xs font-extrabold text-emerald-700">
                  Starvation Risk Resolved
                </span>
              )}
            </div>
            {simSum.synchronizationAlerts.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-slate-700">
                {simSum.synchronizationAlerts.map((a) => (
                  <li key={a.id}>· {a.message}</li>
                ))}
              </ul>
            )}
          </section>

          {/* Per-Line Ripple Comparison Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Line-by-Line Ripple Effect (Baseline → Simulated)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2 px-3">Line</th>
                    <th className="py-2 px-3 text-right">Demand (u/d)</th>
                    <th className="py-2 px-3 text-right">Line Takt</th>
                    <th className="py-2 px-3 text-right">Bottleneck CT</th>
                    <th className="py-2 px-3 text-right">Takt Util %</th>
                    <th className="py-2 px-3 text-right">Line LT (d)</th>
                    <th className="py-2 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {simEvaluation.orderedLines.map((simLm) => {
                    const baseLm = baselineEvaluation.linesById[simLm.line.lineId];
                    const statusColor =
                      simLm.status === 'over_takt'
                        ? 'text-red-600 font-extrabold'
                        : simLm.status === 'near_takt'
                          ? 'text-amber-700 font-bold'
                          : 'text-emerald-700 font-bold';

                    return (
                      <tr key={simLm.line.lineId} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 font-sans font-bold text-slate-900">
                          {simLm.line.lineName}
                          <div className="text-[10.5px] font-mono font-normal text-slate-400">
                            {simLm.line.lineId}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-800">
                          {Math.round(simLm.effectiveDailyDemand).toLocaleString()}
                          {baseLm &&
                            Math.abs(simLm.effectiveDailyDemand - baseLm.effectiveDailyDemand) >=
                              1 && (
                              <div className="text-[10px] text-slate-400">
                                was {Math.round(baseLm.effectiveDailyDemand).toLocaleString()}
                              </div>
                            )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                          {roundTo(simLm.taktTimeSec, 1)}s
                          {baseLm &&
                            Math.abs(simLm.taktTimeSec - baseLm.taktTimeSec) >= 0.1 && (
                              <div className="text-[10px] text-slate-400">
                                was {roundTo(baseLm.taktTimeSec, 1)}s
                              </div>
                            )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-900">
                          {roundTo(simLm.bottleneckCtSec, 1)}s
                          <div className="text-[10px] text-slate-400">
                            Eff {roundTo(simLm.bottleneckEffectiveCtSec, 1)}s
                          </div>
                        </td>
                        <td className={`py-2.5 px-3 text-right ${statusColor}`}>
                          {roundTo(simLm.taktUtilizationPct, 1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-800">
                          {roundTo(simLm.totalLeadTimeDays, 2)}d
                        </td>
                        <td className={`py-2.5 px-3 text-right font-sans uppercase text-[10.5px] ${statusColor}`}>
                          {simLm.status === 'over_takt'
                            ? simLm.bottleneckCtSec > simLm.taktTimeSec
                              ? 'Over Takt'
                              : 'Eff. Over Takt'
                            : simLm.status === 'near_takt'
                              ? 'Near Takt'
                              : 'Balanced'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
