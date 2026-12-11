import type {
  CalculatedMetrics,
  SupplierInfo,
  ValueStreamMap,
  VendorItem,
  RawMaterialItem,
  ProcessStep,
  ProcessBottleneckAnalysis,
  BottleneckSeverity,
  StationWipTrackingItem,
  StationWipTrackingSummary,
  QueueBuildupSeverity,
  FlowType,
  CftTeamMember,
  ProjectCharter,
  VsmGovernanceTracking,
  VsmStageStatus,
} from '../types/vsm.ts';
import { TRACKER_CFT_DEPARTMENTS } from '../types/vsm.ts';

/**
 * Automated Bottleneck Identification Algorithm:
 * Evaluates every process step's Cycle Time (and Effective Cycle Time accounting for Uptime & Quality)
 * against Customer Takt Time, computes exact C/T : Takt ratios, ranks all steps descending by ratio,
 * and classifies severity ('critical' when C/T > Takt, 'warning' when 85%–100% of Takt,
 * 'pacemaker' for #1 highest ratio when <85% of Takt, and 'optimal' otherwise).
 */
export function identifyBottlenecks(
  processes: ProcessStep[],
  taktTimeSeconds: number
): ProcessBottleneckAnalysis[] {
  if (!processes || processes.length === 0) return [];

  const maxCt = processes.reduce((max, p) => Math.max(max, p.cycleTimeSeconds || 0), 0);

  // Build initial metrics per process step
  const preliminary = processes.map((p, idx) => {
    const ct = p.cycleTimeSeconds || 0;
    const uptimeRatio = Math.min(1, Math.max(0.01, (p.uptimePercent ?? 100) / 100));
    const qualityRatio = Math.min(1, Math.max(0.01, (p.qualityPercent ?? 100) / 100));
    const availabilityFactor = uptimeRatio * qualityRatio;
    const effectiveCycleTimeSeconds = Number((ct / availabilityFactor).toFixed(1));

    const ctToTaktRatio =
      taktTimeSeconds > 0 ? Number((ct / taktTimeSeconds).toFixed(2)) : 0;
    const ctToTaktPercent =
      taktTimeSeconds > 0 ? Number(((ct / taktTimeSeconds) * 100).toFixed(1)) : 0;
    const effectiveToTaktRatio =
      taktTimeSeconds > 0
        ? Number((effectiveCycleTimeSeconds / taktTimeSeconds).toFixed(2))
        : 0;
    const deltaFromTaktSeconds =
      taktTimeSeconds > 0 ? Number((ct - taktTimeSeconds).toFixed(1)) : 0;

    const isPrimaryBottleneck = maxCt > 0 && ct === maxCt;
    const isOverTakt = taktTimeSeconds > 0 && ct > taktTimeSeconds;
    const isNearTakt =
      taktTimeSeconds > 0 && !isOverTakt && ct / taktTimeSeconds >= 0.85;

    let severity: BottleneckSeverity = 'optimal';
    if (isOverTakt) {
      severity = 'critical';
    } else if (isNearTakt) {
      severity = 'warning';
    } else if (isPrimaryBottleneck) {
      severity = 'pacemaker';
    }

    return {
      processId: p.id,
      processName: p.name,
      order: p.order ?? idx + 1,
      cycleTimeSeconds: ct,
      effectiveCycleTimeSeconds,
      taktTimeSeconds,
      ctToTaktRatio,
      ctToTaktPercent,
      effectiveToTaktRatio,
      deltaFromTaktSeconds,
      rank: 1,
      isPrimaryBottleneck,
      isOverTakt,
      isNearTakt,
      severity,
    };
  });

  // Sort copy descending by C/T : Takt ratio (tie-break by effective C/T, then station order)
  const sortedByRatio = [...preliminary].sort((a, b) => {
    if (b.ctToTaktRatio !== a.ctToTaktRatio) return b.ctToTaktRatio - a.ctToTaktRatio;
    if (b.cycleTimeSeconds !== a.cycleTimeSeconds) return b.cycleTimeSeconds - a.cycleTimeSeconds;
    if (b.effectiveCycleTimeSeconds !== a.effectiveCycleTimeSeconds) {
      return b.effectiveCycleTimeSeconds - a.effectiveCycleTimeSeconds;
    }
    return a.order - b.order;
  });

  const rankById = new Map<string, number>();
  sortedByRatio.forEach((item, index) => {
    rankById.set(item.processId, index + 1);
  });

  return preliminary.map((item) => ({
    ...item,
    rank: rankById.get(item.processId) ?? 1,
  }));
}

/**
 * Normalizes supplier data so every VSM has a valid array of vendors and raw materials
 * even if created before multi-vendor / multi-raw-material support.
 */
