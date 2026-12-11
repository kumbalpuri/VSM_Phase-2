import React, { useMemo } from 'react';
import { Plus, Trash2, Sparkles } from 'lucide-react';
import {
  ProductionLine,
  ProductMixItem,
  StationInputRow,
  StationProductMetrics,
} from '../types/multiLine';
import { FlowType, InventoryBuffer, ProcessStep, ValueStreamMap } from '../types/vsm';
import { evaluateSingleLine, roundTo } from '../utils/multiLineMath';

export interface SingleLineMixedModelState {
  enabled: boolean;
  products: ProductMixItem[];
  stationInputs: StationInputRow[];
}

interface SingleLineProductMixPanelProps {
  map: ValueStreamMap;
  onApplyAggregatedToMap: (nextMap: ValueStreamMap) => void;
}

const SINGLE_LINE_ID = 'L1_SINGLE';

function mapVsmFlowToStationFlow(flow?: FlowType): 'push' | 'pull' | 'fifo' {
  if (flow === 'fifo') return 'fifo';
  if (flow === 'supermarket' || flow === 'pull_kanban' || flow === 'pull_conwip') return 'pull';
  return 'push';
}

function mapStationFlowToVsmFlow(flow: 'push' | 'pull' | 'fifo'): FlowType {
  if (flow === 'fifo') return 'fifo';
  if (flow === 'pull') return 'supermarket';
  return 'push';
}

export function getOrBuildSingleLineMixedState(map: ValueStreamMap): SingleLineMixedModelState {
  const existing = (map as ValueStreamMap & { mixedModel?: SingleLineMixedModelState }).mixedModel;
  if (existing && existing.products.length > 0 && existing.stationInputs.length > 0) {
    return existing;
  }

  const dailyDemand = Math.max(1, map.demand.dailyDemandUnits || 1000);
  const p1Demand = Math.round(dailyDemand * 0.6);
  const p2Demand = Math.max(0, dailyDemand - p1Demand);

  const products: ProductMixItem[] = [
    {
      lineId: SINGLE_LINE_ID,
      productId: 'P1',
      productName: `${map.productFamily || 'Standard'} — Variant A`,
      dailyDemandUnits: p1Demand,
    },
    {
      lineId: SINGLE_LINE_ID,
      productId: 'P2',
      productName: `${map.productFamily || 'Standard'} — Variant B`,
      dailyDemandUnits: p2Demand,
    },
  ];

  const stationInputs: StationInputRow[] = map.processes.map((proc, idx) => {
    const buf = map.buffers.find((b) => b.afterProcessId === proc.id);
    const wip = buf ? buf.wipQuantity : 0;
    const baseMetrics: StationProductMetrics = {
      cycleTimeSec: proc.cycleTimeSeconds,
      changeoverSec: proc.changeoverSeconds,
      uptimePct: proc.uptimePercent,
      qualityPct: proc.qualityPercent,
      operators: proc.operatorsCount,
      wipAfterStepUnits: wip,
    };
    return {
      id: proc.id,
      lineId: SINGLE_LINE_ID,
      stepOrder: (idx + 1) * 10,
      processName: proc.name,
      flowMode: mapVsmFlowToStationFlow(buf?.flowType),
      productMetrics: {
        P1: { ...baseMetrics },
        P2: { ...baseMetrics },
      },
    };
  });

  return {
    enabled: Boolean(existing?.enabled),
    products,
    stationInputs,
  };
}

