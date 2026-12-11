import {
  CombinedMultiLineSummary,
  ComputedConnectionMetrics,
  ComputedLineMetrics,
  ComputedProductMixItem,
  ComputedStationMetrics,
  LineConnection,
  MultiLineEvaluationResult,
  MultiLineNetwork,
  MultiLineRollUpOptions,
  ParallelGroupSummary,
  ProductionLine,
  ProductMixItem,
  StationInputRow,
  SynchronizationAlert,
} from '../types/multiLine';
import { ValueStreamMap } from '../types/vsm';

const EXTERNAL_UPSTREAM_IDS = new Set(['SUPPLIER', 'RAW_MATERIAL']);
const EXTERNAL_DOWNSTREAM_IDS = new Set(['CUSTOMER', 'FINISHED_GOODS']);

export const DEFAULT_ROLLUP_OPTIONS: MultiLineRollUpOptions = {
  vaRollUpMode: 'sum_all',
  parallelLeadTimeMode: 'critical_path',
  yieldAdjustedDemand: false,
};

export function isExternalUpstream(id: string): boolean {
  return EXTERNAL_UPSTREAM_IDS.has(id.trim().toUpperCase());
}

export function isExternalDownstream(id: string): boolean {
  return EXTERNAL_DOWNSTREAM_IDS.has(id.trim().toUpperCase());
}

export function normalizeSplitRatio(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  // Accept percentages like 60 meaning 0.60
  return raw > 1 ? raw / 100 : raw;
}

export function normalizeBomQty(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  return raw;
}