export function getNormalizedSupplyChain(
  supplier: SupplierInfo,
  dailyDemandUnits: number = 440
): {
  vendors: VendorItem[];
  rawMaterials: RawMaterialItem[];
  criticalVendor: VendorItem;
  totalRawMaterialUnits: number;
  criticalRawMaterial: RawMaterialItem & { days: number };
  rawMaterialDays: number;
  sumRawMaterialUnits: number;
} {
  const dailyDemand = Math.max(1, dailyDemandUnits);
  const vendors: VendorItem[] =
    supplier.vendors && supplier.vendors.length > 0
      ? supplier.vendors
      : [
          {
            id: 'vendor-1',
            vendorName: supplier.supplierName || 'Primary Supplier',
            materialSupplied: 'Primary Raw Materials',
            procurementWaitingDays: supplier.procurementWaitingDays ?? 0,
            deliveryLeadTimeDays: supplier.deliveryLeadTimeDays ?? 0,
            transportMode: supplier.transportMode || 'truck',
          },
        ];

  const rawMaterials: RawMaterialItem[] =
    supplier.rawMaterials && supplier.rawMaterials.length > 0
      ? supplier.rawMaterials
      : [
          {
            id: 'rm-1',
            materialName: 'Primary Raw Stock',
            vendorId: vendors[0].id,
            vendorName: vendors[0].vendorName,
            stockUnits: supplier.rawMaterialStockUnits ?? 0,
            unitOfMeasure: 'units',
            bomQuantity: 1,
          },
        ];

  // Critical path vendor is the one with the longest combined procurement wait + delivery transit
  const criticalVendor = vendors.reduce((maxV, v) => {
    const currentTotal = (v.procurementWaitingDays || 0) + (v.deliveryLeadTimeDays || 0);
    const maxTotal = (maxV.procurementWaitingDays || 0) + (maxV.deliveryLeadTimeDays || 0);
    return currentTotal > maxTotal ? v : maxV;
  }, vendors[0]);

  const sumRawMaterialUnits = rawMaterials.reduce((sum, rm) => sum + (rm.stockUnits || 0), 0);

  // Find critical raw material component (highest inventory days considering BOM quantity)
  let criticalRm = rawMaterials[0];
  let maxDays = -1;

  rawMaterials.forEach((rm) => {
    const bom = Math.max(0.001, rm.bomQuantity ?? 1);
    const consumption = dailyDemand * bom;
    const days = (rm.stockUnits || 0) / consumption;
    if (days > maxDays) {
      maxDays = days;
      criticalRm = rm;
    }
  });

  const rawMaterialDays = Number(Math.max(0, maxDays).toFixed(2));
  const effectiveStockUnits = criticalRm.stockUnits || 0;

  return {
    vendors,
    rawMaterials,
    criticalVendor,
    totalRawMaterialUnits: effectiveStockUnits,
    criticalRawMaterial: {
      ...criticalRm,
      days: rawMaterialDays,
    },
    rawMaterialDays,
    sumRawMaterialUnits,
  };
}

/**
 * Synchronizes top-level SupplierInfo summary fields from its vendors[] and rawMaterials[] arrays.
 */
export function syncSupplierSummary(supplier: SupplierInfo): SupplierInfo {
  const { vendors, rawMaterials, criticalVendor, sumRawMaterialUnits } =
    getNormalizedSupplyChain(supplier);

  return {
    ...supplier,
    vendors,
    rawMaterials,
    supplierName:
      vendors.length > 1
        ? `${vendors[0].vendorName} (+${vendors.length - 1} more)`
        : criticalVendor.vendorName,
    procurementWaitingDays: criticalVendor.procurementWaitingDays,
    deliveryLeadTimeDays: criticalVendor.deliveryLeadTimeDays,
    transportMode: criticalVendor.transportMode,
    rawMaterialStockUnits: sumRawMaterialUnits,
  };
}

export function calculateRawMaterialDays(
  supplier: SupplierInfo,
  dailyDemandUnits: number
): number {
  const supply = getNormalizedSupplyChain(supplier, dailyDemandUnits);
  return supply.rawMaterialDays;
}

/**
 * Calculates all Lean Value Stream Mapping metrics according to the TPS & AIGPE masterclass standards.
 */
export function calculateVsmMetrics(map: ValueStreamMap): CalculatedMetrics {
  const { demand, supplier, processes, buffers } = map;
  const { criticalVendor, totalRawMaterialUnits } = getNormalizedSupplyChain(
    supplier,
    demand.dailyDemandUnits
  );

  // 1. Calculate Net Available Time (Ta) in seconds
  const grossSeconds = demand.hoursPerShift * 3600 * demand.shiftsPerDay;
  const breakSeconds = demand.breaksCount * demand.breakMinutesEach * 60 * demand.shiftsPerDay;
  const effectiveWorkingSeconds = Math.max(0, grossSeconds - breakSeconds);

  // 2. Calculate Takt Time (T = Ta / Td)
  const taktTimeSeconds = demand.dailyDemandUnits > 0
    ? Number((effectiveWorkingSeconds / demand.dailyDemandUnits).toFixed(1))
    : 0;

  // 3. Process Time (Sum of all station Cycle Times)
  const totalProcessTimeSeconds = processes.reduce((acc, p) => acc + (p.cycleTimeSeconds || 0), 0);

  // 4. Total Operators
  const totalOperators = Math.max(1, processes.reduce((acc, p) => acc + (p.operatorsCount || 0), 0));

  // 5. Apparent Line Cycle Time (Process Time / Total Operators)
  const cycleTimeSeconds = Number((totalProcessTimeSeconds / totalOperators).toFixed(2));

  // 6. Calculate inventory aging days for raw materials, buffers, and finished goods
  const dailyDemand = Math.max(1, demand.dailyDemandUnits);

  // Raw materials aging across all raw materials (maximum days coverage among components)
  const rawMaterialDays = calculateRawMaterialDays(supplier, dailyDemand);

  // In-process buffers aging
  let inProcessBufferDays = 0;
  let totalWipUnits = totalRawMaterialUnits;

  buffers.forEach((b) => {
    totalWipUnits += b.wipQuantity || 0;
    const days = Number(((b.wipQuantity || 0) / dailyDemand).toFixed(2));
    b.calculatedDays = days;
    inProcessBufferDays += days;
  });

  // Finished goods holding days
  const finishedGoodsDays = demand.shippingHoldingDays || 0;

  // 7. Storage Time (Raw aging + WIP buffer aging + FG holding days)
  const storageTimeDays = Number(
    (rawMaterialDays + inProcessBufferDays + finishedGoodsDays).toFixed(2)
  );

  // 8. Total Lead Time (Critical Vendor Order wait + Critical Vendor Transit + Storage Time + Value-Added Processing Days)
  const procurementWait = criticalVendor.procurementWaitingDays || 0;
  const supplierDelivery = criticalVendor.deliveryLeadTimeDays || 0;
  const valueAddedDays =
    effectiveWorkingSeconds > 0 ? totalProcessTimeSeconds / effectiveWorkingSeconds : 0;
  const leadTimeDays = Number(
    (procurementWait + supplierDelivery + storageTimeDays + valueAddedDays).toFixed(2)
  );

  // 9. Flow Efficiency (%): (Value Added seconds / Total Lead Time seconds) * 100
  // Note: 1 working day = effectiveWorkingSeconds (or 24 hours standard 86,400s)
  const totalLeadTimeSeconds = leadTimeDays * 86400;
  const flowEfficiencyPercent = totalLeadTimeSeconds > 0
    ? Number(((totalProcessTimeSeconds / totalLeadTimeSeconds) * 100).toFixed(3))
    : 0;

  // 10. Automated Bottleneck Identification (Cycle Time vs. Takt Time Ratios & Ranking)
  const bottleneckAnalysis = identifyBottlenecks(processes, taktTimeSeconds);
  const topBottleneck = [...bottleneckAnalysis].sort((a, b) => a.rank - b.rank)[0] || null;

  const bottleneckProcessId = topBottleneck ? topBottleneck.processId : null;
  const bottleneckProcessName = topBottleneck ? topBottleneck.processName : null;
  const maxCycleTimeSeconds = topBottleneck ? topBottleneck.cycleTimeSeconds : 0;
  const maxCtToTaktRatio = topBottleneck ? topBottleneck.ctToTaktRatio : 0;
  const overTaktCount = bottleneckAnalysis.filter((b) => b.isOverTakt).length;
  const nearTaktCount = bottleneckAnalysis.filter((b) => b.isNearTakt).length;

  // Demand is met if Cycle Time is <= Takt Time AND individual station CTs <= Takt Time
  const isDemandMet = taktTimeSeconds > 0 && cycleTimeSeconds <= taktTimeSeconds && maxCycleTimeSeconds <= taktTimeSeconds;

  return {
    effectiveWorkingSeconds,
    taktTimeSeconds,
    totalProcessTimeSeconds,
    cycleTimeSeconds,
    storageTimeDays,
    leadTimeDays,
    flowEfficiencyPercent,
    isDemandMet,
    bottleneckProcessId,
    bottleneckProcessName,
    maxCycleTimeSeconds,
    maxCtToTaktRatio,
    overTaktCount,
    nearTaktCount,
    bottleneckAnalysis,
    totalOperators,
    totalWipUnits,
  };
}