export function applyMixedModelToSingleLineMap(
  map: ValueStreamMap,
  mixedState: SingleLineMixedModelState
): ValueStreamMap {
  const netShiftSec = Math.max(
    1,
    map.demand.shiftsPerDay *
      (map.demand.hoursPerShift * 3600 - map.demand.breaksCount * map.demand.breakMinutesEach * 60)
  );

  const line: ProductionLine = {
    lineId: SINGLE_LINE_ID,
    lineName: map.title,
    lineType: 'main_assembly',
    shiftsPerDay: map.demand.shiftsPerDay,
    netAvailableSecPerDay: netShiftSec,
  };

  const evaluated = evaluateSingleLine(line, mixedState.products, mixedState.stationInputs);
  const dailyDemandUnits = Math.max(1, Math.round(evaluated.baseDailyDemand));

  const nextProcesses: ProcessStep[] = evaluated.stations.map((st, idx) => {
    const existingProc = map.processes.find((p) => p.id === st.id);
    return {
      id: existingProc?.id || st.id,
      order: idx + 1,
      name: st.processName,
      type: st.operators < 1 ? 'shared' : 'dedicated',
      cycleTimeSeconds: roundTo(st.cycleTimeSec, 2),
      changeoverSeconds: roundTo(st.changeoverSec, 2),
      uptimePercent: roundTo(st.uptimePct, 2),
      qualityPercent: roundTo(st.qualityPct, 2),
      operatorsCount: roundTo(st.operators, 2),
      batchSize: existingProc?.batchSize ?? 1,
      notes: existingProc?.notes,
      x: existingProc?.x,
      y: existingProc?.y,
    };
  });

  const rawMatBuffer = map.buffers.find((b) => b.afterProcessId === 'raw_materials');
  const nextBuffers: InventoryBuffer[] = [
    ...(rawMatBuffer ? [rawMatBuffer] : []),
    ...evaluated.stations.slice(0, -1).map((st, idx) => {
      const existingBuf = map.buffers.find((b) => b.afterProcessId === nextProcesses[idx].id);
      const wip = roundTo(st.wipAfterStepUnits, 1);
      return {
        id: existingBuf?.id || `buf-${nextProcesses[idx].id}-${idx}`,
        afterProcessId: nextProcesses[idx].id,
        wipQuantity: wip,
        calculatedDays: roundTo(wip / dailyDemandUnits, 2),
        flowType: mapStationFlowToVsmFlow(st.flowMode),
        kanbanCardsCount: existingBuf?.kanbanCardsCount,
        safetyStockDays: existingBuf?.safetyStockDays,
        x: existingBuf?.x,
        y: existingBuf?.y,
      };
    }),
  ];

  const nextMap: ValueStreamMap & { mixedModel?: SingleLineMixedModelState } = {
    ...map,
    demand: {
      ...map.demand,
      dailyDemandUnits,
    },
    processes: nextProcesses,
    buffers: nextBuffers,
    mixedModel: mixedState,
  };

  return nextMap;
}