export function roundTo(val: number, decimals = 2): number {
  if (!Number.isFinite(val)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function formatDurationSec(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  if (seconds < 60) return `${roundTo(seconds, 1)}s`;
  if (seconds < 3600) return `${roundTo(seconds / 60, 1)}m`;
  return `${roundTo(seconds / 3600, 1)}h`;
}

/**
 * Computes Part A (Single-Line Mixed-Model Station Aggregation) for one production line.
 * - Equipment & process metrics (CT, Changeover, Uptime, Quality): Active-only weighted average (skips CT <= 0).
 * - Manpower & WIP metrics (Operators, WIP): Full-plan weighted average (skipped stations contribute 0).
 */
export function evaluateSingleLine(
  line: ProductionLine,
  lineProducts: ProductMixItem[],
  lineStations: StationInputRow[],
  effectiveDailyDemandOverride?: number
): Omit<
  ComputedLineMetrics,
  'isOnCriticalPath' | 'cumulativeLeadTimeSec' | 'cumulativeLeadTimeDays' | 'topologicalColumn' | 'bomMultiplierToCustomer' | 'propagatedDailyDemand'
> {
  const baseDailyDemand = lineProducts.reduce(
    (sum, p) => sum + Math.max(0, Number(p.dailyDemandUnits) || 0),
    0
  );

  const effectiveDailyDemand =
    effectiveDailyDemandOverride !== undefined && Number.isFinite(effectiveDailyDemandOverride)
      ? Math.max(0, effectiveDailyDemandOverride)
      : baseDailyDemand;

  // Derive Mix_Share w_{L,i}
  const products: ComputedProductMixItem[] = lineProducts.map((p) => {
    const demand = Math.max(0, Number(p.dailyDemandUnits) || 0);
    const mixShare =
      baseDailyDemand > 0
        ? demand / baseDailyDemand
        : lineProducts.length > 0
          ? 1 / lineProducts.length
          : 0;
    return {
      ...p,
      dailyDemandUnits: demand,
      mixShare,
      effectiveDailyDemandUnits: effectiveDailyDemand * mixShare,
    };
  });

  const netAvail = Math.max(0, Number(line.netAvailableSecPerDay) || 0);
  const taktTimeSec = effectiveDailyDemand > 0 && netAvail > 0 ? netAvail / effectiveDailyDemand : 0;

  const sortedStations = [...lineStations].sort((a, b) => a.stepOrder - b.stepOrder);

  const rawComputedStations: ComputedStationMetrics[] = sortedStations.map((st) => {
    const activeProductIds: string[] = [];
    const skippedProductIds: string[] = [];

    let activeWeightSum = 0;
    let activeCtWeighted = 0;
    let activeCoWeighted = 0;
    let activeUptimeWeighted = 0;
    let activeQualityWeighted = 0;

    let fullPlanOperators = 0;
    let fullPlanWip = 0;

    // Track fallback equal-weight averages if all active products have 0 demand
    let activeCount = 0;
    let eqCtSum = 0;
    let eqCoSum = 0;
    let eqUpSum = 0;
    let eqQualSum = 0;

    for (const prod of products) {
      const m = st.productMetrics[prod.productId];
      const ct = m ? Math.max(0, Number(m.cycleTimeSec) || 0) : 0;

      if (ct > 0) {
        activeProductIds.push(prod.productId);
        activeCount += 1;

        const co = Math.max(0, Number(m?.changeoverSec) || 0);
        const up = Math.min(100, Math.max(0, Number(m?.uptimePct) || 0));
        const qual = Math.min(100, Math.max(0, Number(m?.qualityPct) || 0));
        const ops = Math.max(0, Number(m?.operators) || 0);
        const wip = Math.max(0, Number(m?.wipAfterStepUnits) || 0);

        const w = prod.mixShare;
        activeWeightSum += w;
        activeCtWeighted += ct * w;
        activeCoWeighted += co * w;
        activeUptimeWeighted += up * w;
        activeQualityWeighted += qual * w;

        // Full-plan weighted average: skipped stations contribute 0, active stations contribute metric * w_{L,i}
        fullPlanOperators += ops * w;
        fullPlanWip += wip * w;

        eqCtSum += ct;
        eqCoSum += co;
        eqUpSum += up;
        eqQualSum += qual;
      } else {
        skippedProductIds.push(prod.productId);
      }
    }

    let cycleTimeSec = 0;
    let changeoverSec = 0;
    let uptimePct = 100;
    let qualityPct = 100;

    if (activeWeightSum > 0) {
      cycleTimeSec = activeCtWeighted / activeWeightSum;
      changeoverSec = activeCoWeighted / activeWeightSum;
      uptimePct = activeUptimeWeighted / activeWeightSum;
      qualityPct = activeQualityWeighted / activeWeightSum;
    } else if (activeCount > 0) {
      cycleTimeSec = eqCtSum / activeCount;
      changeoverSec = eqCoSum / activeCount;
      uptimePct = eqUpSum / activeCount;
      qualityPct = eqQualSum / activeCount;
    }

    const effDenom = (uptimePct / 100) * (qualityPct / 100);
    const effectiveCycleTimeSec =
      cycleTimeSec > 0 && effDenom > 0 ? cycleTimeSec / effDenom : cycleTimeSec;

    const wipWaitDays = effectiveDailyDemand > 0 ? fullPlanWip / effectiveDailyDemand : 0;
    const wipWaitSec = taktTimeSec > 0 ? fullPlanWip * taktTimeSec : 0;

    const taktUtilizationPct = taktTimeSec > 0 ? (cycleTimeSec / taktTimeSec) * 100 : 0;
    const effectiveTaktUtilizationPct =
      taktTimeSec > 0 ? (effectiveCycleTimeSec / taktTimeSec) * 100 : 0;

    return {
      id: st.id,
      lineId: st.lineId,
      stepOrder: st.stepOrder,
      processName: st.processName,
      flowMode: st.flowMode,
      activeProductIds,
      skippedProductIds,
      activeWeightSum,
      cycleTimeSec,
      changeoverSec,
      uptimePct,
      qualityPct,
      operators: fullPlanOperators,
      wipAfterStepUnits: fullPlanWip,
      effectiveCycleTimeSec,
      wipWaitSec,
      wipWaitDays,
      isBottleneckNominal: false,
      isBottleneckEffective: false,
      taktUtilizationPct,
      effectiveTaktUtilizationPct,
      productMetrics: st.productMetrics,
    };
  });

  // Identify Line Bottlenecks (Nominal & Effective)
  let bottleneckCtSec = 0;
  let bottleneckStationName = '—';
  let bottleneckEffectiveCtSec = 0;
  let bottleneckEffectiveStationName = '—';

  for (const st of rawComputedStations) {
    if (st.cycleTimeSec > bottleneckCtSec) {
      bottleneckCtSec = st.cycleTimeSec;
      bottleneckStationName = st.processName;
    }
    if (st.effectiveCycleTimeSec > bottleneckEffectiveCtSec) {
      bottleneckEffectiveCtSec = st.effectiveCycleTimeSec;
      bottleneckEffectiveStationName = st.processName;
    }
  }

  const stations = rawComputedStations.map((st) => ({
    ...st,
    isBottleneckNominal: bottleneckCtSec > 0 && Math.abs(st.cycleTimeSec - bottleneckCtSec) < 1e-6,
    isBottleneckEffective:
      bottleneckEffectiveCtSec > 0 &&
      Math.abs(st.effectiveCycleTimeSec - bottleneckEffectiveCtSec) < 1e-6,
  }));

  const totalVaSec = stations.reduce((sum, s) => sum + s.cycleTimeSec, 0);
  const totalWipUnits = stations.reduce((sum, s) => sum + s.wipAfterStepUnits, 0);
  const totalWipWaitSec = stations.reduce((sum, s) => sum + s.wipWaitSec, 0);
  const totalWipWaitDays = stations.reduce((sum, s) => sum + s.wipWaitDays, 0);
  const totalLeadTimeSec = totalVaSec + totalWipWaitSec;
  const totalLeadTimeDays = netAvail > 0 ? totalLeadTimeSec / netAvail : totalWipWaitDays;
  const valueAddedRatioPct = totalLeadTimeSec > 0 ? (totalVaSec / totalLeadTimeSec) * 100 : 0;

  // Total Line Weighted FTEs
  const totalWeightedFte = stations.reduce((sum, s) => sum + s.operators, 0);

  // Peak Shift Headcount = max_i (sum_s Operators_{L,s,i}) across active products
  let peakShiftHeadcount = 0;
  let peakShiftProductId: string | null = null;
  const candidateProducts = products.filter((p) => p.mixShare > 0);
  const poolForPeak = candidateProducts.length > 0 ? candidateProducts : products;

  for (const prod of poolForPeak) {
    let headcountForProduct = 0;
    for (const st of sortedStations) {
      const m = st.productMetrics[prod.productId];
      if (m && (Number(m.cycleTimeSec) || 0) > 0) {
        headcountForProduct += Math.max(0, Number(m.operators) || 0);
      }
    }
    if (headcountForProduct > peakShiftHeadcount || peakShiftProductId === null) {
      peakShiftHeadcount = headcountForProduct;
      peakShiftProductId = prod.productId;
    }
  }

  // First Pass Yield across active stations
  let fpy = 1;
  for (const st of stations) {
    if (st.cycleTimeSec > 0) {
      fpy *= Math.max(0, Math.min(1, st.qualityPct / 100));
    }
  }
  const firstPassYieldPct = fpy * 100;

  const taktUtilizationPct = taktTimeSec > 0 ? (bottleneckCtSec / taktTimeSec) * 100 : 0;
  const effectiveTaktUtilizationPct =
    taktTimeSec > 0 ? (bottleneckEffectiveCtSec / taktTimeSec) * 100 : 0;

  let status: 'optimal' | 'near_takt' | 'over_takt' = 'optimal';
  if (taktTimeSec > 0) {
    if (bottleneckCtSec > taktTimeSec || bottleneckEffectiveCtSec > taktTimeSec) {
      status = 'over_takt';
    } else if (taktUtilizationPct >= 85 || effectiveTaktUtilizationPct >= 90) {
      status = 'near_takt';
    }
  }

  return {
    line,
    products,
    stations,
    baseDailyDemand,
    effectiveDailyDemand,
    taktTimeSec,
    bottleneckCtSec,
    bottleneckEffectiveCtSec,
    bottleneckStationName,
    bottleneckEffectiveStationName,
    totalVaSec,
    totalWipUnits,
    totalWipWaitSec,
    totalWipWaitDays,
    totalLeadTimeSec,
    totalLeadTimeDays,
    valueAddedRatioPct,
    totalWeightedFte,
    peakShiftHeadcount,
    peakShiftProductId,
    firstPassYieldPct,
    taktUtilizationPct,
    effectiveTaktUtilizationPct,
    status,
  };
}

/**
 * Topological sort of lines using Kahn's algorithm, safe against accidental cycles.
 */
function computeTopologicalOrder(
  lines: ProductionLine[],
  lineEdges: LineConnection[]
): { order: string[]; columns: Record<string, number> } {
  const lineIds = new Set(lines.map((l) => l.lineId));
  const inDegree: Record<string, number> = {};
  const outgoing: Record<string, string[]> = {};
  const incoming: Record<string, string[]> = {};

  for (const l of lines) {
    inDegree[l.lineId] = 0;
    outgoing[l.lineId] = [];
    incoming[l.lineId] = [];
  }

  for (const e of lineEdges) {
    if (lineIds.has(e.fromLineId) && lineIds.has(e.toLineId) && e.fromLineId !== e.toLineId) {
      outgoing[e.fromLineId].push(e.toLineId);
      incoming[e.toLineId].push(e.fromLineId);
      inDegree[e.toLineId] += 1;
    }
  }

  const queue: string[] = lines
    .map((l) => l.lineId)
    .filter((id) => inDegree[id] === 0);

  const order: string[] = [];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    order.push(curr);

    for (const next of outgoing[curr]) {
      inDegree[next] -= 1;
      if (inDegree[next] === 0) {
        queue.push(next);
      }
    }
  }

  // Append any remaining nodes (in case of user-drawn cycle)
  for (const l of lines) {
    if (!visited.has(l.lineId)) {
      order.push(l.lineId);
    }
  }

  const columns: Record<string, number> = {};
  for (const id of order) {
    const parents = incoming[id] || [];
    if (parents.length === 0) {
      columns[id] = 0;
    } else {
      let maxParentCol = -1;
      for (const p of parents) {
        if (columns[p] !== undefined && columns[p] > maxParentCol) {
          maxParentCol = columns[p];
        }
      }
      columns[id] = maxParentCol + 1;
    }
  }

  return { order, columns };
}

/**
 * Full Multi-Line & Mixed-Model Evaluation Engine (Part A + Part B).
 */
export function evaluateMultiLineNetwork(network: MultiLineNetwork): MultiLineEvaluationResult {
  const options: MultiLineRollUpOptions = {
    ...DEFAULT_ROLLUP_OPTIONS,
    ...(network.options || {}),
  };

  const linesByIdRaw: Record<string, ProductionLine> = {};
  for (const line of network.lines) {
    linesByIdRaw[line.lineId] = line;
  }

  const validLineIds = new Set(network.lines.map((l) => l.lineId));

  const internalEdges = network.connections.filter(
    (c) => validLineIds.has(c.fromLineId) && validLineIds.has(c.toLineId) && c.fromLineId !== c.toLineId
  );

  const { order: topoOrder, columns } = computeTopologicalOrder(network.lines, internalEdges);

  // Pass 1: Evaluate base mix & FPY per line (independent of demand volume)
  const baseEvalById: Record<string, ReturnType<typeof evaluateSingleLine>> = {};
  for (const line of network.lines) {
    const prods = network.productMix.filter((p) => p.lineId === line.lineId);
    const stations = network.stationInputs.filter((s) => s.lineId === line.lineId);
    baseEvalById[line.lineId] = evaluateSingleLine(line, prods, stations);
  }

  // Identify terminal lines (feeding CUSTOMER/FINISHED_GOODS or having no outgoing internal edges)
  const outgoingInternalMap: Record<string, LineConnection[]> = {};
  const incomingInternalMap: Record<string, LineConnection[]> = {};
  const outgoingCustomerMap: Record<string, LineConnection[]> = {};
  const incomingSupplierMap: Record<string, LineConnection[]> = {};

  for (const line of network.lines) {
    outgoingInternalMap[line.lineId] = [];
    incomingInternalMap[line.lineId] = [];
    outgoingCustomerMap[line.lineId] = [];
    incomingSupplierMap[line.lineId] = [];
  }

  for (const conn of network.connections) {
    if (validLineIds.has(conn.fromLineId) && validLineIds.has(conn.toLineId)) {
      outgoingInternalMap[conn.fromLineId].push(conn);
      incomingInternalMap[conn.toLineId].push(conn);
    } else if (validLineIds.has(conn.fromLineId) && isExternalDownstream(conn.toLineId)) {
      outgoingCustomerMap[conn.fromLineId].push(conn);
    } else if (isExternalUpstream(conn.fromLineId) && validLineIds.has(conn.toLineId)) {
      incomingSupplierMap[conn.toLineId].push(conn);
    }
  }

  const terminalLineIds = network.lines
    .map((l) => l.lineId)
    .filter(
      (id) => outgoingCustomerMap[id].length > 0 || outgoingInternalMap[id].length === 0
    );

  // Pass 2: Reverse topological Demand Propagation & BOM multiplier calculation
  const propagatedDemand: Record<string, number> = {};
  const bomMultiplierToCustomer: Record<string, number> = {};

  for (let i = topoOrder.length - 1; i >= 0; i--) {
    const lineId = topoOrder[i];
    const outInternal = outgoingInternalMap[lineId] || [];
    const outCustomer = outgoingCustomerMap[lineId] || [];

    let totalDem = 0;
    let bomMult = 0;

    if (outCustomer.length > 0 || outInternal.length === 0) {
      // Terminal line demand comes directly from its Product_Mix
      totalDem += baseEvalById[lineId]?.baseDailyDemand ?? 0;
      bomMult += 1;
    }

    for (const edge of outInternal) {
      const downstreamDemand = propagatedDemand[edge.toLineId] ?? baseEvalById[edge.toLineId]?.baseDailyDemand ?? 0;
      const downstreamBom = bomMultiplierToCustomer[edge.toLineId] ?? 1;
      const downstreamFpy = Math.max(
        0.01,
        (baseEvalById[edge.toLineId]?.firstPassYieldPct ?? 100) / 100
      );
      const yieldFactor = options.yieldAdjustedDemand ? 1 / downstreamFpy : 1;

      if (edge.connectionType === 'parallel_split') {
        const split = normalizeSplitRatio(edge.splitRatioOrBomQty);
        totalDem += downstreamDemand * split * yieldFactor;
        bomMult += downstreamBom * split;
      } else if (edge.connectionType === 'converging_merge') {
        const bom = normalizeBomQty(edge.splitRatioOrBomQty);
        totalDem += downstreamDemand * bom * yieldFactor;
        bomMult += downstreamBom * bom;
      } else {
        // sequential
        totalDem += downstreamDemand * yieldFactor;
        bomMult += downstreamBom;
      }
    }

    propagatedDemand[lineId] = totalDem;
    bomMultiplierToCustomer[lineId] = bomMult > 0 ? bomMult : 1;
  }

  // Pass 3: Re-evaluate every single line with its propagated effective demand
  const linesById: Record<string, ComputedLineMetrics> = {};
  for (const line of network.lines) {
    const prods = network.productMix.filter((p) => p.lineId === line.lineId);
    const stations = network.stationInputs.filter((s) => s.lineId === line.lineId);
    const effDemand = propagatedDemand[line.lineId] ?? baseEvalById[line.lineId]?.baseDailyDemand ?? 0;
    const single = evaluateSingleLine(line, prods, stations, effDemand);

    linesById[line.lineId] = {
      ...single,
      propagatedDailyDemand: effDemand,
      isOnCriticalPath: false,
      cumulativeLeadTimeSec: single.totalLeadTimeSec,
      cumulativeLeadTimeDays: single.totalLeadTimeDays,
      topologicalColumn: columns[line.lineId] ?? 0,
      bomMultiplierToCustomer: bomMultiplierToCustomer[line.lineId] ?? 1,
    };
  }

  // Pass 4: Compute Inter-Line Connection Buffer Lead Times
  const connMetricsById: Record<string, ComputedConnectionMetrics> = {};
  for (const conn of network.connections) {
    const fromLine = linesById[conn.fromLineId];
    const toLine = linesById[conn.toLineId];

    let flowDemandPerDay = 0;
    let refNetAvailSec = 81000;

    if (fromLine && toLine) {
      refNetAvailSec = toLine.line.netAvailableSecPerDay || fromLine.line.netAvailableSecPerDay || 81000;
      if (conn.connectionType === 'parallel_split') {
        flowDemandPerDay = fromLine.effectiveDailyDemand;
      } else if (conn.connectionType === 'converging_merge') {
        flowDemandPerDay = toLine.effectiveDailyDemand * normalizeBomQty(conn.splitRatioOrBomQty);
      } else {
        flowDemandPerDay = toLine.effectiveDailyDemand;
      }
    } else if (fromLine && isExternalDownstream(conn.toLineId)) {
      refNetAvailSec = fromLine.line.netAvailableSecPerDay || 81000;
      flowDemandPerDay = fromLine.effectiveDailyDemand;
    } else if (isExternalUpstream(conn.fromLineId) && toLine) {
      refNetAvailSec = toLine.line.netAvailableSecPerDay || 81000;
      flowDemandPerDay =
        conn.connectionType === 'converging_merge'
          ? toLine.effectiveDailyDemand * normalizeBomQty(conn.splitRatioOrBomQty)
          : toLine.effectiveDailyDemand;
    }

    const wipUnits = Math.max(0, Number(conn.interLineWipUnits) || 0);
    const transferSec = Math.max(0, Number(conn.transferLeadTimeSec) || 0);

    const edgeTaktSec = flowDemandPerDay > 0 ? refNetAvailSec / flowDemandPerDay : 0;
    const bufferWaitSec = wipUnits * edgeTaktSec;
    const bufferWaitDays = flowDemandPerDay > 0 ? wipUnits / flowDemandPerDay : 0;
    const totalEdgeLeadTimeSec = bufferWaitSec + transferSec;
    const totalEdgeLeadTimeDays =
      refNetAvailSec > 0 ? totalEdgeLeadTimeSec / refNetAvailSec : bufferWaitDays;

    // Starvation check on feeder -> downstream edges
    let isStarvationRisk = false;
    let bufferRunwayHours: number | null = null;
    if (fromLine && toLine) {
      const worstCt = Math.max(fromLine.bottleneckCtSec, fromLine.bottleneckEffectiveCtSec);
      if (fromLine.taktTimeSec > 0 && worstCt > fromLine.taktTimeSec) {
        isStarvationRisk = true;
        const maxDailyOutput =
          worstCt > 0 ? fromLine.line.netAvailableSecPerDay / worstCt : 0;
        const deficitPerDay = Math.max(0, fromLine.effectiveDailyDemand - maxDailyOutput);
        if (deficitPerDay > 0) {
          const operatingHoursPerDay = fromLine.line.netAvailableSecPerDay / 3600;
          bufferRunwayHours = (wipUnits / deficitPerDay) * operatingHoursPerDay;
        }
      }
    }

    connMetricsById[conn.id] = {
      connection: conn,
      flowDemandPerDay,
      bufferWaitSec,
      bufferWaitDays,
      totalEdgeLeadTimeSec,
      totalEdgeLeadTimeDays,
      isOnCriticalPath: false,
      isStarvationRisk,
      bufferRunwayHours,
    };
  }

  // Pass 5: Forward DAG Cumulative Lead Time & Parallel Group Detection
  const criticalParentLine: Record<string, string | null> = {};
  const criticalParentEdgeId: Record<string, string | null> = {};

  for (const lineId of topoOrder) {
    const lm = linesById[lineId];
    const inInternal = incomingInternalMap[lineId] || [];
    const inSupplier = incomingSupplierMap[lineId] || [];

    // Supplier buffer lead time (if any raw-material buffer connects into this line)
    let maxSupplierLtSec = 0;
    let bestSupplierEdgeId: string | null = null;
    for (const sEdge of inSupplier) {
      const em = connMetricsById[sEdge.id];
      if (em && em.totalEdgeLeadTimeSec > maxSupplierLtSec) {
        maxSupplierLtSec = em.totalEdgeLeadTimeSec;
        bestSupplierEdgeId = sEdge.id;
      }
    }

    let incomingLtSec = maxSupplierLtSec;
    let bestParentLine: string | null = null;
    let bestParentEdge: string | null = bestSupplierEdgeId;

    if (inInternal.length > 0) {
      const allParallel = inInternal.every((e) => e.connectionType === 'parallel_split');

      // Find critical (longest) incoming branch regardless of parallel mode (for critical-path highlighting)
      let maxBranchSec = -1;
      let maxBranchLine: string | null = null;
      let maxBranchEdge: string | null = null;

      for (const edge of inInternal) {
        const parentCum = linesById[edge.fromLineId]?.cumulativeLeadTimeSec ?? 0;
        const edgeLt = connMetricsById[edge.id]?.totalEdgeLeadTimeSec ?? 0;
        const branchTotal = parentCum + edgeLt;
        if (branchTotal > maxBranchSec) {
          maxBranchSec = branchTotal;
          maxBranchLine = edge.fromLineId;
          maxBranchEdge = edge.id;
        }
      }

      if (allParallel && options.parallelLeadTimeMode === 'demand_weighted') {
        let weightSum = 0;
        let weightedBranchSum = 0;
        for (const edge of inInternal) {
          const w = normalizeSplitRatio(edge.splitRatioOrBomQty);
          const parentCum = linesById[edge.fromLineId]?.cumulativeLeadTimeSec ?? 0;
          const edgeLt = connMetricsById[edge.id]?.totalEdgeLeadTimeSec ?? 0;
          weightSum += w;
          weightedBranchSum += (parentCum + edgeLt) * w;
        }
        const weightedLt = weightSum > 0 ? weightedBranchSum / weightSum : maxBranchSec;
        if (weightedLt >= incomingLtSec) {
          incomingLtSec = weightedLt;
          bestParentLine = maxBranchLine;
          bestParentEdge = maxBranchEdge;
        }
      } else {
        if (maxBranchSec >= incomingLtSec) {
          incomingLtSec = maxBranchSec;
          bestParentLine = maxBranchLine;
          bestParentEdge = maxBranchEdge;
        }
      }
    }

    lm.cumulativeLeadTimeSec = incomingLtSec + lm.totalLeadTimeSec;
    const netAvail = lm.line.netAvailableSecPerDay || 81000;
    lm.cumulativeLeadTimeDays = lm.cumulativeLeadTimeSec / netAvail;

    criticalParentLine[lineId] = bestParentLine;
    criticalParentEdgeId[lineId] = bestParentEdge;
  }

  // Detect Parallel Groups (edges with connectionType === 'parallel_split' sharing a common toLineId)
  const parallelEdgesByTarget: Record<string, LineConnection[]> = {};
  for (const conn of network.connections) {
    if (conn.connectionType === 'parallel_split' && validLineIds.has(conn.fromLineId)) {
      const key = conn.toLineId;
      if (!parallelEdgesByTarget[key]) parallelEdgesByTarget[key] = [];
      parallelEdgesByTarget[key].push(conn);
    }
  }

  const parallelGroups: ParallelGroupSummary[] = [];
  const lineToParallelGroup: Record<string, ParallelGroupSummary> = {};

  for (const [targetId, edges] of Object.entries(parallelEdgesByTarget)) {
    if (edges.length < 2) continue;
    const memberLineIds = Array.from(new Set(edges.map((e) => e.fromLineId)));
    const splitRatios: Record<string, number> = {};
    let splitSum = 0;
    let invCtSum = 0;
    let invEffCtSum = 0;
    let vaWeightedSum = 0;
    let fteSum = 0;
    let peakSum = 0;
    let maxLtSec = 0;
    let weightedLtSum = 0;

    for (const e of edges) {
      const lm = linesById[e.fromLineId];
      if (!lm) continue;
      const split = normalizeSplitRatio(e.splitRatioOrBomQty);
      splitRatios[e.fromLineId] = split;
      splitSum += split;

      if (lm.bottleneckCtSec > 0) invCtSum += 1 / lm.bottleneckCtSec;
      if (lm.bottleneckEffectiveCtSec > 0) invEffCtSum += 1 / lm.bottleneckEffectiveCtSec;

      vaWeightedSum += lm.totalVaSec * split;
      fteSum += lm.totalWeightedFte;
      peakSum += lm.peakShiftHeadcount;

      const edgeLt = connMetricsById[e.id]?.totalEdgeLeadTimeSec ?? 0;
      const totalBranchLt = lm.cumulativeLeadTimeSec + edgeLt;
      if (totalBranchLt > maxLtSec) maxLtSec = totalBranchLt;
      weightedLtSum += totalBranchLt * split;
    }

    const combinedParallelCtSec = invCtSum > 0 ? 1 / invCtSum : 0;
    const combinedParallelEffectiveCtSec = invEffCtSum > 0 ? 1 / invEffCtSum : 0;
    const groupVaSec = splitSum > 0 ? vaWeightedSum / splitSum : 0;
    const groupLeadTimeSec =
      options.parallelLeadTimeMode === 'demand_weighted' && splitSum > 0
        ? weightedLtSum / splitSum
        : maxLtSec;
    const refNetAvail =
      linesById[targetId]?.line.netAvailableSecPerDay ||
      linesById[memberLineIds[0]]?.line.netAvailableSecPerDay ||
      81000;

    const group: ParallelGroupSummary = {
      groupId: `PG_${targetId}`,
      downstreamLineId: targetId,
      memberLineIds,
      splitRatios,
      combinedParallelCtSec,
      combinedParallelEffectiveCtSec,
      groupLeadTimeSec,
      groupLeadTimeDays: groupLeadTimeSec / refNetAvail,
      groupVaSec,
      groupWeightedFte: fteSum,
      groupPeakHeadcount: peakSum,
    };

    parallelGroups.push(group);
    for (const mid of memberLineIds) {
      lineToParallelGroup[mid] = group;
    }
  }

  // Pass 6: Determine End-to-End Critical Path & Combined Lead Time
  let combinedLeadTimeSec = 0;
  let criticalTerminalLineId: string | null = null;
  let criticalTerminalEdgeId: string | null = null;

  // Check if terminal lines form a parallel group directly to CUSTOMER
  const terminalParallelGroup = parallelGroups.find((g) => isExternalDownstream(g.downstreamLineId));

  for (const tId of terminalLineIds) {
    const lm = linesById[tId];
    if (!lm) continue;
    const outCust = outgoingCustomerMap[tId] || [];
    let bestCustEdgeSec = 0;
    let bestCustEdgeId: string | null = null;
    for (const ce of outCust) {
      const em = connMetricsById[ce.id];
      if (em && em.totalEdgeLeadTimeSec >= bestCustEdgeSec) {
        bestCustEdgeSec = em.totalEdgeLeadTimeSec;
        bestCustEdgeId = ce.id;
      }
    }
    const endLt = lm.cumulativeLeadTimeSec + bestCustEdgeSec;
    if (endLt >= combinedLeadTimeSec) {
      combinedLeadTimeSec = endLt;
      criticalTerminalLineId = tId;
      criticalTerminalEdgeId = bestCustEdgeId;
    }
  }

  if (terminalParallelGroup && options.parallelLeadTimeMode === 'demand_weighted') {
    combinedLeadTimeSec = terminalParallelGroup.groupLeadTimeSec;
  }

  // Backtrack critical path
  const criticalPathLineIds: string[] = [];
  const criticalPathConnectionIds: string[] = [];

  if (criticalTerminalEdgeId && connMetricsById[criticalTerminalEdgeId]) {
    connMetricsById[criticalTerminalEdgeId].isOnCriticalPath = true;
    criticalPathConnectionIds.unshift(criticalTerminalEdgeId);
  }

  let cursor: string | null = criticalTerminalLineId;
  const guard = new Set<string>();
  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    if (linesById[cursor]) {
      linesById[cursor].isOnCriticalPath = true;
      criticalPathLineIds.unshift(cursor);
    }
    const pEdgeId = criticalParentEdgeId[cursor];
    if (pEdgeId && connMetricsById[pEdgeId]) {
      connMetricsById[pEdgeId].isOnCriticalPath = true;
      criticalPathConnectionIds.unshift(pEdgeId);
    }
    cursor = criticalParentLine[cursor] ?? null;
  }

  // Customer Daily Demand & Customer Takt
  const customerDailyDemand = terminalLineIds.reduce(
    (sum, id) => sum + (linesById[id]?.effectiveDailyDemand ?? 0),
    0
  );

  // Representative Net Available Sec/Day for Customer Takt (from primary terminal line)
  const primaryTerminalLine =
    (criticalTerminalLineId ? linesById[criticalTerminalLineId] : null) ??
    (terminalLineIds[0] ? linesById[terminalLineIds[0]] : null);
  const customerNetAvailableSecPerDay =
    primaryTerminalLine?.line.netAvailableSecPerDay || 81000;
  const customerTaktSec =
    customerDailyDemand > 0 ? customerNetAvailableSecPerDay / customerDailyDemand : 0;

  const combinedLeadTimeDays =
    customerNetAvailableSecPerDay > 0
      ? combinedLeadTimeSec / customerNetAvailableSecPerDay
      : 0;

  // Combined Value-Added Time (VA)
  let combinedVaSec = 0;
  if (options.vaRollUpMode === 'critical_path') {
    for (const lid of criticalPathLineIds) {
      combinedVaSec += linesById[lid]?.totalVaSec ?? 0;
    }
  } else {
    // sum_all: sum sequential/converging lines (scaled by BOM if > 1) and demand-weighted parallel groups
    const accountedParallelGroups = new Set<string>();
    for (const line of network.lines) {
      const lm = linesById[line.lineId];
      if (!lm) continue;
      const pg = lineToParallelGroup[line.lineId];
      if (pg) {
        if (!accountedParallelGroups.has(pg.groupId)) {
          accountedParallelGroups.add(pg.groupId);
          // Downstream BOM multiplier of the parallel group's target
          const targetBom = linesById[pg.downstreamLineId]?.bomMultiplierToCustomer ?? 1;
          combinedVaSec += pg.groupVaSec * targetBom;
        }
      } else {
        combinedVaSec += lm.totalVaSec * lm.bomMultiplierToCustomer;
      }
    }
  }

  const valueAddedRatioPct =
    combinedLeadTimeSec > 0 ? (combinedVaSec / combinedLeadTimeSec) * 100 : 0;

  // Combined Bottleneck Cycle Time across all stages (standalone lines & parallel groups)
  let combinedBottleneckCtSec = 0;
  let combinedBottleneckEffectiveCtSec = 0;
  let systemBottleneckLabel = '—';
  let systemBottleneckLineId: string | null = null;
  let maxStageUtilizationRatio = -1;

  const checkedParallel = new Set<string>();
  for (const lineId of topoOrder) {
    const lm = linesById[lineId];
    if (!lm) continue;
    const pg = lineToParallelGroup[lineId];

    if (pg) {
      if (checkedParallel.has(pg.groupId)) continue;
      checkedParallel.add(pg.groupId);

      // Parallel group throughput capacity against downstream Takt
      const stageCt = pg.combinedParallelCtSec;
      const stageEffCt = pg.combinedParallelEffectiveCtSec;
      const targetLine = linesById[pg.downstreamLineId];
      const stageTakt = targetLine ? targetLine.taktTimeSec : customerTaktSec;
      const utilRatio = stageTakt > 0 ? stageCt / stageTakt : 0;

      // Translate to customer-equivalent CT if stage Takt differs from customer Takt
      const custEquivCt =
        stageTakt > 0 && customerTaktSec > 0 ? customerTaktSec * (stageCt / stageTakt) : stageCt;
      const custEquivEffCt =
        stageTakt > 0 && customerTaktSec > 0
          ? customerTaktSec * (stageEffCt / stageTakt)
          : stageEffCt;

      if (custEquivCt > combinedBottleneckCtSec) {
        combinedBottleneckCtSec = custEquivCt;
      }
      if (custEquivEffCt > combinedBottleneckEffectiveCtSec) {
        combinedBottleneckEffectiveCtSec = custEquivEffCt;
      }
      if (utilRatio > maxStageUtilizationRatio) {
        maxStageUtilizationRatio = utilRatio;
        const memberNames = pg.memberLineIds
          .map((id) => linesById[id]?.line.lineName || id)
          .join(' || ');
        systemBottleneckLabel = `Parallel (${memberNames})`;
        systemBottleneckLineId = pg.memberLineIds[0] ?? null;
      }
    } else {
      const utilRatio = lm.taktTimeSec > 0 ? lm.bottleneckCtSec / lm.taktTimeSec : 0;
      const custEquivCt =
        lm.taktTimeSec > 0 && customerTaktSec > 0
          ? customerTaktSec * (lm.bottleneckCtSec / lm.taktTimeSec)
          : lm.bottleneckCtSec;
      const custEquivEffCt =
        lm.taktTimeSec > 0 && customerTaktSec > 0
          ? customerTaktSec * (lm.bottleneckEffectiveCtSec / lm.taktTimeSec)
          : lm.bottleneckEffectiveCtSec;

      if (custEquivCt > combinedBottleneckCtSec) {
        combinedBottleneckCtSec = custEquivCt;
      }
      if (custEquivEffCt > combinedBottleneckEffectiveCtSec) {
        combinedBottleneckEffectiveCtSec = custEquivEffCt;
      }
      if (utilRatio > maxStageUtilizationRatio) {
        maxStageUtilizationRatio = utilRatio;
        systemBottleneckLabel = `${lm.line.lineName} · ${lm.bottleneckStationName}`;
        systemBottleneckLineId = lm.line.lineId;
      }
    }
  }

  // Total Combined FTEs & Peak Shift Headcount
  const totalWeightedFte = network.lines.reduce(
    (sum, l) => sum + (linesById[l.lineId]?.totalWeightedFte ?? 0),
    0
  );
  const totalPeakShiftHeadcount = network.lines.reduce(
    (sum, l) => sum + (linesById[l.lineId]?.peakShiftHeadcount ?? 0),
    0
  );

  const totalInterLineWipUnits = network.connections.reduce(
    (sum, c) => sum + Math.max(0, Number(c.interLineWipUnits) || 0),
    0
  );
  const totalInLineWipUnits = network.lines.reduce(
    (sum, l) => sum + (linesById[l.lineId]?.totalWipUnits ?? 0),
    0
  );

  // Pass 7: Line-to-Line Synchronization & Starvation Alerts
  const synchronizationAlerts: SynchronizationAlert[] = [];

  for (const lineId of topoOrder) {
    const lm = linesById[lineId];
    if (!lm || lm.taktTimeSec <= 0) continue;

    const downstreamEdges = outgoingInternalMap[lineId] || [];
    const downstreamLineIds = downstreamEdges.map((e) => e.toLineId);
    const downstreamLineNames = downstreamLineIds.map(
      (id) => linesById[id]?.line.lineName || id
    );

    const nominalOver = lm.bottleneckCtSec > lm.taktTimeSec + 1e-6;
    const effectiveOver = lm.bottleneckEffectiveCtSec > lm.taktTimeSec + 1e-6;
    const nearTakt = !nominalOver && !effectiveOver && lm.taktUtilizationPct >= 85;

    if (!nominalOver && !effectiveOver && !nearTakt) continue;

    const limitingCt = nominalOver ? lm.bottleneckCtSec : lm.bottleneckEffectiveCtSec;
    const maxOutputPerDay =
      limitingCt > 0 ? lm.line.netAvailableSecPerDay / limitingCt : 0;
    const shortfall = Math.max(0, lm.effectiveDailyDemand - maxOutputPerDay);

    // Minimum buffer runway among outgoing edges
    let minRunway: number | null = null;
    for (const edge of downstreamEdges) {
      const em = connMetricsById[edge.id];
      if (em?.bufferRunwayHours !== null && em?.bufferRunwayHours !== undefined) {
        if (minRunway === null || em.bufferRunwayHours < minRunway) {
          minRunway = em.bufferRunwayHours;
        }
      }
    }

    const feedsDownstream = downstreamLineNames.length > 0;
    const targetPhrase = feedsDownstream
      ? `starvation risk for ${downstreamLineNames.join(', ')}`
      : 'customer delivery shortfall risk';

    if (nominalOver) {
      synchronizationAlerts.push({
        id: `sync-${lineId}-nominal`,
        severity: 'critical',
        lineId,
        lineName: lm.line.lineName,
        downstreamLineIds,
        downstreamLineNames,
        reason: 'nominal_over_takt',
        bottleneckCtSec: lm.bottleneckCtSec,
        effectiveBottleneckCtSec: lm.bottleneckEffectiveCtSec,
        lineTaktSec: lm.taktTimeSec,
        utilizationPct: lm.taktUtilizationPct,
        dailyCapacityShortfallUnits: shortfall,
        bufferRunwayHours: minRunway,
        message: `${lm.line.lineName} nominal bottleneck (${roundTo(lm.bottleneckCtSec, 1)}s) exceeds Line Takt (${roundTo(lm.taktTimeSec, 1)}s) — ${targetPhrase} (${Math.round(shortfall)} units/day deficit${minRunway !== null ? `, ~${roundTo(minRunway, 1)}h buffer runway` : ''}).`,
      });
    } else if (effectiveOver) {
      synchronizationAlerts.push({
        id: `sync-${lineId}-effective`,
        severity: 'critical',
        lineId,
        lineName: lm.line.lineName,
        downstreamLineIds,
        downstreamLineNames,
        reason: 'effective_over_takt',
        bottleneckCtSec: lm.bottleneckCtSec,
        effectiveBottleneckCtSec: lm.bottleneckEffectiveCtSec,
        lineTaktSec: lm.taktTimeSec,
        utilizationPct: lm.effectiveTaktUtilizationPct,
        dailyCapacityShortfallUnits: shortfall,
        bufferRunwayHours: minRunway,
        message: `${lm.line.lineName} effective cycle time after uptime/quality loss (${roundTo(lm.bottleneckEffectiveCtSec, 1)}s) exceeds Line Takt (${roundTo(lm.taktTimeSec, 1)}s) — ${targetPhrase} (${Math.round(shortfall)} units/day effective deficit).`,
      });
    } else if (nearTakt) {
      synchronizationAlerts.push({
        id: `sync-${lineId}-near`,
        severity: 'warning',
        lineId,
        lineName: lm.line.lineName,
        downstreamLineIds,
        downstreamLineNames,
        reason: 'near_takt',
        bottleneckCtSec: lm.bottleneckCtSec,
        effectiveBottleneckCtSec: lm.bottleneckEffectiveCtSec,
        lineTaktSec: lm.taktTimeSec,
        utilizationPct: lm.taktUtilizationPct,
        dailyCapacityShortfallUnits: 0,
        bufferRunwayHours: null,
        message: `${lm.line.lineName} operates at ${roundTo(lm.taktUtilizationPct, 1)}% of Line Takt (${roundTo(lm.bottleneckCtSec, 1)}s vs ${roundTo(lm.taktTimeSec, 1)}s) — tight synchronization margin.`,
      });
    }
  }

  const orderedLines = topoOrder
    .map((id) => linesById[id])
    .filter((x): x is ComputedLineMetrics => Boolean(x));

  const connections = network.connections
    .map((c) => connMetricsById[c.id])
    .filter((x): x is ComputedConnectionMetrics => Boolean(x));

  const summary: CombinedMultiLineSummary = {
    customerDailyDemand,
    customerNetAvailableSecPerDay,
    customerTaktSec,
    combinedLeadTimeSec,
    combinedLeadTimeDays,
    combinedVaSec,
    valueAddedRatioPct,
    combinedBottleneckCtSec,
    combinedBottleneckEffectiveCtSec,
    systemBottleneckLabel,
    systemBottleneckLineId,
    totalWeightedFte,
    totalPeakShiftHeadcount,
    totalInterLineWipUnits,
    totalInLineWipUnits,
    criticalPathLineIds,
    criticalPathConnectionIds,
    parallelGroups,
    synchronizationAlerts,
    hasStarvationRisk: synchronizationAlerts.some(
      (a) => a.severity === 'critical' && a.downstreamLineIds.length > 0
    ),
  };

  return {
    networkId: network.id,
    linesById,
    orderedLines,
    connections,
    summary,
  };
}