/**
 * Calculates per-station Work-in-Progress (WIP) tracking metrics across all stations,
 * evaluating upstream incoming queues, downstream outgoing queues, cycle-time imbalance,
 * and net hourly/daily queue build-up rates between nodes.
 */
export function calculateStationWipTracking(map: ValueStreamMap): StationWipTrackingSummary {
  const { demand, supplier, processes, buffers } = map;
  const { totalRawMaterialUnits } = getNormalizedSupplyChain(supplier);
  const metrics = calculateVsmMetrics(map);

  const dailyDemand = Math.max(1, demand.dailyDemandUnits);
  const netWorkingSeconds = Math.max(1, metrics.effectiveWorkingSeconds);
  const netWorkingHours = Math.max(0.5, netWorkingSeconds / 3600);
  const taktSeconds = Math.max(0.1, metrics.taktTimeSeconds);

  const totalInterProcessWipUnits = buffers.reduce((sum, b) => sum + (b.wipQuantity || 0), 0);
  const totalInterProcessWaitDays = Number((totalInterProcessWipUnits / dailyDemand).toFixed(2));
  const fgUnits = Math.round((demand.shippingHoldingDays || 0) * dailyDemand);
  const totalPlantWipUnits = totalRawMaterialUnits + totalInterProcessWipUnits + fgUnits;

  const stations: StationWipTrackingItem[] = processes.map((proc, idx) => {
    const ct = Math.max(0, proc.cycleTimeSeconds || 0);
    const uptimeRatio = Math.min(1, Math.max(0.01, (proc.uptimePercent ?? 100) / 100));
    const qualityRatio = Math.min(1, Math.max(0.01, (proc.qualityPercent ?? 100) / 100));
    const effectiveCt = ct > 0 ? Number((ct / (uptimeRatio * qualityRatio)).toFixed(1)) : 0;
    const ctToTaktRatio = Number((ct / taktSeconds).toFixed(2));

    // 1. Upstream / Incoming WIP Buffer feeding this station
    const prevProc = idx > 0 ? processes[idx - 1] : null;
    const upstreamBuf = prevProc
      ? buffers.find((b) => b.afterProcessId === prevProc.id)
      : buffers.find((b) => b.afterProcessId === 'raw_materials');

    let incomingBufferId: string | null = null;
    let incomingSourceLabel = 'Raw Material Warehouse';
    let incomingCanvasNodeType: 'supplier' | 'buffer' | 'process' = 'supplier';
    let incomingCanvasNodeId = 'supplier';
    let incomingWipUnits = totalRawMaterialUnits;
    let incomingFlowType: FlowType = 'push';

    if (idx === 0) {
      if (upstreamBuf) {
        incomingBufferId = upstreamBuf.id;
        incomingSourceLabel = `Raw Warehouse → ${proc.name}`;
        incomingCanvasNodeType = 'buffer';
        incomingCanvasNodeId = upstreamBuf.id;
        incomingWipUnits = upstreamBuf.wipQuantity || 0;
        incomingFlowType = upstreamBuf.flowType;
      } else {
        incomingSourceLabel = `Raw Warehouse → ${proc.name}`;
        incomingCanvasNodeType = 'supplier';
        incomingCanvasNodeId = 'supplier';
        incomingWipUnits = totalRawMaterialUnits;
      }
    } else if (prevProc) {
      incomingSourceLabel = `${prevProc.name} → ${proc.name}`;
      if (upstreamBuf) {
        incomingBufferId = upstreamBuf.id;
        incomingCanvasNodeType = 'buffer';
        incomingCanvasNodeId = upstreamBuf.id;
        incomingWipUnits = upstreamBuf.wipQuantity || 0;
        incomingFlowType = upstreamBuf.flowType;
      } else {
        incomingCanvasNodeType = 'process';
        incomingCanvasNodeId = prevProc.id;
        incomingWipUnits = 0;
        incomingFlowType = 'fifo';
      }
    }

    const incomingWaitDays = Number((incomingWipUnits / dailyDemand).toFixed(2));

    // 2. Downstream / Outgoing WIP Buffer exiting this station
    const nextProc = idx < processes.length - 1 ? processes[idx + 1] : null;
    const downstreamBuf = buffers.find((b) => b.afterProcessId === proc.id);

    let outgoingBufferId: string | null = null;
    let outgoingTargetLabel = 'Finished Goods Warehouse';
    let outgoingCanvasNodeType: 'customer' | 'buffer' | 'process' = 'customer';
    let outgoingCanvasNodeId = 'customer';
    let outgoingWipUnits = fgUnits;
    let outgoingFlowType: FlowType = 'push';

    if (nextProc) {
      outgoingTargetLabel = `${proc.name} → ${nextProc.name}`;
      if (downstreamBuf) {
        outgoingBufferId = downstreamBuf.id;
        outgoingCanvasNodeType = 'buffer';
        outgoingCanvasNodeId = downstreamBuf.id;
        outgoingWipUnits = downstreamBuf.wipQuantity || 0;
        outgoingFlowType = downstreamBuf.flowType;
      } else {
        outgoingCanvasNodeType = 'process';
        outgoingCanvasNodeId = nextProc.id;
        outgoingWipUnits = 0;
        outgoingFlowType = 'fifo';
      }
    } else {
      // Final station feeds Finished Goods Warehouse (or trailing buffer if present)
      if (downstreamBuf) {
        outgoingBufferId = downstreamBuf.id;
        outgoingTargetLabel = `${proc.name} → FG Warehouse`;
        outgoingCanvasNodeType = 'buffer';
        outgoingCanvasNodeId = downstreamBuf.id;
        outgoingWipUnits = downstreamBuf.wipQuantity || 0;
        outgoingFlowType = downstreamBuf.flowType;
      } else {
        outgoingTargetLabel = `${proc.name} → FG Warehouse`;
        outgoingCanvasNodeType = 'customer';
        outgoingCanvasNodeId = 'customer';
        outgoingWipUnits = fgUnits;
        outgoingFlowType = 'push';
      }
    }

    const outgoingWaitDays = Number((outgoingWipUnits / dailyDemand).toFixed(2));

    // 3. Inter-Node Throughput & Net Queue Accumulation Rate
    const stationOutputRatePerHour =
      effectiveCt > 0 ? Number((3600 / effectiveCt).toFixed(1)) : 0;

    let upstreamFeederRatePerHour = stationOutputRatePerHour;
    if (prevProc) {
      const prevCt = Math.max(0.1, prevProc.cycleTimeSeconds || 0);
      const prevUptime = Math.min(1, Math.max(0.01, (prevProc.uptimePercent ?? 100) / 100));
      const prevQuality = Math.min(1, Math.max(0.01, (prevProc.qualityPercent ?? 100) / 100));
      const prevEffCt = prevCt / (prevUptime * prevQuality);
      upstreamFeederRatePerHour = Number((3600 / prevEffCt).toFixed(1));
    } else {
      // First station is paced against customer demand rate (3600 / Takt)
      upstreamFeederRatePerHour = Number((3600 / taktSeconds).toFixed(1));
    }

    const netQueueAccumulationPerHour = Number(
      (upstreamFeederRatePerHour - stationOutputRatePerHour).toFixed(1)
    );
    const netQueueAccumulationPerDay = Math.round(
      netQueueAccumulationPerHour * netWorkingHours
    );

    const queueClearanceHours =
      stationOutputRatePerHour > 0
        ? Number((incomingWipUnits / stationOutputRatePerHour).toFixed(1))
        : 0;

    const totalStationWipUnits = incomingWipUnits + outgoingWipUnits;
    const totalStationWaitDays = Number((incomingWaitDays + outgoingWaitDays).toFixed(2));
    const interProcessAssociatedUnits =
      (idx > 0 ? incomingWipUnits : 0) + (nextProc ? outgoingWipUnits : 0);
    const shareOfInterProcessWipPercent =
      totalInterProcessWipUnits > 0
        ? Number(
            Math.min(
              100,
              ((interProcessAssociatedUnits / totalInterProcessWipUnits) * 100)
            ).toFixed(1)
          )
        : 0;

    // 4. Queue Build-Up Severity & Actionable Recommendation
    let queueSeverity: QueueBuildupSeverity = 'balanced_flow';
    let queueStatusLabel = 'Balanced Flow';
    let queueRecommendation = 'Incoming & outgoing WIP aligned with station cadence.';

    if (
      (netQueueAccumulationPerHour >= 2 && (incomingWaitDays >= 1.2 || ctToTaktRatio > 1)) ||
      incomingWaitDays >= 2.5 ||
      (ctToTaktRatio > 1.05 && incomingWipUnits >= dailyDemand)
    ) {
      queueSeverity = 'critical_buildup';
      queueStatusLabel = 'Critical Build-Up';
      queueRecommendation = prevProc
        ? `Upstream ${prevProc.name} outpaces ${proc.name} by +${Math.max(
            0,
            netQueueAccumulationPerHour
          )} pcs/hr (${incomingWipUnits.toLocaleString()} pcs queued). Balance C/T or cap with FIFO/Supermarket.`
        : `High raw material release (${incomingWipUnits.toLocaleString()} pcs / ${incomingWaitDays}d) exceeds station pull cadence.`;
    } else if (
      netQueueAccumulationPerHour > 0.5 ||
      incomingWaitDays >= 1.2 ||
      outgoingWaitDays >= 1.8
    ) {
      queueSeverity = 'moderate_queue';
      queueStatusLabel = 'Queue Accumulating';
      queueRecommendation =
        netQueueAccumulationPerHour > 0
          ? `Upstream feeds +${netQueueAccumulationPerHour} pcs/hr faster (+${netQueueAccumulationPerDay} pcs/day queue growth). Convert push buffer to Supermarket.`
          : `Buffer holds ${incomingWaitDays}d in-process wait (${incomingWipUnits.toLocaleString()} pcs). Right-size Kanban cap.`;
    } else if (netQueueAccumulationPerHour < -4 && incomingWipUnits < dailyDemand * 0.25) {
      queueSeverity = 'starved';
      queueStatusLabel = 'Starvation Risk';
      queueRecommendation = `${proc.name} runs faster than upstream feeder (${stationOutputRatePerHour} vs ${upstreamFeederRatePerHour} pcs/hr) with minimal buffer.`;
    }

    return {
      processId: proc.id,
      processName: proc.name,
      stepOrder: idx + 1,
      cycleTimeSeconds: ct,
      effectiveCycleTimeSeconds: effectiveCt,
      taktTimeSeconds: taktSeconds,
      ctToTaktRatio,
      incomingBufferId,
      incomingSourceLabel,
      incomingCanvasNodeType,
      incomingCanvasNodeId,
      incomingWipUnits,
      incomingWaitDays,
      incomingFlowType,
      outgoingBufferId,
      outgoingTargetLabel,
      outgoingCanvasNodeType,
      outgoingCanvasNodeId,
      outgoingWipUnits,
      outgoingWaitDays,
      outgoingFlowType,
      totalStationWipUnits,
      totalStationWaitDays,
      shareOfInterProcessWipPercent,
      upstreamFeederRatePerHour,
      stationOutputRatePerHour,
      netQueueAccumulationPerHour,
      netQueueAccumulationPerDay,
      queueClearanceHours,
      queueSeverity,
      queueStatusLabel,
      queueRecommendation,
    };
  });

  const criticalBuildupCount = stations.filter(
    (s) => s.queueSeverity === 'critical_buildup'
  ).length;
  const moderateQueueCount = stations.filter(
    (s) => s.queueSeverity === 'moderate_queue'
  ).length;

  const peakQueueStation =
    stations.length > 0
      ? [...stations].sort((a, b) => {
          // Prioritize stations with highest incoming inter-process queue + positive accumulation
          const scoreA = a.incomingWipUnits + Math.max(0, a.netQueueAccumulationPerDay);
          const scoreB = b.incomingWipUnits + Math.max(0, b.netQueueAccumulationPerDay);
          return scoreB - scoreA;
        })[0]
      : null;

  const avgWipPerStationUnits =
    stations.length > 0 ? Math.round(totalInterProcessWipUnits / stations.length) : 0;

  return {
    stations,
    totalInterProcessWipUnits,
    totalInterProcessWaitDays,
    totalPlantWipUnits,
    avgWipPerStationUnits,
    criticalBuildupCount,
    moderateQueueCount,
    peakQueueStation,
  };
}

