import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  ConnectionType,
  InterLineFlowMode,
  LineConnection,
  LineType,
  MultiLineEvaluationResult,
  MultiLineNetwork,
  ProductionLine,
  ProductMixItem,
  StationFlowMode,
  StationInputRow,
  StationProductMetrics,
} from '../../types/multiLine';
import { roundTo } from '../../utils/multiLineMath';

export type DataEditorSubTab = 'lines' | 'connections' | 'products' | 'stations';

interface MultiLineDataEditorProps {
  network: MultiLineNetwork;
  evaluation: MultiLineEvaluationResult;
  initialSubTab?: DataEditorSubTab;
  initialLineId?: string;
  onChangeNetwork: (updated: MultiLineNetwork) => void;
}

const DEFAULT_PRODUCT_METRICS: StationProductMetrics = {
  cycleTimeSec: 45,
  changeoverSec: 240,
  uptimePct: 94,
  qualityPct: 99,
  operators: 1.0,
  wipAfterStepUnits: 50,
};

export const MultiLineDataEditor: React.FC<MultiLineDataEditorProps> = ({
  network,
  evaluation,
  initialSubTab = 'stations',
  initialLineId,
  onChangeNetwork,
}) => {
  const [subTab, setSubTab] = useState<DataEditorSubTab>(initialSubTab);
  const [selectedLineId, setSelectedLineId] = useState<string>(
    initialLineId || network.lines[0]?.lineId || ''
  );

  const activeLineId = useMemo(() => {
    if (network.lines.some((l) => l.lineId === selectedLineId)) {
      return selectedLineId;
    }
    return network.lines[0]?.lineId || '';
  }, [network.lines, selectedLineId]);

  const activeLineProducts = useMemo(
    () => network.productMix.filter((p) => p.lineId === activeLineId),
    [network.productMix, activeLineId]
  );

  const activeLineStations = useMemo(
    () =>
      network.stationInputs
        .filter((s) => s.lineId === activeLineId)
        .sort((a, b) => a.stepOrder - b.stepOrder),
    [network.stationInputs, activeLineId]
  );

  const activeLineEval = evaluation.linesById[activeLineId];

  const updateNetwork = (patch: Partial<MultiLineNetwork>) => {
    onChangeNetwork({
      ...network,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  // === Lines CRUD ===
  const handleAddLine = () => {
    const idx = network.lines.length + 1;
    let newId = `L${idx}_NEW`;
    let suffix = idx;
    while (network.lines.some((l) => l.lineId === newId)) {
      suffix += 1;
      newId = `L${suffix}_NEW`;
    }
    const newLine: ProductionLine = {
      lineId: newId,
      lineName: `Production Line ${idx}`,
      lineType: 'feeder_subassembly',
      shiftsPerDay: 3.0,
      netAvailableSecPerDay: 81000,
    };
    const defaultProduct: ProductMixItem = {
      lineId: newId,
      productId: 'P1',
      productName: 'Standard Part',
      dailyDemandUnits: 1000,
    };
    const defaultStation: StationInputRow = {
      id: `st-${newId}-${Date.now()}`,
      lineId: newId,
      stepOrder: 10,
      processName: 'OP-10 Primary Process',
      flowMode: 'fifo',
      productMetrics: {
        P1: { ...DEFAULT_PRODUCT_METRICS },
      },
    };
    updateNetwork({
      lines: [...network.lines, newLine],
      productMix: [...network.productMix, defaultProduct],
      stationInputs: [...network.stationInputs, defaultStation],
    });
    setSelectedLineId(newId);
  };

  const handleUpdateLine = (index: number, patch: Partial<ProductionLine>) => {
    const oldLine = network.lines[index];
    if (!oldLine) return;
    const nextLines = [...network.lines];
    const updatedLine = { ...oldLine, ...patch };
    nextLines[index] = updatedLine;

    // Cascade Line_ID rename if Line_ID changed and is non-empty/unique
    if (patch.lineId && patch.lineId !== oldLine.lineId) {
      const cleanId = patch.lineId.trim();
      if (!cleanId || network.lines.some((l, i) => i !== index && l.lineId === cleanId)) {
        return;
      }
      updatedLine.lineId = cleanId;
      updateNetwork({
        lines: nextLines,
        connections: network.connections.map((c) => ({
          ...c,
          fromLineId: c.fromLineId === oldLine.lineId ? cleanId : c.fromLineId,
          toLineId: c.toLineId === oldLine.lineId ? cleanId : c.toLineId,
        })),
        productMix: network.productMix.map((p) =>
          p.lineId === oldLine.lineId ? { ...p, lineId: cleanId } : p
        ),
        stationInputs: network.stationInputs.map((s) =>
          s.lineId === oldLine.lineId ? { ...s, lineId: cleanId } : s
        ),
      });
      if (selectedLineId === oldLine.lineId) setSelectedLineId(cleanId);
      return;
    }

    updateNetwork({ lines: nextLines });
  };

  const handleDeleteLine = (lineId: string) => {
    if (network.lines.length <= 1) return;
    updateNetwork({
      lines: network.lines.filter((l) => l.lineId !== lineId),
      connections: network.connections.filter(
        (c) => c.fromLineId !== lineId && c.toLineId !== lineId
      ),
      productMix: network.productMix.filter((p) => p.lineId !== lineId),
      stationInputs: network.stationInputs.filter((s) => s.lineId !== lineId),
    });
  };

  // === Connections CRUD ===
  const handleAddConnection = () => {
    const first = network.lines[0]?.lineId || 'SUPPLIER';
    const last = network.lines[network.lines.length - 1]?.lineId || 'CUSTOMER';
    const newConn: LineConnection = {
      id: `conn-${Date.now()}`,
      fromLineId: first,
      toLineId: first === last ? 'CUSTOMER' : last,
      connectionType: 'sequential',
      splitRatioOrBomQty: 1,
      interLineWipUnits: 500,
      interLineFlowMode: 'pull_supermarket',
      transferLeadTimeSec: 1200,
    };
    updateNetwork({ connections: [...network.connections, newConn] });
  };

  const handleUpdateConnection = (id: string, patch: Partial<LineConnection>) => {
    updateNetwork({
      connections: network.connections.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const handleDeleteConnection = (id: string) => {
    updateNetwork({
      connections: network.connections.filter((c) => c.id !== id),
    });
  };

  // === Product Mix CRUD ===
  const handleAddProduct = () => {
    if (!activeLineId) return;
    const existingIds = new Set(activeLineProducts.map((p) => p.productId));
    let n = activeLineProducts.length + 1;
    while (existingIds.has(`P${n}`)) n += 1;
    const newPid = `P${n}`;

    const newItem: ProductMixItem = {
      lineId: activeLineId,
      productId: newPid,
      productName: `Product Variant ${n}`,
      dailyDemandUnits: 200,
    };

    const nextStations = network.stationInputs.map((st) => {
      if (st.lineId !== activeLineId) return st;
      return {
        ...st,
        productMetrics: {
          ...st.productMetrics,
          [newPid]: { ...DEFAULT_PRODUCT_METRICS },
        },
      };
    });

    updateNetwork({
      productMix: [...network.productMix, newItem],
      stationInputs: nextStations,
    });
  };

  const handleUpdateProduct = (
    lineId: string,
    productId: string,
    patch: Partial<ProductMixItem>
  ) => {
    updateNetwork({
      productMix: network.productMix.map((p) =>
        p.lineId === lineId && p.productId === productId ? { ...p, ...patch } : p
      ),
    });
  };

  const handleDeleteProduct = (lineId: string, productId: string) => {
    if (activeLineProducts.length <= 1) return;
    updateNetwork({
      productMix: network.productMix.filter(
        (p) => !(p.lineId === lineId && p.productId === productId)
      ),
      stationInputs: network.stationInputs.map((st) => {
        if (st.lineId !== lineId) return st;
        const copy = { ...st.productMetrics };
        delete copy[productId];
        return { ...st, productMetrics: copy };
      }),
    });
  };

  // === Station Matrix CRUD ===
  const handleAddStation = () => {
    if (!activeLineId) return;
    const maxOrder = activeLineStations.reduce((m, s) => Math.max(m, s.stepOrder), 0);
    const productMetrics: Record<string, StationProductMetrics> = {};
    for (const p of activeLineProducts) {
      productMetrics[p.productId] = { ...DEFAULT_PRODUCT_METRICS };
    }
    const newStation: StationInputRow = {
      id: `st-${activeLineId}-${Date.now()}`,
      lineId: activeLineId,
      stepOrder: maxOrder + 10,
      processName: `OP-${maxOrder + 10} New Workstation`,
      flowMode: 'fifo',
      productMetrics,
    };
    updateNetwork({ stationInputs: [...network.stationInputs, newStation] });
  };

  const handleUpdateStationBase = (id: string, patch: Partial<StationInputRow>) => {
    updateNetwork({
      stationInputs: network.stationInputs.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const handleUpdateStationProductMetric = (
    stationId: string,
    productId: string,
    field: keyof StationProductMetrics,
    value: number
  ) => {
    updateNetwork({
      stationInputs: network.stationInputs.map((s) => {
        if (s.id !== stationId) return s;
        const existing = s.productMetrics[productId] || { ...DEFAULT_PRODUCT_METRICS };
        return {
          ...s,
          productMetrics: {
            ...s.productMetrics,
            [productId]: {
              ...existing,
              [field]: Number.isFinite(value) ? Math.max(0, value) : 0,
            },
          },
        };
      }),
    });
  };

  const handleDeleteStation = (id: string) => {
    if (activeLineStations.length <= 1) return;
    updateNetwork({
      stationInputs: network.stationInputs.filter((s) => s.id !== id),
    });
  };

  const fromOptions = ['SUPPLIER', 'RAW_MATERIAL', ...network.lines.map((l) => l.lineId)];
  const toOptions = [...network.lines.map((l) => l.lineId), 'CUSTOMER', 'FINISHED_GOODS'];

  return (
    <div className="space-y-4">
      {/* Sub-navigation for the 3-level data model */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <div
          role="tablist"
          aria-label="Multi-Line Data Tables"
          className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs font-semibold"
        >
          {(
            [
              { id: 'lines', label: `1. Lines (${network.lines.length})` },
              { id: 'connections', label: `2. Connections (${network.connections.length})` },
              { id: 'products', label: '3. Product Mix' },
              { id: 'stations', label: '4. Station-by-Product Matrix' },
            ] as Array<{ id: DataEditorSubTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={subTab === t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white text-slate-900 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(subTab === 'products' || subTab === 'stations') && (
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span>Active Line:</span>
            <select
              value={activeLineId}
              onChange={(e) => setSelectedLineId(e.target.value)}
              className="text-xs font-bold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {network.lines.map((l) => (
                <option key={l.lineId} value={l.lineId}>
                  {l.lineId} — {l.lineName}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* TAB 1: LINES */}
      {subTab === 'lines' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Level 1: Production Lines (Lines)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure each production line&apos;s topology role, daily shifts, and net available operating seconds.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddLine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Production Line</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-3">Line_ID</th>
                  <th className="py-2.5 px-3">Line_Name</th>
                  <th className="py-2.5 px-3">Line_Type</th>
                  <th className="py-2.5 px-3 text-right">Shifts / Day</th>
                  <th className="py-2.5 px-3 text-right">Net Available (sec/day)</th>
                  <th className="py-2.5 px-3 text-right">Computed Takt</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {network.lines.map((line, idx) => {
                  const lm = evaluation.linesById[line.lineId];
                  return (
                    <tr key={line.lineId} className="hover:bg-slate-50/60">
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Line ID for ${line.lineName}`}
                          value={line.lineId}
                          onChange={(e) => handleUpdateLine(idx, { lineId: e.target.value })}
                          className="w-28 font-mono font-bold text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Line Name for ${line.lineId}`}
                          value={line.lineName}
                          onChange={(e) => handleUpdateLine(idx, { lineName: e.target.value })}
                          className="w-56 font-semibold text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`Line Type for ${line.lineId}`}
                          value={line.lineType}
                          onChange={(e) =>
                            handleUpdateLine(idx, { lineType: e.target.value as LineType })
                          }
                          className="text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="feeder_subassembly">feeder_subassembly</option>
                          <option value="parallel_sister">parallel_sister</option>
                          <option value="main_assembly">main_assembly</option>
                        </select>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          aria-label={`Shifts per day for ${line.lineId}`}
                          value={line.shiftsPerDay}
                          onChange={(e) => {
                            const shifts = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                            handleUpdateLine(idx, {
                              shiftsPerDay: shifts,
                              netAvailableSecPerDay: Math.round(shifts * 7.5 * 3600),
                            });
                          }}
                          className="w-20 text-right font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          step="900"
                          min="600"
                          aria-label={`Net available seconds per day for ${line.lineId}`}
                          value={line.netAvailableSecPerDay}
                          onChange={(e) =>
                            handleUpdateLine(idx, {
                              netAvailableSecPerDay: Math.max(
                                600,
                                parseFloat(e.target.value) || 600
                              ),
                            })
                          }
                          className="w-28 text-right font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-blue-700 tabular-nums">
                        {lm ? `${roundTo(lm.taktTimeSec, 1)}s` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteLine(line.lineId)}
                          disabled={network.lines.length <= 1}
                          aria-label={`Delete line ${line.lineName}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: LINE CONNECTIONS */}
      {subTab === 'connections' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Level 1: Line Topology &amp; Buffers (Line_Connections)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Define Sequential, Parallel Split (decimal share e.g. 0.60), or Converging Merge (BOM qty per parent) edges and inter-line supermarkets.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddConnection}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Connection</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-3">From_Line_ID</th>
                  <th className="py-2.5 px-3">To_Line_ID</th>
                  <th className="py-2.5 px-3">Connection_Type</th>
                  <th className="py-2.5 px-3 text-right">Split / BOM Qty</th>
                  <th className="py-2.5 px-3 text-right">Inter-Line WIP (u)</th>
                  <th className="py-2.5 px-3">Flow Mode</th>
                  <th className="py-2.5 px-3 text-right">Transfer LT (s)</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {network.connections.map((conn) => (
                  <tr key={conn.id} className="hover:bg-slate-50/60">
                    <td className="py-2 px-3">
                      <select
                        aria-label={`From line for connection ${conn.id}`}
                        value={conn.fromLineId}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, { fromLineId: e.target.value })
                        }
                        className="font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      >
                        {fromOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`To line for connection ${conn.id}`}
                        value={conn.toLineId}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, { toLineId: e.target.value })
                        }
                        className="font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      >
                        {toOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`Connection type for ${conn.id}`}
                        value={conn.connectionType}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, {
                            connectionType: e.target.value as ConnectionType,
                          })
                        }
                        className="text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      >
                        <option value="sequential">sequential</option>
                        <option value="parallel_split">parallel_split</option>
                        <option value="converging_merge">converging_merge</option>
                      </select>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        step="0.05"
                        min="0.05"
                        aria-label={`Split ratio or BOM qty for ${conn.id}`}
                        value={conn.splitRatioOrBomQty}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, {
                            splitRatioOrBomQty: Math.max(0.01, parseFloat(e.target.value) || 1),
                          })
                        }
                        className="w-20 text-right font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        step="50"
                        min="0"
                        aria-label={`Inter-line WIP units for ${conn.id}`}
                        value={conn.interLineWipUnits}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, {
                            interLineWipUnits: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="w-24 text-right font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`Flow mode for ${conn.id}`}
                        value={conn.interLineFlowMode}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, {
                            interLineFlowMode: e.target.value as InterLineFlowMode,
                          })
                        }
                        className="text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      >
                        <option value="pull_supermarket">pull_supermarket</option>
                        <option value="fifo">fifo</option>
                        <option value="push">push</option>
                      </select>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        step="300"
                        min="0"
                        aria-label={`Transfer lead time seconds for ${conn.id}`}
                        value={conn.transferLeadTimeSec}
                        onChange={(e) =>
                          handleUpdateConnection(conn.id, {
                            transferLeadTimeSec: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="w-24 text-right font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteConnection(conn.id)}
                        aria-label={`Delete connection ${conn.fromLineId} to ${conn.toLineId}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: PRODUCT MIX */}
      {subTab === 'products' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Level 2: Product Mix — {activeLineId} (Product_Mix)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mix shares (w) are automatically computed from daily demands and drive active-only &amp; full-plan station aggregation.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddProduct}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Product Variant</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-3">Product_ID</th>
                  <th className="py-2.5 px-3">Product_Name</th>
                  <th className="py-2.5 px-3 text-right">Base Daily Demand (u)</th>
                  <th className="py-2.5 px-3 text-right">Derived Mix_Share</th>
                  <th className="py-2.5 px-3 text-right">Propagated Demand (u)</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeLineProducts.map((prod) => {
                  const computed = activeLineEval?.products.find(
                    (cp) => cp.productId === prod.productId
                  );
                  return (
                    <tr key={`${prod.lineId}-${prod.productId}`} className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-mono font-bold text-blue-700">
                        {prod.productId}
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Product name for ${prod.productId}`}
                          value={prod.productName}
                          onChange={(e) =>
                            handleUpdateProduct(prod.lineId, prod.productId, {
                              productName: e.target.value,
                            })
                          }
                          className="w-64 font-semibold text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="10"
                          aria-label={`Daily demand for ${prod.productName}`}
                          value={prod.dailyDemandUnits}
                          onChange={(e) =>
                            handleUpdateProduct(prod.lineId, prod.productId, {
                              dailyDemandUnits: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-28 text-right font-mono text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {computed ? `${roundTo(computed.mixShare * 100, 1)}%` : '0%'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700 tabular-nums">
                        {computed ? Math.round(computed.effectiveDailyDemandUnits).toLocaleString() : 0}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(prod.lineId, prod.productId)}
                          disabled={activeLineProducts.length <= 1}
                          aria-label={`Delete product ${prod.productName}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: STATION-BY-PRODUCT MATRIX */}
      {subTab === 'stations' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Level 3: Station-by-Product Matrix — {activeLineId} (Station_Inputs)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter <span className="font-mono font-bold text-slate-700">CT = 0</span> when a product skips a station. Use fractional operators (e.g. <span className="font-mono font-bold text-slate-700">0.5</span>) for shared workers.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddStation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Workstation</span>
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {activeLineStations.map((st) => {
              const computedSt = activeLineEval?.stations.find((cs) => cs.id === st.id);
              return (
                <div key={st.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        step="10"
                        aria-label={`Step order for ${st.processName}`}
                        value={st.stepOrder}
                        onChange={(e) =>
                          handleUpdateStationBase(st.id, {
                            stepOrder: parseInt(e.target.value, 10) || 10,
                          })
                        }
                        className="w-16 font-mono font-bold text-xs px-2 py-1.5 border border-slate-200 rounded-md bg-slate-50 text-center"
                      />
                      <input
                        type="text"
                        aria-label={`Process name for step ${st.stepOrder}`}
                        value={st.processName}
                        onChange={(e) =>
                          handleUpdateStationBase(st.id, { processName: e.target.value })
                        }
                        className="w-72 font-bold text-xs px-2.5 py-1.5 border border-slate-200 rounded-md bg-white text-slate-900"
                      />
                      <select
                        aria-label={`Flow mode for ${st.processName}`}
                        value={st.flowMode}
                        onChange={(e) =>
                          handleUpdateStationBase(st.id, {
                            flowMode: e.target.value as StationFlowMode,
                          })
                        }
                        className="text-xs font-mono px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                      >
                        <option value="fifo">fifo</option>
                        <option value="pull">pull</option>
                        <option value="push">push</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                      {computedSt && (
                        <div className="text-slate-600">
                          Agg:{' '}
                          <span className="font-bold text-slate-900">
                            CT {roundTo(computedSt.cycleTimeSec, 1)}s
                          </span>{' '}
                          · Eff {roundTo(computedSt.effectiveCycleTimeSec, 1)}s ·{' '}
                          <span className="font-bold text-slate-900">
                            {roundTo(computedSt.operators, 2)} FTE
                          </span>{' '}
                          · WIP {roundTo(computedSt.wipAfterStepUnits, 1)}u
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteStation(st.id)}
                        disabled={activeLineStations.length <= 1}
                        aria-label={`Delete station ${st.processName}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Per-product 6-column input table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs border border-slate-200 rounded-lg">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="py-1.5 px-2.5">Product</th>
                          <th className="py-1.5 px-2 text-right">Cycle Time (s)</th>
                          <th className="py-1.5 px-2 text-right">Changeover (s)</th>
                          <th className="py-1.5 px-2 text-right">Uptime (%)</th>
                          <th className="py-1.5 px-2 text-right">Quality (%)</th>
                          <th className="py-1.5 px-2 text-right">Operators</th>
                          <th className="py-1.5 px-2 text-right">WIP After (u)</th>
                          <th className="py-1.5 px-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeLineProducts.map((prod) => {
                          const m = st.productMetrics[prod.productId] || {
                            cycleTimeSec: 0,
                            changeoverSec: 0,
                            uptimePct: 0,
                            qualityPct: 0,
                            operators: 0,
                            wipAfterStepUnits: 0,
                          };
                          const isSkipped = m.cycleTimeSec <= 0;

                          return (
                            <tr
                              key={prod.productId}
                              className={isSkipped ? 'bg-slate-50/80 text-slate-400' : 'bg-white'}
                            >
                              <td className="py-1.5 px-2.5 font-semibold text-slate-800 whitespace-nowrap">
                                <span className="font-mono font-bold text-blue-700 mr-1.5">
                                  {prod.productId}
                                </span>
                                {prod.productName}
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  aria-label={`${st.processName} ${prod.productId} Cycle Time`}
                                  value={m.cycleTimeSec}
                                  onChange={(e) =>
                                    handleUpdateStationProductMetric(
                                      st.id,
                                      prod.productId,
                                      'cycleTimeSec',
                                      parseFloat(e.target.value)
                                    )
                                  }
                                  className="w-20 text-right font-mono text-xs px-1.5 py-1 border border-slate-200 rounded bg-white text-slate-900"
                                />
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="30"
                                  disabled={isSkipped}
                                  aria-label={`${st.processName} ${prod.productId} Changeover`}
                                  value={m.changeoverSec}
                                  onChange={(e) =>
                                    handleUpdateStationProductMetric(
                                      st.id,
                                      prod.productId,
                                      'changeoverSec',
                                      parseFloat(e.target.value)
                                    )
                                  }
                                  className="w-20 text-right font-mono text-xs px-1.5 py-1 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                                />
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  disabled={isSkipped}
                                  aria-label={`${st.processName} ${prod.productId} Uptime`}
                                  value={m.uptimePct}
                                  onChange={(e) =>
                                    handleUpdateStationProductMetric(
                                      st.id,
                                      prod.productId,
                                      'uptimePct',
                                      parseFloat(e.target.value)
                                    )
                                  }
                                  className="w-18 text-right font-mono text-xs px-1.5 py-1 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                                />
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.1"
                                  disabled={isSkipped}
                                  aria-label={`${st.processName} ${prod.productId} Quality Rate`}
                                  value={m.qualityPct}
                                  onChange={(e) =>
                                    handleUpdateStationProductMetric(
                                      st.id,
                                      prod.productId,
                                      'qualityPct',
                                      parseFloat(e.target.value)
                                    )
                                  }
                                  className="w-18 text-right font-mono text-xs px-1.5 py-1 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                                />
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  disabled={isSkipped}
                                  aria-label={`${st.processName} ${prod.productId} Operators`}
                                  value={m.operators}
                                  onChange={(e) =>
                                    handleUpdateStationProductMetric(
                                      st.id,
                                      prod.productId,
                                      'operators',
                                      parseFloat(e.target.value)
                                    )
                                  }
                                  className="w-16 text-right font-mono text-xs px-1.5 py-1 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                                />
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="10"
                                  disabled={isSkipped}
                                  aria-label={`${st.processName} ${prod.productId} WIP`}
                                  value={m.wipAfterStepUnits}
                                  onChange={(e) =>
                                    handleUpdateStationProductMetric(
                                      st.id,
                                      prod.productId,
                                      'wipAfterStepUnits',
                                      parseFloat(e.target.value)
                                    )
                                  }
                                  className="w-20 text-right font-mono text-xs px-1.5 py-1 border border-slate-200 rounded bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                                />
                              </td>
                              <td className="py-1.5 px-2.5 text-[11px] font-semibold">
                                {isSkipped ? (
                                  <span className="text-slate-500">Skipped</span>
                                ) : (
                                  <span className="text-emerald-700">Active</span>
                                )}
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
        </section>
      )}
    </div>
  );
};