/**
 * Projects any evaluated line from a Multi-Line Network into a full single-line ValueStreamMap
 * so the user can open it directly inside the existing VSMCanvas diagram.
 */
export function projectLineToValueStreamMap(
  lineMetrics: ComputedLineMetrics,
  network: MultiLineNetwork
): ValueStreamMap {
  const now = new Date().toISOString();
  const shifts = Math.max(1, lineMetrics.line.shiftsPerDay);
  const netHoursPerShift =
    shifts > 0 ? lineMetrics.line.netAvailableSecPerDay / 3600 / shifts : 7.5;
  const breakMinutesEach = 30;
  const hoursPerShift = Math.max(1, roundTo(netHoursPerShift + breakMinutesEach / 60, 2));
  const dailyDemandUnits = Math.max(1, Math.round(lineMetrics.effectiveDailyDemand));

  const processes = lineMetrics.stations.map((st, idx) => ({
    id: `ml-proc-${lineMetrics.line.lineId}-${idx + 1}`,
    order: idx + 1,
    name: st.processName,
    type: st.operators < 1 ? ('shared' as const) : ('dedicated' as const),
    cycleTimeSeconds: roundTo(st.cycleTimeSec, 2),
    changeoverSeconds: roundTo(st.changeoverSec, 2),
    uptimePercent: roundTo(st.uptimePct, 2),
    qualityPercent: roundTo(st.qualityPct, 2),
    operatorsCount: roundTo(st.operators, 2),
    batchSize: 1,
  }));

  const mapFlowMode = (mode: 'push' | 'pull' | 'fifo') => {
    if (mode === 'pull') return 'supermarket' as const;
    if (mode === 'fifo') return 'fifo' as const;
    return 'push' as const;
  };

  const buffers = [
    {
      id: `ml-buf-rm-${lineMetrics.line.lineId}`,
      afterProcessId: 'raw_materials',
      wipQuantity: Math.round(dailyDemandUnits * 1.5),
      calculatedDays: 1.5,
      flowType: 'push' as const,
    },
    ...lineMetrics.stations.map((st, idx) => ({
      id: `ml-buf-${lineMetrics.line.lineId}-${idx + 1}`,
      afterProcessId: processes[idx].id,
      wipQuantity: roundTo(st.wipAfterStepUnits, 1),
      calculatedDays: roundTo(st.wipWaitDays, 3),
      flowType: mapFlowMode(st.flowMode),
    })),
  ];

  return {
    id: `ml-proj-${network.id}-${lineMetrics.line.lineId}`,
    title: `${lineMetrics.line.lineName} (${network.name})`,
    organization: network.facility || 'Multi-Line Plant',
    productFamily:
      lineMetrics.products.map((p) => p.productName).join(' / ') || lineMetrics.line.lineName,
    author: 'Multi-Line VSM Studio',
    version: 1,
    stateType: 'current',
    createdAt: now,
    updatedAt: now,
    demand: {
      customerName:
        lineMetrics.line.lineType === 'main_assembly'
          ? 'OEM Customer'
          : 'Downstream Assembly Line',
      dailyDemandUnits,
      shiftsPerDay: shifts,
      hoursPerShift,
      breaksCount: 1,
      breakMinutesEach,
      shippingFrequency: 'Daily',
      shippingHoldingDays: 1,
      isCustomOrder: false,
    },
    supplier: {
      supplierName: 'Tier-1 Component Supply',
      procurementWaitingDays: 2,
      deliveryLeadTimeDays: 1,
      transportMode: 'truck',
      rawMaterialStockUnits: Math.round(dailyDemandUnits * 1.5),
    },
    informationFlow: {
      controlDepartment: 'Production Control / Mixed-Model ERP',
      orderReceptionChannel: 'Electronic EDI/Web',
      hasDatabaseStorage: true,
      createBuyingList: true,
      preliminaryScheduleDays: 5,
      weeklySchedule: true,
      scheduleDistribution: 'Electronic Kanban',
      scheduleFrequency: 'Daily',
    },
    processes,
    buffers,
    kaizenBursts: [],
    notes: `Projected from Multi-Line Network "${network.name}" (${lineMetrics.line.lineId}) using mixed-model demand-weighted station aggregation.`,
  };
}