/**
 * Compares Current State and Future State VSMs and generates deltas.
 */
export function compareVsmStates(currentMap: ValueStreamMap, futureMap: ValueStreamMap) {
  const current = calculateVsmMetrics(currentMap);
  const future = calculateVsmMetrics(futureMap);

  const leadTimeDaysReduction = Number((current.leadTimeDays - future.leadTimeDays).toFixed(2));
  const leadTimeReductionPercent = current.leadTimeDays > 0
    ? Number(((leadTimeDaysReduction / current.leadTimeDays) * 100).toFixed(1))
    : 0;

  const storageTimeDaysReduction = Number((current.storageTimeDays - future.storageTimeDays).toFixed(2));
  const processTimeSecondsReduction = current.totalProcessTimeSeconds - future.totalProcessTimeSeconds;
  const cycleTimeSecondsReduction = Number((current.cycleTimeSeconds - future.cycleTimeSeconds).toFixed(2));
  const flowEfficiencyGainPercent = Number((future.flowEfficiencyPercent - current.flowEfficiencyPercent).toFixed(3));
  const wipUnitsReduction = current.totalWipUnits - future.totalWipUnits;
  const wipReductionPercent = current.totalWipUnits > 0
    ? Number(((wipUnitsReduction / current.totalWipUnits) * 100).toFixed(1))
    : 0;

  return {
    current,
    future,
    deltas: {
      leadTimeDaysReduction,
      leadTimeReductionPercent,
      storageTimeDaysReduction,
      processTimeSecondsReduction,
      cycleTimeSecondsReduction,
      flowEfficiencyGainPercent,
      wipUnitsReduction,
      wipReductionPercent,
      isDemandMetCurrent: current.isDemandMet,
      isDemandMetFuture: future.isDemandMet,
    },
  };
}