export const SingleLineProductMixPanel: React.FC<SingleLineProductMixPanelProps> = ({
  map,
  onApplyAggregatedToMap,
}) => {
  const mixedState = useMemo(() => getOrBuildSingleLineMixedState(map), [map]);

  const netShiftSec = Math.max(
    1,
    map.demand.shiftsPerDay *
      (map.demand.hoursPerShift * 3600 - map.demand.breaksCount * map.demand.breakMinutesEach * 60)
  );

  const evaluated = useMemo(
    () =>
      evaluateSingleLine(
        {
          lineId: SINGLE_LINE_ID,
          lineName: map.title,
          lineType: 'main_assembly',
          shiftsPerDay: map.demand.shiftsPerDay,
          netAvailableSecPerDay: netShiftSec,
        },
        mixedState.products,
        mixedState.stationInputs
      ),
    [map.title, map.demand.shiftsPerDay, netShiftSec, mixedState]
  );

  const commitState = (next: SingleLineMixedModelState) => {
    onApplyAggregatedToMap(applyMixedModelToSingleLineMap(map, next));
  };

  const handleAddProduct = () => {
    const existing = new Set(mixedState.products.map((p) => p.productId));
    let n = mixedState.products.length + 1;
    while (existing.has(`P${n}`)) n += 1;
    const pid = `P${n}`;

    const nextProducts: ProductMixItem[] = [
      ...mixedState.products,
      {
        lineId: SINGLE_LINE_ID,
        productId: pid,
        productName: `Product Variant ${n}`,
        dailyDemandUnits: 200,
      },
    ];
    const nextStations = mixedState.stationInputs.map((st) => {
      const sample = Object.values(st.productMetrics)[0] || {
        cycleTimeSec: 40,
        changeoverSec: 180,
        uptimePct: 95,
        qualityPct: 99,
        operators: 1,
        wipAfterStepUnits: 50,
      };
      return {
        ...st,
        productMetrics: {
          ...st.productMetrics,
          [pid]: { ...sample },
        },
      };
    });

    commitState({ enabled: true, products: nextProducts, stationInputs: nextStations });
  };

  const handleDeleteProduct = (pid: string) => {
    if (mixedState.products.length <= 1) return;
    const nextProducts = mixedState.products.filter((p) => p.productId !== pid);
    const nextStations = mixedState.stationInputs.map((st) => {
      const pm = { ...st.productMetrics };
      delete pm[pid];
      return { ...st, productMetrics: pm };
    });
    commitState({ enabled: true, products: nextProducts, stationInputs: nextStations });
  };

  const handleUpdateProduct = (pid: string, patch: Partial<ProductMixItem>) => {
    const nextProducts = mixedState.products.map((p) =>
      p.productId === pid ? { ...p, ...patch } : p
    );
    commitState({ ...mixedState, enabled: true, products: nextProducts });
  };

  const handleUpdateMetric = (
    stationId: string,
    pid: string,
    field: keyof StationProductMetrics,
    value: number
  ) => {
    const nextStations = mixedState.stationInputs.map((st) => {
      if (st.id !== stationId) return st;
      const prev = st.productMetrics[pid] || {
        cycleTimeSec: 0,
        changeoverSec: 0,
        uptimePct: 95,
        qualityPct: 99,
        operators: 0,
        wipAfterStepUnits: 0,
      };
      return {
        ...st,
        productMetrics: {
          ...st.productMetrics,
          [pid]: {
            ...prev,
            [field]: Number.isFinite(value) ? Math.max(0, value) : 0,
          },
        },
      };
    });
    commitState({ ...mixedState, enabled: true, stationInputs: nextStations });
  };

  return (
    <div className="space-y-5">
      {/* Product Mix Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span>Single-Line Mixed-Model Product Mix</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Define N product variants and daily demands. Equipment metrics use active-only mix weighting (CT = 0 skips station); Operators &amp; WIP use full-plan mix weighting and sync directly into your VSM Diagram.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddProduct}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Product</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className="py-2 px-3">Product_ID</th>
                <th className="py-2 px-3">Product_Name</th>
                <th className="py-2 px-3 text-right">Daily Demand (u)</th>
                <th className="py-2 px-3 text-right">Mix Share</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mixedState.products.map((prod) => {
                const cp = evaluated.products.find((p) => p.productId === prod.productId);
                return (
                  <tr key={prod.productId} className="hover:bg-slate-50/60">
                    <td className="py-2 px-3 font-mono font-bold text-blue-700">
                      {prod.productId}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        aria-label={`Product Name ${prod.productId}`}
                        value={prod.productName}
                        onChange={(e) =>
                          handleUpdateProduct(prod.productId, { productName: e.target.value })
                        }
                        className="w-64 font-semibold text-xs px-2 py-1 border border-slate-200 rounded bg-white"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="10"
                        aria-label={`Daily Demand ${prod.productId}`}
                        value={prod.dailyDemandUnits}
                        onChange={(e) =>
                          handleUpdateProduct(prod.productId, {
                            dailyDemandUnits: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="w-28 text-right font-mono text-xs px-2 py-1 border border-slate-200 rounded bg-white"
                      />
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {cp ? `${roundTo(cp.mixShare * 100, 1)}%` : '0%'}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(prod.productId)}
                        disabled={mixedState.products.length <= 1}
                        aria-label={`Delete product ${prod.productId}`}
                        className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-700 tabular-nums">
          <span>
            Total Demand: <strong className="text-slate-900">{Math.round(evaluated.baseDailyDemand).toLocaleString()} u/d</strong> · Takt:{' '}
            <strong className="text-blue-700">{roundTo(evaluated.taktTimeSec, 1)}s</strong>
          </span>
          <span>
            Weighted FTE: <strong className="text-slate-900">{roundTo(evaluated.totalWeightedFte, 2)}</strong> · Peak Shift Headcount:{' '}
            <strong className="text-slate-900">{roundTo(evaluated.peakShiftHeadcount, 1)}</strong>
          </span>
        </div>
      </div>

      {/* Station-by-Product Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-sm font-extrabold text-slate-900">
            Station-by-Product Matrix (Auto-Syncs to Single-Line VSM)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Set Cycle Time = 0 for products that bypass a station. Aggregated values automatically update your Process Steps and WIP buffers.
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          {mixedState.stationInputs.map((st) => {
            const comp = evaluated.stations.find((cs) => cs.id === st.id);
            return (
              <div key={st.id} className="p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    <span className="font-mono text-slate-500 mr-1.5">#{st.stepOrder}</span>
                    {st.processName}
                  </div>
                  {comp && (
                    <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                      Weighted: <strong className="text-slate-900">CT {roundTo(comp.cycleTimeSec, 1)}s</strong> · Eff {roundTo(comp.effectiveCycleTimeSec, 1)}s ·{' '}
                      <strong className="text-slate-900">{roundTo(comp.operators, 2)} FTE</strong> · WIP {roundTo(comp.wipAfterStepUnits, 1)}u
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs border border-slate-200 rounded">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-1.5 px-2">Product</th>
                        <th className="py-1.5 px-2 text-right">CT (s)</th>
                        <th className="py-1.5 px-2 text-right">CO (s)</th>
                        <th className="py-1.5 px-2 text-right">Uptime %</th>
                        <th className="py-1.5 px-2 text-right">Quality %</th>
                        <th className="py-1.5 px-2 text-right">Operators</th>
                        <th className="py-1.5 px-2 text-right">WIP (u)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {mixedState.products.map((prod) => {
                        const m = st.productMetrics[prod.productId] || {
                          cycleTimeSec: 0,
                          changeoverSec: 0,
                          uptimePct: 95,
                          qualityPct: 99,
                          operators: 0,
                          wipAfterStepUnits: 0,
                        };
                        const skipped = m.cycleTimeSec <= 0;
                        return (
                          <tr key={prod.productId} className={skipped ? 'bg-slate-50 text-slate-400' : ''}>
                            <td className="py-1.5 px-2 font-semibold text-slate-800 whitespace-nowrap">
                              <span className="font-mono font-bold text-blue-700 mr-1">{prod.productId}</span>
                              {prod.productName}
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={m.cycleTimeSec}
                                onChange={(e) =>
                                  handleUpdateMetric(st.id, prod.productId, 'cycleTimeSec', parseFloat(e.target.value))
                                }
                                className="w-16 text-right font-mono text-xs px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-900"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min="0"
                                step="30"
                                disabled={skipped}
                                value={m.changeoverSec}
                                onChange={(e) =>
                                  handleUpdateMetric(st.id, prod.productId, 'changeoverSec', parseFloat(e.target.value))
                                }
                                className="w-16 text-right font-mono text-xs px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.5"
                                disabled={skipped}
                                value={m.uptimePct}
                                onChange={(e) =>
                                  handleUpdateMetric(st.id, prod.productId, 'uptimePct', parseFloat(e.target.value))
                                }
                                className="w-16 text-right font-mono text-xs px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                disabled={skipped}
                                value={m.qualityPct}
                                onChange={(e) =>
                                  handleUpdateMetric(st.id, prod.productId, 'qualityPct', parseFloat(e.target.value))
                                }
                                className="w-16 text-right font-mono text-xs px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                disabled={skipped}
                                value={m.operators}
                                onChange={(e) =>
                                  handleUpdateMetric(st.id, prod.productId, 'operators', parseFloat(e.target.value))
                                }
                                className="w-14 text-right font-mono text-xs px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <input
                                type="number"
                                min="0"
                                step="10"
                                disabled={skipped}
                                value={m.wipAfterStepUnits}
                                onChange={(e) =>
                                  handleUpdateMetric(st.id, prod.productId, 'wipAfterStepUnits', parseFloat(e.target.value))
                                }
                                className="w-16 text-right font-mono text-xs px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