export const DEFAULT_CFT_DEPARTMENTS = [
  'Logistic',
  'BE',
  'Production',
  'IE',
  'QA',
  'Maint',
] as const;

/**
 * Ensures every ValueStreamMap has a structured ProjectCharter and CFT Team list,
 * even for older maps created before CFT Team Formation was added.
 */
export function getNormalizedProjectCharter(map: ValueStreamMap): ProjectCharter {
  const existing = map.projectCharter;
  const dateObj = map.updatedAt ? new Date(map.updatedAt) : new Date();
  const monthYear = dateObj.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const defaultTeam: CftTeamMember[] = [
    { id: 'cft-1', department: 'Logistic', memberNames: 'Logistics Lead', role: 'Core Member' },
    { id: 'cft-2', department: 'BE', memberNames: 'Business Excellence Lead', role: 'Facilitator' },
    { id: 'cft-3', department: 'Production', memberNames: map.author || 'Production Lead', role: 'Process Owner' },
    { id: 'cft-4', department: 'IE', memberNames: 'Industrial Engineering Lead', role: 'Core Member' },
    { id: 'cft-5', department: 'QA', memberNames: 'Quality Assurance Lead', role: 'Core Member' },
    { id: 'cft-6', department: 'Maint', memberNames: 'Maintenance Lead', role: 'Core Member' },
  ];

  return {
    workshopTitle:
      existing?.workshopTitle ||
      `VSM workshop : ${map.organization || 'Plant Operations'} ${monthYear}`,
    workshopDate: existing?.workshopDate || monthYear,
    projectDescription:
      existing?.projectDescription ||
      `Conduct dock-to-dock value stream mapping for ${map.productFamily || map.title} to understand the current operational state and identify high-impact Lean improvements.`,
    problemStatement:
      existing?.problemStatement ||
      `Reduce end-to-end lead time, eliminate bottleneck constraints, and improve First Pass Yield (FPY) for ${map.productFamily || map.title}.`,
    processOwner: existing?.processOwner || map.author || 'Operations Manager',
    expectedBusinessResults:
      existing?.expectedBusinessResults ||
      'Understand the current situation & identify potential for improvements. Reduce waste within the process, i.e. overproduction, waiting time, transport, over-processing, inventory, rework, and unnecessary movement.',
    disclaimerOrg: existing?.disclaimerOrg || map.organization || 'Enterprise Operations',
    cftTeam:
      existing?.cftTeam && existing.cftTeam.length > 0 ? existing.cftTeam : defaultTeam,
  };
}

function toIsoDateOnly(val?: string): string {
  if (!val) return new Date().toISOString().split('T')[0];
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString().split('T')[0];
  return parsed.toISOString().split('T')[0];
}

export const DEFAULT_REVIEW_INTERVAL_MONTHS = 18; // 1.5 years
export const REVIEW_REMINDER_WINDOW_DAYS = 10;

export function addMonthsToIsoDate(isoDate: string, months: number): string {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  let year: number;
  let monthIdx: number;
  let day: number;
  if (match) {
    year = Number(match[1]);
    monthIdx = Number(match[2]) - 1;
    day = Number(match[3]);
  } else {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return '';
    year = parsed.getFullYear();
    monthIdx = parsed.getMonth();
    day = parsed.getDate();
  }

  const totalMonths = year * 12 + monthIdx + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = ((totalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(targetYear, targetMonthIdx + 1, 0).getDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  const yyyy = String(targetYear).padStart(4, '0');
  const mm = String(targetMonthIdx + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export interface ReviewReminderItem {
  map: ValueStreamMap;
  processOwner: string;
  processOwnerEmail: string;
  department: string;
  reviewDate: string;
  nextReviewDate: string;
  daysUntilReview: number;
  isOverdue: boolean;
}

export function getDaysUntilIsoDate(dateStr?: string): number | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  let target: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [yyyy, mm, dd] = trimmed.split('-').map(Number);
    target = new Date(yyyy, mm - 1, dd);
  } else if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
    const [dd, mm, yyyy] = trimmed.split('-').map(Number);
    target = new Date(yyyy, mm - 1, dd);
  } else {
    target = new Date(trimmed);
  }
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMidnight = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  return Math.round((targetMidnight - todayMidnight) / 86400000);
}

const TRACKING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a unique 3-character uppercase alphanumeric tracking number (e.g., K7P, 4M9)
 * for a VSM project (Current State only).
 */
export function generateTrackingNumber(existingNumbers: Iterable<string> = []): string {
  const used = new Set<string>();
  for (const num of existingNumbers) {
    if (num) used.add(num.trim().toUpperCase());
  }

  for (let attempt = 0; attempt < 500; attempt++) {
    let code = '';
    for (let i = 0; i < 3; i++) {
      const idx = Math.floor(Math.random() * TRACKING_ALPHABET.length);
      code += TRACKING_ALPHABET[idx];
    }
    if (!used.has(code)) {
      return code;
    }
  }
  return Math.random().toString(36).slice(2, 5).toUpperCase();
}

/**
 * Ensures every Current State VSM project has a unique 3-char alphanumeric tracking number,
 * and ensures Future State maps NEVER have a tracking number of their own.
 */
export function ensureProjectTrackingNumbers(maps: ValueStreamMap[]): ValueStreamMap[] {
  const used = new Set<string>();
  // First register valid existing tracking numbers on Current State maps
  maps.forEach((m) => {
    if (m.stateType === 'current' && m.trackingNumber) {
      const normalized = m.trackingNumber.trim().toUpperCase();
      if (/^[A-Z0-9]{3}$/.test(normalized) && !used.has(normalized)) {
        used.add(normalized);
      }
    }
  });

  const assignedInPass = new Set<string>();
  return maps.map((m) => {
    if (m.stateType === 'future') {
      if (m.trackingNumber !== undefined) {
        const clone = { ...m };
        delete clone.trackingNumber;
        return clone;
      }
      return m;
    }

    const existing = (m.trackingNumber || '').trim().toUpperCase();
    if (/^[A-Z0-9]{3}$/.test(existing) && !assignedInPass.has(existing)) {
      assignedInPass.add(existing);
      if (existing !== m.trackingNumber) {
        return { ...m, trackingNumber: existing };
      }
      return m;
    }

    const nextCode = generateTrackingNumber(new Set([...used, ...assignedInPass]));
    used.add(nextCode);
    assignedInPass.add(nextCode);
    return { ...m, trackingNumber: nextCode };
  });
}

/**
 * Strictly finds the Future State linked to a specific Current State via parentMapId ONLY.
 * Never falls back to another project's Future State or productFamily matching.
 */
export function findStrictFutureForCurrent(
  currentMap: ValueStreamMap | null | undefined,
  maps: ValueStreamMap[]
): ValueStreamMap | null {
  if (!currentMap || currentMap.stateType !== 'current') return null;
  return (
    maps.find((m) => m.stateType === 'future' && m.parentMapId === currentMap.id) || null
  );
}

/**
 * Strictly finds the parent Current State for a given map.
 * Returns null if a Future State has no valid parentMapId match.
 */
export function findStrictCurrentForMap(
  map: ValueStreamMap | null | undefined,
  maps: ValueStreamMap[]
): ValueStreamMap | null {
  if (!map) return null;
  if (map.stateType === 'current') return map;
  if (!map.parentMapId) return null;
  return (
    maps.find((m) => m.stateType === 'current' && m.id === map.parentMapId) || null
  );
}

/**
 * Strictly resolves the Current + Future pair for the active map.
 * Returns future: null when no Future State is strictly linked via parentMapId.
 */
export function getStrictProjectPair(
  activeMap: ValueStreamMap | null | undefined,
  maps: ValueStreamMap[]
): { current: ValueStreamMap | null; future: ValueStreamMap | null } {
  if (!activeMap) return { current: null, future: null };
  if (activeMap.stateType === 'current') {
    return {
      current: activeMap,
      future: findStrictFutureForCurrent(activeMap, maps),
    };
  }
  const parent = findStrictCurrentForMap(activeMap, maps);
  return {
    current: parent,
    future: activeMap,
  };
}

export function getReviewReminderProjects(
  maps: ValueStreamMap[],
  windowDays = REVIEW_REMINDER_WINDOW_DAYS
): ReviewReminderItem[] {
  // Check primary Value Streams (Current maps only so paired Future maps never duplicate reminders)
  const primaryMaps = maps.filter((m) => m.stateType === 'current');

  const dueItems: ReviewReminderItem[] = [];
  primaryMaps.forEach((m) => {
    const tracking = getNormalizedTracking(m);
    const charter = getNormalizedProjectCharter(m);
    const daysUntilReview = getDaysUntilIsoDate(tracking.nextReviewDate);
    if (daysUntilReview !== null && daysUntilReview <= windowDays) {
      dueItems.push({
        map: m,
        processOwner: charter.processOwner || tracking.projectLeader || 'Process Owner',
        processOwnerEmail: tracking.processOwnerEmail || '',
        department: tracking.department || 'Production',
        reviewDate: tracking.reviewDate,
        nextReviewDate: tracking.nextReviewDate,
        daysUntilReview,
        isOverdue: daysUntilReview < 0,
      });
    }
  });

  return dueItems.sort((a, b) => a.daysUntilReview - b.daysUntilReview);
}

export function inferCftInvolvementFromCharter(
  charter: ProjectCharter
): Record<string, boolean> {
  const flags: Record<string, boolean> = {};
  const memberDepts = charter.cftTeam
    .filter((m) => Boolean(m.department?.trim()) || Boolean(m.memberNames?.trim()))
    .map((m) => m.department.trim().toLowerCase());

  TRACKER_CFT_DEPARTMENTS.forEach((dept) => {
    const matched = memberDepts.some((md) =>
      dept.aliases.some((alias) => md === alias || md.includes(alias))
    );
    flags[dept.key] = matched;
  });

  return flags;
}

function normalizeStageStatus(val: unknown): VsmStageStatus | undefined {
  if (val === 'done' || val === 'in_progress' || val === 'pending') return val;
  return undefined;
}

export interface DerivedProjectStages {
  current: { status: VsmStageStatus; isManual: boolean };
  future: { status: VsmStageStatus; isManual: boolean };
  analysis: { status: VsmStageStatus; isManual: boolean };
}

export function deriveProjectStageStatuses(
  currentMap: ValueStreamMap | null,
  futureMap: ValueStreamMap | null,
  tracking?: VsmGovernanceTracking
): DerivedProjectStages {
  const autoCurrent: VsmStageStatus =
    currentMap && currentMap.processes.length > 0 && currentMap.demand.dailyDemandUnits > 0
      ? 'done'
      : currentMap
      ? 'in_progress'
      : 'pending';

  const hasFutureSignals = Boolean(
    (currentMap &&
      (currentMap.kaizenBursts.length > 0 || tracking?.processChange === 'Yes')) ||
      futureMap
  );
  const autoFuture: VsmStageStatus =
    futureMap && futureMap.processes.length > 0
      ? 'done'
      : hasFutureSignals
      ? 'in_progress'
      : 'pending';

  const bursts = [
    ...(currentMap?.kaizenBursts || []),
    ...(futureMap && futureMap.id !== currentMap?.id ? futureMap.kaizenBursts || [] : []),
  ];
  const hasMappedProcesses = Boolean(
    (currentMap && currentMap.processes.length > 0) ||
      (futureMap && futureMap.processes.length > 0)
  );
  const allBurstsImplemented =
    bursts.length > 0 && bursts.every((b) => b.status === 'implemented');
  const hasCompletedReviewEvidence = Boolean(
    (currentMap && currentMap.processes.length > 0 && futureMap && futureMap.processes.length > 0) ||
      allBurstsImplemented ||
      (tracking &&
        ((tracking.savingsEuro || 0) > 0 ||
          Boolean(tracking.lessonsLearned?.trim()) ||
          Boolean(tracking.comments?.toLowerCase().includes('reviewed'))))
  );

  const autoAnalysis: VsmStageStatus = !hasMappedProcesses
    ? 'pending'
    : hasCompletedReviewEvidence
    ? 'done'
    : 'in_progress';

  return {
    current: {
      status: normalizeStageStatus(tracking?.currentStage) || autoCurrent,
      isManual: Boolean(normalizeStageStatus(tracking?.currentStage)),
    },
    future: {
      status: normalizeStageStatus(tracking?.futureStage) || autoFuture,
      isManual: Boolean(normalizeStageStatus(tracking?.futureStage)),
    },
    analysis: {
      status: normalizeStageStatus(tracking?.analysisStage) || autoAnalysis,
      isManual: Boolean(normalizeStageStatus(tracking?.analysisStage)),
    },
  };
}

export function getNormalizedTracking(map: ValueStreamMap): VsmGovernanceTracking {
  const charter = getNormalizedProjectCharter(map);
  const existing = map.tracking;
  const fallbackReviewDate = toIsoDateOnly(map.updatedAt || map.createdAt);
  const inferredFlags = inferCftInvolvementFromCharter(charter);

  const mergedFlags: Record<string, boolean> = {};
  TRACKER_CFT_DEPARTMENTS.forEach((dept) => {
    if (existing?.cftInvolvement && dept.key in existing.cftInvolvement) {
      mergedFlags[dept.key] = Boolean(existing.cftInvolvement[dept.key]);
    } else {
      mergedFlags[dept.key] = Boolean(inferredFlags[dept.key]);
    }
  });

  const reviewDate = existing?.reviewDate || fallbackReviewDate;
  const nextReviewDate =
    existing?.nextReviewDate ||
    addMonthsToIsoDate(reviewDate, DEFAULT_REVIEW_INTERVAL_MONTHS);

  return {
    vsmType: existing?.vsmType || 'Product VSM',
    department: existing?.department || 'Production',
    projectLeader: existing?.projectLeader || charter.processOwner || map.author || '',
    champion: existing?.champion || '',
    processOwnerEmail: existing?.processOwnerEmail ?? '',
    currentStage: normalizeStageStatus(existing?.currentStage),
    futureStage: normalizeStageStatus(existing?.futureStage),
    analysisStage: normalizeStageStatus(existing?.analysisStage),
    processChange: existing?.processChange || 'No',
    reviewDate,
    nextReviewDate,
    calculatedSavingsText: existing?.calculatedSavingsText ?? '',
    savingsEuro: typeof existing?.savingsEuro === 'number' ? existing.savingsEuro : 0,
    lessonsLearned: existing?.lessonsLearned ?? '',
    jiraTicket: existing?.jiraTicket ?? '',
    comments: existing?.comments ?? '',
    cftInvolvement: mergedFlags,
  };
}

export interface PresentationSlideKpis {
  taktTimeSeconds: number;
  maxCycleTimeSeconds: number;
  apparentCycleTimeSeconds: number;
  avgOeePercent: number;
  leadTimeDays: number;
  storageTimeDays: number;
  totalProcessTimeSeconds: number;
  rolledFpyPercent: number;
  flowEfficiencyPercent: number;
  totalWipUnits: number;
  totalOperators: number;
  highestInventoryLabel: string;
  highestInventoryUnits: number;
  highestInventoryDays: number;
}

/**
 * Computes the executive Dock-to-Dock KPI summary block shown on VSM Current & Future State presentation slides.
 */
export function calculatePresentationKpis(map: ValueStreamMap): PresentationSlideKpis {
  const metrics = calculateVsmMetrics(map);
  const dailyDemand = Math.max(1, map.demand.dailyDemandUnits || 1);
  const supply = getNormalizedSupplyChain(map.supplier, dailyDemand);

  // OEE = average of station Uptime (%) across all stations
  const avgOeePercent =
    map.processes.length > 0
      ? Number(
          (
            map.processes.reduce((sum, p) => sum + (p.uptimePercent ?? 95), 0) /
            map.processes.length
          ).toFixed(1)
        )
      : 0;

  // FPY = average of station Quality Rate (%) across all stations
  const rolledFpyPercent =
    map.processes.length > 0
      ? Number(
          (
            map.processes.reduce((sum, p) => sum + (p.qualityPercent ?? 100), 0) /
            map.processes.length
          ).toFixed(1)
        )
      : 100;

  // Identify highest single inventory item across Raw Materials (accounting for BOM), WIP Buffers, and Finished Goods
  let highestInventoryLabel = supply.criticalRawMaterial.materialName || 'Raw Material Stock';
  let highestInventoryUnits = supply.criticalRawMaterial.stockUnits;
  let highestInventoryDays = Number(supply.rawMaterialDays.toFixed(1));

  // Build candidate inventory list
  const candidates: Array<{ label: string; units: number; days: number }> = [];
  supply.rawMaterials.forEach((rm) => {
    const bom = Math.max(0.001, rm.bomQuantity ?? 1);
    candidates.push({
      label: rm.materialName || 'Raw Material',
      units: rm.stockUnits || 0,
      days: Number(((rm.stockUnits || 0) / (dailyDemand * bom)).toFixed(1)),
    });
  });
  map.buffers.forEach((b) => {
    const afterProc = map.processes.find((p) => p.id === b.afterProcessId);
    candidates.push({
      label: afterProc ? `WIP after ${afterProc.name}` : 'In-Process WIP',
      units: b.wipQuantity || 0,
      days: Number(((b.wipQuantity || 0) / dailyDemand).toFixed(1)),
    });
  });
  const fgUnits = Math.round((map.demand.shippingHoldingDays || 0) * dailyDemand);
  if (fgUnits > 0) {
    candidates.push({
      label: 'Finished Goods Warehouse',
      units: fgUnits,
      days: Number((map.demand.shippingHoldingDays || 0).toFixed(1)),
    });
  }

  if (candidates.length > 0) {
    const top = candidates.reduce((best, cur) => (cur.days > best.days ? cur : best), candidates[0]);
    highestInventoryLabel = top.label;
    highestInventoryUnits = top.units;
    highestInventoryDays = top.days;
  }

  return {
    taktTimeSeconds: metrics.taktTimeSeconds,
    maxCycleTimeSeconds: metrics.maxCycleTimeSeconds,
    apparentCycleTimeSeconds: metrics.cycleTimeSeconds,
    avgOeePercent,
    leadTimeDays: metrics.leadTimeDays,
    storageTimeDays: metrics.storageTimeDays,
    totalProcessTimeSeconds: metrics.totalProcessTimeSeconds,
    rolledFpyPercent,
    flowEfficiencyPercent: metrics.flowEfficiencyPercent,
    totalWipUnits: metrics.totalWipUnits,
    totalOperators: metrics.totalOperators,
    highestInventoryLabel,
    highestInventoryUnits,
    highestInventoryDays,
  };
}


