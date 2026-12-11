/**
 * Pure Value Stream Evolution, Review-Cycle Promotion, and Multi-Line Composition Engine.
 *
 * Responsibilities:
 * 1. Build a complete Multi-Line Network directly from 2+ existing Single-Line VSMs + user-defined Line Connections.
 * 2. Create Future State clones for Multi-Line Networks.
 * 3. Promote Future State -> Current State on Review across Single-Line VSM, Multi-Line VSM, and Service SSM,
 *    preserving an immutable historical snapshot of every past Current State in `reviewHistory[]`.
 * 4. Compute longitudinal KPI Progression series & portfolio improvement summaries for the KPI Dashboard.
 */

import {
  FlowType,
  ValueStreamMap,
  VsmRevisionMetrics,
  VsmRevisionSnapshot,
} from '../types/vsm';
import {
  ConnectionType,
  InterLineFlowMode,
  LineConnection,
  LineType,
  MultiLineNetwork,
  MultiLineRollUpOptions,
  ProductMixItem,
  ProductionLine,
  StationFlowMode,
  StationInputRow,
} from '../types/multiLine';
import { SsmProject, SsmStateData } from '../types/ssm';
import { calculateVsmMetrics, generateTrackingNumber } from './vsmMath';
import { evaluateMultiLineNetwork } from './multiLineMath';
import { calculateSsmMetrics, cloneSsmCurrentToFuture } from '../modules/ssm/calculations';

// ============================================================================
// 1. MULTI-LINE COMPOSITION FROM EXISTING SINGLE-LINE VSMs
// ============================================================================

export interface ExistingLineSelection {
  map: ValueStreamMap;
  lineId: string;
  lineName: string;
  lineType: LineType;
}

export interface ComposeMultiLineFromSingleLinesInput {
  name: string;
  facility: string;
  description?: string;
  selectedLines: ExistingLineSelection[];
  connections: LineConnection[];
  options?: Partial<MultiLineRollUpOptions>;
  existingTrackingNumbers?: string[];
}

function mapSingleFlowToStationFlow(flowType?: FlowType): StationFlowMode {
  if (flowType === 'fifo') return 'fifo';
  if (flowType === 'pull_conwip' || flowType === 'pull_kanban' || flowType === 'supermarket') {
    return 'pull';
  }
  return 'push';
}

export function sanitizeLineIdFromMap(map: ValueStreamMap, index: number): string {
  const code = (map.trackingNumber || map.title || `L${index + 1}`)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 10);
  return `L${index + 1}_${code || 'LINE'}`;
}

/**
 * Smart default edge generator when the user selects 2+ existing Single-Line VSMs.
 * - If feeder(s) + main_assembly exist: SUPPLIER -> feeders -> main_assembly (converging_merge) -> CUSTOMER
 * - If parallel_sister lines exist: parallel_split feeding downstream or CUSTOMER
 * - Otherwise: clean sequential chain SUPPLIER -> L1 -> L2 -> ... -> CUSTOMER
 */
export function generateDefaultConnectionsForLines(
  selectedLines: Array<{ lineId: string; lineType: LineType; dailyDemand?: number }>
): LineConnection[] {
  if (selectedLines.length === 0) return [];
  const baseTs = Date.now().toString(36);
  const edges: LineConnection[] = [];

  const feeders = selectedLines.filter((l) => l.lineType === 'feeder_subassembly');
  const parallels = selectedLines.filter((l) => l.lineType === 'parallel_sister');
  const mains = selectedLines.filter((l) => l.lineType === 'main_assembly');

  if (feeders.length > 0 && mains.length > 0) {
    const primaryMain = mains[0];
    feeders.forEach((f, idx) => {
      edges.push({
        id: `conn-${baseTs}-sup-f${idx}`,
        fromLineId: 'SUPPLIER',
        toLineId: f.lineId,
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: Math.max(200, Math.round((f.dailyDemand || 500) * 1.5)),
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1800,
      });
      edges.push({
        id: `conn-${baseTs}-f${idx}-m0`,
        fromLineId: f.lineId,
        toLineId: primaryMain.lineId,
        connectionType: 'converging_merge',
        splitRatioOrBomQty: 1,
        interLineWipUnits: Math.max(100, Math.round((f.dailyDemand || 500) * 0.5)),
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 900,
      });
    });

    // Any parallel sisters also merge or split into main
    if (parallels.length > 0) {
      const splitShare = Number((1 / parallels.length).toFixed(2));
      parallels.forEach((p, idx) => {
        edges.push({
          id: `conn-${baseTs}-sup-p${idx}`,
          fromLineId: 'SUPPLIER',
          toLineId: p.lineId,
          connectionType: 'parallel_split',
          splitRatioOrBomQty: splitShare,
          interLineWipUnits: Math.max(150, Math.round((p.dailyDemand || 400) * 1.0)),
          interLineFlowMode: 'pull_supermarket',
          transferLeadTimeSec: 1200,
        });
        edges.push({
          id: `conn-${baseTs}-p${idx}-m0`,
          fromLineId: p.lineId,
          toLineId: primaryMain.lineId,
          connectionType: 'converging_merge',
          splitRatioOrBomQty: 1,
          interLineWipUnits: Math.max(100, Math.round((p.dailyDemand || 400) * 0.4)),
          interLineFlowMode: 'fifo',
          transferLeadTimeSec: 600,
        });
      });
    }

    // Chain additional main lines if > 1
    for (let i = 0; i < mains.length - 1; i++) {
      edges.push({
        id: `conn-${baseTs}-m${i}-m${i + 1}`,
        fromLineId: mains[i].lineId,
        toLineId: mains[i + 1].lineId,
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 250,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 600,
      });
    }

    const lastMain = mains[mains.length - 1];
    edges.push({
      id: `conn-${baseTs}-cust`,
      fromLineId: lastMain.lineId,
      toLineId: 'CUSTOMER',
      connectionType: 'sequential',
      splitRatioOrBomQty: 1,
      interLineWipUnits: Math.max(200, Math.round((lastMain.dailyDemand || 500) * 1.0)),
      interLineFlowMode: 'pull_supermarket',
      transferLeadTimeSec: 1800,
    });
    return edges;
  }

  if (parallels.length >= 2 && mains.length === 0 && feeders.length === 0) {
    const share = Number((1 / parallels.length).toFixed(2));
    parallels.forEach((p, idx) => {
      const ratio =
        idx === parallels.length - 1
          ? Number(Math.max(0.05, 1 - share * (parallels.length - 1)).toFixed(2))
          : share;
      edges.push({
        id: `conn-${baseTs}-sup-par${idx}`,
        fromLineId: 'SUPPLIER',
        toLineId: p.lineId,
        connectionType: 'parallel_split',
        splitRatioOrBomQty: ratio,
        interLineWipUnits: Math.max(150, Math.round((p.dailyDemand || 500) * 1.0)),
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1200,
      });
      edges.push({
        id: `conn-${baseTs}-par${idx}-cust`,
        fromLineId: p.lineId,
        toLineId: 'CUSTOMER',
        connectionType: 'parallel_split',
        splitRatioOrBomQty: ratio,
        interLineWipUnits: Math.max(150, Math.round((p.dailyDemand || 500) * 0.75)),
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1200,
      });
    });
    return edges;
  }

  // Fallback: Sequential chain SUPPLIER -> L0 -> L1 -> ... -> CUSTOMER
  edges.push({
    id: `conn-${baseTs}-sup`,
    fromLineId: 'SUPPLIER',
    toLineId: selectedLines[0].lineId,
    connectionType: 'sequential',
    splitRatioOrBomQty: 1,
    interLineWipUnits: Math.max(200, Math.round((selectedLines[0].dailyDemand || 500) * 1.2)),
    interLineFlowMode: 'pull_supermarket',
    transferLeadTimeSec: 1800,
  });

  for (let i = 0; i < selectedLines.length - 1; i++) {
    const src = selectedLines[i];
    const dst = selectedLines[i + 1];
    edges.push({
      id: `conn-${baseTs}-seq-${i}`,
      fromLineId: src.lineId,
      toLineId: dst.lineId,
      connectionType: 'sequential',
      splitRatioOrBomQty: 1,
      interLineWipUnits: Math.max(100, Math.round((src.dailyDemand || 500) * 0.5)),
      interLineFlowMode: 'pull_supermarket',
      transferLeadTimeSec: 900,
    });
  }

  const last = selectedLines[selectedLines.length - 1];
  edges.push({
    id: `conn-${baseTs}-cust`,
    fromLineId: last.lineId,
    toLineId: 'CUSTOMER',
    connectionType: 'sequential',
    splitRatioOrBomQty: 1,
    interLineWipUnits: Math.max(200, Math.round((last.dailyDemand || 500) * 1.0)),
    interLineFlowMode: 'pull_supermarket',
    transferLeadTimeSec: 1800,
  });

  return edges;
}

/**
 * Converts 2+ existing Single-Line `ValueStreamMap` projects + user-defined `LineConnection[]`
 * into a complete, live `MultiLineNetwork` ready for immediate Macro + Station-Level VSM rendering.
 */
export function buildMultiLineNetworkFromSingleLines(
  input: ComposeMultiLineFromSingleLinesInput
): MultiLineNetwork {
  if (input.selectedLines.length < 1) {
    throw new Error('At least one existing single-line VSM is required.');
  }

  const nowIso = new Date().toISOString();
  const trackingNumber = generateTrackingNumber(input.existingTrackingNumbers || []);

  const lines: ProductionLine[] = [];
  const productMix: ProductMixItem[] = [];
  const stationInputs: StationInputRow[] = [];

  input.selectedLines.forEach((sel, idx) => {
    const m = sel.map;
    const shifts = Math.max(0.5, Number(m.demand?.shiftsPerDay) || 2);
    const hoursPerShift = Math.max(1, Number(m.demand?.hoursPerShift) || 8);
    const breaksCount = Math.max(0, Number(m.demand?.breaksCount) || 0);
    const breakMins = Math.max(0, Number(m.demand?.breakMinutesEach) || 0);
    const netMinutesPerShift = Math.max(60, hoursPerShift * 60 - breaksCount * breakMins);
    const netAvailableSecPerDay = Math.round(shifts * netMinutesPerShift * 60);

    lines.push({
      lineId: sel.lineId,
      lineName: sel.lineName.trim() || m.title,
      lineType: sel.lineType,
      shiftsPerDay: shifts,
      netAvailableSecPerDay,
    });

    const dailyDemand = Math.max(1, Number(m.demand?.dailyDemandUnits) || 500);
    const productId = `P_${idx + 1}`;
    const productName = m.productFamily?.trim() || m.title;

    productMix.push({
      lineId: sel.lineId,
      productId,
      productName,
      dailyDemandUnits: dailyDemand,
    });

    const sortedProcesses = [...(m.processes || [])].sort((a, b) => a.order - b.order);
    const buffersByAfterId = new Map(
      (m.buffers || []).map((b) => [b.afterProcessId, b])
    );

    sortedProcesses.forEach((proc, pIdx) => {
      const buf = buffersByAfterId.get(proc.id);
      stationInputs.push({
        id: `st-${sel.lineId}-${pIdx + 1}-${Date.now().toString(36)}`,
        lineId: sel.lineId,
        stepOrder: (pIdx + 1) * 10,
        processName: proc.name,
        flowMode: mapSingleFlowToStationFlow(buf?.flowType),
        productMetrics: {
          [productId]: {
            cycleTimeSec: Math.max(0.1, Number(proc.cycleTimeSeconds) || 30),
            changeoverSec: Math.max(0, Number(proc.changeoverSeconds) || 0),
            uptimePct: Math.min(100, Math.max(1, Number(proc.uptimePercent) || 95)),
            qualityPct: Math.min(100, Math.max(1, Number(proc.qualityPercent) || 98)),
            operators: Math.max(0, Number(proc.operatorsCount) || 1),
            wipAfterStepUnits: Math.max(0, Number(buf?.wipQuantity) || 0),
          },
        },
      });
    });
  });

  const connections: LineConnection[] =
    input.connections.length > 0
      ? input.connections.map((c, idx) => ({
          ...c,
          id: c.id || `conn-${Date.now().toString(36)}-${idx}`,
          connectionType: (c.connectionType || 'sequential') as ConnectionType,
          interLineFlowMode: (c.interLineFlowMode || 'pull_supermarket') as InterLineFlowMode,
          splitRatioOrBomQty: Number(c.splitRatioOrBomQty) > 0 ? Number(c.splitRatioOrBomQty) : 1,
          interLineWipUnits: Math.max(0, Number(c.interLineWipUnits) || 0),
          transferLeadTimeSec: Math.max(0, Number(c.transferLeadTimeSec) || 0),
        }))
      : generateDefaultConnectionsForLines(
          input.selectedLines.map((s) => ({
            lineId: s.lineId,
            lineType: s.lineType,
            dailyDemand: s.map.demand?.dailyDemandUnits,
          }))
        );

  return {
    id: `ml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    trackingNumber,
    revisionNumber: 1,
    name: input.name.trim() || 'Composed Multi-Line Value Stream',
    facility:
      input.facility.trim() ||
      input.selectedLines[0]?.map.organization ||
      'Enterprise Operations',
    description:
      input.description?.trim() ||
      `Composed from ${input.selectedLines.length} existing single-line VSMs (${input.selectedLines
        .map((l) => l.lineName)
        .join(' → ')}).`,
    updatedAt: nowIso,
    lines,
    connections,
    productMix,
    stationInputs,
    options: {
      vaRollUpMode: input.options?.vaRollUpMode || 'sum_all',
      parallelLeadTimeMode: input.options?.parallelLeadTimeMode || 'demand_weighted',
      yieldAdjustedDemand: Boolean(input.options?.yieldAdjustedDemand),
    },
    futureNetwork: null,
    reviewHistory: [],
  };
}

// ============================================================================
// 2. MULTI-LINE FUTURE STATE CLONE & TRACKING NORMALIZATION
// ============================================================================

export function ensureMultiLineTrackingNumbers(
  networks: MultiLineNetwork[],
  reservedCodes: string[] = []
): MultiLineNetwork[] {
  const used = new Set<string>(reservedCodes.filter(Boolean));
  networks.forEach((n) => {
    if (n.trackingNumber) used.add(n.trackingNumber);
  });

  return networks.map((n) => {
    if (n.trackingNumber && n.revisionNumber) return n;
    let code = n.trackingNumber;
    if (!code) {
      code = generateTrackingNumber(Array.from(used));
      used.add(code);
    }
    return {
      ...n,
      trackingNumber: code,
      revisionNumber: n.revisionNumber || 1,
    };
  });
}

/**
 * Generates an optimized Future State clone of a Multi-Line Network (pull supermarkets,
 * ~35% inter-line WIP cut, ~25% in-line WIP cut, ~10% cycle-time/changeover improvement).
 */
export function createMultiLineFutureClone(source: MultiLineNetwork): MultiLineNetwork {
  const copy: MultiLineNetwork = JSON.parse(JSON.stringify(source));
  delete copy.futureNetwork;
  delete copy.reviewHistory;

  return {
    ...copy,
    id: `${source.id}-future-${Date.now().toString(36)}`,
    name: source.name.endsWith('Future State') ? source.name : `${source.name} — Future State`,
    updatedAt: new Date().toISOString(),
    connections: copy.connections.map((c) => ({
      ...c,
      interLineFlowMode: c.interLineFlowMode === 'push' ? 'pull_supermarket' : c.interLineFlowMode,
      interLineWipUnits: Math.max(20, Math.round(c.interLineWipUnits * 0.55)),
      transferLeadTimeSec: Math.max(120, Math.round(c.transferLeadTimeSec * 0.7)),
    })),
    stationInputs: copy.stationInputs.map((st) => {
      const nextMetrics: typeof st.productMetrics = {};
      Object.entries(st.productMetrics).forEach(([pid, pm]) => {
        nextMetrics[pid] = {
          ...pm,
          cycleTimeSec: pm.cycleTimeSec > 0 ? Number((pm.cycleTimeSec * 0.92).toFixed(1)) : 0,
          changeoverSec: Math.round(pm.changeoverSec * 0.75),
          uptimePct: Math.min(99.5, Number((pm.uptimePct + 2).toFixed(1))),
          wipAfterStepUnits: Math.max(0, Math.round(pm.wipAfterStepUnits * 0.6)),
        };
      });
      return {
        ...st,
        flowMode: st.flowMode === 'push' ? 'pull' : st.flowMode,
        productMetrics: nextMetrics,
      };
    }),
  };
}

// ============================================================================
// 3. CONTINUOUS REVIEW CYCLE PROMOTION (FUTURE -> CURRENT + ARCHIVE OLD VSM)
// ============================================================================

export interface ReviewPromotionParams {
  cycleLabel: string;
  reviewer: string;
  reviewNotes: string;
  reviewedAt?: string;
  initializeNextFuture: boolean;
}

export function extractSingleLineRevisionMetrics(map: ValueStreamMap): VsmRevisionMetrics {
  const m = calculateVsmMetrics(map);
  return {
    leadTimeDays: m.leadTimeDays,
    leadTimeHours: Number((m.leadTimeDays * 24).toFixed(2)),
    vaTimeSec: m.totalProcessTimeSeconds,
    pcePct: m.flowEfficiencyPercent,
    taktTimeSec: m.taktTimeSeconds,
    dailyDemand: map.demand?.dailyDemandUnits || 0,
    wipDays: m.storageTimeDays,
    bottleneckName: m.bottleneckProcessName,
    kaizenCount: map.kaizenBursts?.length || 0,
  };
}

export function extractMultiLineRevisionMetrics(net: MultiLineNetwork): VsmRevisionMetrics {
  const ev = evaluateMultiLineNetwork(net);
  const s = ev.summary;
  return {
    leadTimeDays: Number(s.combinedLeadTimeDays.toFixed(2)),
    leadTimeHours: Number((s.combinedLeadTimeSec / 3600).toFixed(2)),
    vaTimeSec: Math.round(s.combinedVaSec),
    pcePct: Number(s.valueAddedRatioPct.toFixed(2)),
    taktTimeSec: Number(s.customerTaktSec.toFixed(1)),
    dailyDemand: Math.round(s.customerDailyDemand),
    bottleneckName: s.systemBottleneckLabel,
    kaizenCount: 0,
  };
}

export function extractSsmRevisionMetrics(state: SsmStateData): VsmRevisionMetrics {
  const m = calculateSsmMetrics(state);
  const hrsPerDay = Math.max(1, state.profile.netOperatingHrsPerDay || 8);
  return {
    leadTimeDays: Number((m.totalLeadTimeHrs / hrsPerDay).toFixed(2)),
    leadTimeHours: m.totalLeadTimeHrs,
    vaTimeSec: Math.round(m.vaMin * 60),
    pcePct: m.pcePct,
    taktTimeSec: Math.round(m.taktTimeMin * 60),
    dailyDemand: m.dailyDemand,
    rolledCaPct: m.rolledCaPct,
    slaStatus: m.slaStatus,
    bottleneckName: m.bottleneckRole?.roleName || null,
    kaizenCount: state.kaizenLog.length,
  };
}

/**
 * Promotes a Single-Line Product VSM's Future State to become the new Current State.
 * - Archives the previous Current State into `reviewHistory[]` (deep clone without recursive history).
 * - Preserves project ID, trackingNumber, and increments `revisionNumber`.
 * - Optionally creates a fresh Next Future State linked 1-to-1 to the newly promoted Current State.
 */
export function promoteSingleLineFutureToCurrent(
  currentMap: ValueStreamMap,
  futureMap: ValueStreamMap,
  params: ReviewPromotionParams
): {
  nextCurrent: ValueStreamMap;
  nextFuture: ValueStreamMap | null;
  archivedSnapshot: VsmRevisionSnapshot<ValueStreamMap>;
} {
  const nowIso = params.reviewedAt || new Date().toISOString();
  const prevRev = currentMap.revisionNumber || 1;

  const cleanOldCurrent: ValueStreamMap = JSON.parse(JSON.stringify(currentMap));
  delete cleanOldCurrent.reviewHistory;

  const archivedSnapshot: VsmRevisionSnapshot<ValueStreamMap> = {
    id: `rev-${currentMap.id}-${prevRev}-${Date.now().toString(36)}`,
    revisionNumber: prevRev,
    cycleLabel: params.cycleLabel.trim() || `Cycle ${prevRev} (Baseline)`,
    reviewedAt: nowIso,
    reviewer: params.reviewer.trim() || currentMap.author || 'VSM Team',
    reviewNotes: params.reviewNotes.trim() || 'Promoted Future State to Current State on review.',
    metrics: extractSingleLineRevisionMetrics(currentMap),
    snapshotData: cleanOldCurrent,
  };

  const clonedFuture: ValueStreamMap = JSON.parse(JSON.stringify(futureMap));
  const cleanTitle = currentMap.title.replace(/\s*[-—]\s*Future State$/i, '').trim();

  const nextCurrent: ValueStreamMap = {
    ...clonedFuture,
    id: currentMap.id,
    projectType: 'product_vsm',
    trackingNumber: currentMap.trackingNumber,
    revisionNumber: prevRev + 1,
    reviewHistory: [...(currentMap.reviewHistory || []), archivedSnapshot],
    title: cleanTitle || currentMap.title,
    stateType: 'current',
    parentMapId: undefined,
    createdAt: currentMap.createdAt,
    updatedAt: nowIso,
    version: (currentMap.version || 1) + 1,
    tracking: currentMap.tracking
      ? {
          ...currentMap.tracking,
          reviewDate: nowIso.slice(0, 10),
          currentStage: 'done',
          futureStage: params.initializeNextFuture ? 'in_progress' : 'pending',
          lessonsLearned: params.reviewNotes.trim() || currentMap.tracking.lessonsLearned,
        }
      : undefined,
  };

  let nextFuture: ValueStreamMap | null = null;
  if (params.initializeNextFuture) {
    const baseNextFut: ValueStreamMap = JSON.parse(JSON.stringify(nextCurrent));
    delete baseNextFut.trackingNumber;
    delete baseNextFut.reviewHistory;

    nextFuture = {
      ...baseNextFut,
      id: `vsm-future-${Date.now().toString(36)}`,
      trackingNumber: undefined,
      title: `${nextCurrent.title} - Future State`,
      stateType: 'future',
      parentMapId: nextCurrent.id,
      revisionNumber: prevRev + 1,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      supplier: {
        ...baseNextFut.supplier,
        rawMaterialStockUnits: Math.max(
          10,
          Math.round((baseNextFut.supplier.rawMaterialStockUnits || 100) * 0.75)
        ),
        rawMaterials: baseNextFut.supplier.rawMaterials?.map((rm) => ({
          ...rm,
          stockUnits: Math.max(10, Math.round(rm.stockUnits * 0.75)),
        })),
      },
      buffers: baseNextFut.buffers.map((b, i) => ({
        ...b,
        id: `buf-nf-${Date.now().toString(36)}-${i}`,
        flowType: 'pull_kanban',
        wipQuantity: Math.max(2, Math.round((b.wipQuantity || 10) * 0.65)),
      })),
      notes: `Cycle ${prevRev + 1} Next Future State initialized after promoting Cycle ${prevRev}.`,
    };
  }

  return { nextCurrent, nextFuture, archivedSnapshot };
}

/**
 * Promotes a Multi-Line Product VSM's Future Network to become the new Current State.
 */
export function promoteMultiLineFutureToCurrent(
  currentNet: MultiLineNetwork,
  params: ReviewPromotionParams
): {
  nextNetwork: MultiLineNetwork;
  archivedSnapshot: VsmRevisionSnapshot<MultiLineNetwork>;
} {
  if (!currentNet.futureNetwork) {
    throw new Error('Cannot promote Multi-Line VSM without a Future State.');
  }
  const nowIso = params.reviewedAt || new Date().toISOString();
  const prevRev = currentNet.revisionNumber || 1;

  const cleanOldCurrent: MultiLineNetwork = JSON.parse(JSON.stringify(currentNet));
  delete cleanOldCurrent.futureNetwork;
  delete cleanOldCurrent.reviewHistory;

  const archivedSnapshot: VsmRevisionSnapshot<MultiLineNetwork> = {
    id: `rev-${currentNet.id}-${prevRev}-${Date.now().toString(36)}`,
    revisionNumber: prevRev,
    cycleLabel: params.cycleLabel.trim() || `Cycle ${prevRev} (Baseline)`,
    reviewedAt: nowIso,
    reviewer: params.reviewer.trim() || 'VSM Team',
    reviewNotes: params.reviewNotes.trim() || 'Promoted Multi-Line Future State to Current State.',
    metrics: extractMultiLineRevisionMetrics(currentNet),
    snapshotData: cleanOldCurrent,
  };

  const promoted: MultiLineNetwork = JSON.parse(JSON.stringify(currentNet.futureNetwork));
  delete promoted.futureNetwork;
  delete promoted.reviewHistory;

  const cleanName = currentNet.name.replace(/\s*[-—]\s*Future State$/i, '').trim();

  const nextCurrentCore: MultiLineNetwork = {
    ...promoted,
    id: currentNet.id,
    trackingNumber: currentNet.trackingNumber,
    revisionNumber: prevRev + 1,
    name: cleanName || currentNet.name,
    facility: currentNet.facility,
    updatedAt: nowIso,
    reviewHistory: [...(currentNet.reviewHistory || []), archivedSnapshot],
    futureNetwork: null,
  };

  if (params.initializeNextFuture) {
    nextCurrentCore.futureNetwork = createMultiLineFutureClone(nextCurrentCore);
  }

  return { nextNetwork: nextCurrentCore, archivedSnapshot };
}

/**
 * Promotes a Service SSM project's Future State to become the new Current State.
 */
export function promoteSsmFutureToCurrent(
  project: SsmProject,
  params: ReviewPromotionParams
): {
  nextProject: SsmProject;
  archivedSnapshot: VsmRevisionSnapshot<SsmStateData>;
} {
  if (!project.futureState) {
    throw new Error('Cannot promote Service VSM without a Future State.');
  }
  const nowIso = params.reviewedAt || new Date().toISOString();
  const prevRev = project.revisionNumber || 1;

  const cleanOldState: SsmStateData = JSON.parse(JSON.stringify(project.currentState));

  const archivedSnapshot: VsmRevisionSnapshot<SsmStateData> = {
    id: `rev-${project.id}-${prevRev}-${Date.now().toString(36)}`,
    revisionNumber: prevRev,
    cycleLabel: params.cycleLabel.trim() || `Cycle ${prevRev} (Baseline)`,
    reviewedAt: nowIso,
    reviewer: params.reviewer.trim() || project.tracking?.projectLeader || 'Service Excellence Team',
    reviewNotes: params.reviewNotes.trim() || 'Promoted Service VSM Future State to Current State.',
    metrics: extractSsmRevisionMetrics(project.currentState),
    snapshotData: cleanOldState,
  };

  const promotedState: SsmStateData = JSON.parse(JSON.stringify(project.futureState));
  promotedState.profile = {
    ...promotedState.profile,
    stateType: 'current',
  };
  // Remove eliminated steps cleanly when promoting to real Current State
  promotedState.steps = promotedState.steps
    .filter((s) => !s.eliminated)
    .map((s, idx) => ({ ...s, stepOrder: idx + 1, eliminated: false }));
  const survivingStepIds = new Set(promotedState.steps.map((s) => s.stepId));
  promotedState.handoffs = promotedState.handoffs.filter(
    (h) => survivingStepIds.has(h.fromStepId) && survivingStepIds.has(h.toStepId)
  );
  promotedState.kaizenLog = promotedState.kaizenLog.map((k) => ({
    ...k,
    status: k.appliedInFuture ? 'done' : k.status,
    appliedInFuture: false,
  }));

  const nextFuture = params.initializeNextFuture ? cloneSsmCurrentToFuture(promotedState) : null;

  const nextProject: SsmProject = {
    ...project,
    revisionNumber: prevRev + 1,
    updatedAt: nowIso,
    version: (project.version || 1) + 1,
    currentState: promotedState,
    futureState: nextFuture,
    reviewHistory: [...(project.reviewHistory || []), archivedSnapshot],
    tracking: {
      ...project.tracking,
      reviewDate: nowIso.slice(0, 10),
      currentStage: 'done',
      futureStage: nextFuture ? 'in_progress' : 'pending',
      lessonsLearned: params.reviewNotes.trim() || project.tracking.lessonsLearned,
    },
  };

  return { nextProject, archivedSnapshot };
}

// ============================================================================
// 4. LONGITUDINAL KPI PROGRESSION & PORTFOLIO DASHBOARD ANALYTICS
// ============================================================================

export interface KpiProgressionPoint {
  key: string;
  revisionNumber: number;
  label: string;
  stageKind: 'historical' | 'current' | 'future';
  date: string;
  reviewer?: string;
  reviewNotes?: string;
  metrics: VsmRevisionMetrics;
  snapshotId?: string;
}

export interface ProjectKpiJourney {
  projectId: string;
  projectKind: 'single' | 'multiline' | 'service_ssm';
  trackingNumber: string;
  title: string;
  facility: string;
  revisionNumber: number;
  points: KpiProgressionPoint[];
  /** Baseline (first historical or current) -> Latest Current deltas */
  baselineLeadTimeDays: number;
  currentLeadTimeDays: number;
  futureLeadTimeDays: number | null;
  leadTimeReductionPct: number;
  baselinePcePct: number;
  currentPcePct: number;
  futurePcePct: number | null;
  pceGainPts: number;
  reviewCyclesCompleted: number;
}

export function buildSingleLineKpiJourney(
  currentMap: ValueStreamMap,
  futureMap: ValueStreamMap | null
): ProjectKpiJourney {
  const history = currentMap.reviewHistory || [];
  const points: KpiProgressionPoint[] = history.map((h) => ({
    key: h.id,
    revisionNumber: h.revisionNumber,
    label: `Rev ${h.revisionNumber}`,
    stageKind: 'historical',
    date: h.reviewedAt.slice(0, 10),
    reviewer: h.reviewer,
    reviewNotes: h.reviewNotes,
    metrics: h.metrics,
    snapshotId: h.id,
  }));

  const currentRev = currentMap.revisionNumber || history.length + 1;
  const currentMetrics = extractSingleLineRevisionMetrics(currentMap);
  points.push({
    key: `${currentMap.id}-current`,
    revisionNumber: currentRev,
    label: `Rev ${currentRev} (Current)`,
    stageKind: 'current',
    date: (currentMap.updatedAt || new Date().toISOString()).slice(0, 10),
    metrics: currentMetrics,
  });

  let futureMetrics: VsmRevisionMetrics | null = null;
  if (futureMap) {
    futureMetrics = extractSingleLineRevisionMetrics(futureMap);
    points.push({
      key: `${futureMap.id}-future`,
      revisionNumber: currentRev + 1,
      label: 'Target Future',
      stageKind: 'future',
      date: (futureMap.updatedAt || new Date().toISOString()).slice(0, 10),
      metrics: futureMetrics,
    });
  }

  const baseline = points[0].metrics;
  const ltRedPct =
    baseline.leadTimeDays > 0
      ? Number(
          (((baseline.leadTimeDays - currentMetrics.leadTimeDays) / baseline.leadTimeDays) * 100).toFixed(1)
        )
      : 0;

  return {
    projectId: currentMap.id,
    projectKind: 'single',
    trackingNumber: currentMap.trackingNumber || '---',
    title: currentMap.title,
    facility: currentMap.organization,
    revisionNumber: currentRev,
    points,
    baselineLeadTimeDays: baseline.leadTimeDays,
    currentLeadTimeDays: currentMetrics.leadTimeDays,
    futureLeadTimeDays: futureMetrics ? futureMetrics.leadTimeDays : null,
    leadTimeReductionPct: ltRedPct,
    baselinePcePct: baseline.pcePct,
    currentPcePct: currentMetrics.pcePct,
    futurePcePct: futureMetrics ? futureMetrics.pcePct : null,
    pceGainPts: Number((currentMetrics.pcePct - baseline.pcePct).toFixed(2)),
    reviewCyclesCompleted: history.length,
  };
}

export function buildMultiLineKpiJourney(net: MultiLineNetwork): ProjectKpiJourney {
  const history = net.reviewHistory || [];
  const points: KpiProgressionPoint[] = history.map((h) => ({
    key: h.id,
    revisionNumber: h.revisionNumber,
    label: `Rev ${h.revisionNumber}`,
    stageKind: 'historical',
    date: h.reviewedAt.slice(0, 10),
    reviewer: h.reviewer,
    reviewNotes: h.reviewNotes,
    metrics: h.metrics,
    snapshotId: h.id,
  }));

  const currentRev = net.revisionNumber || history.length + 1;
  const currentMetrics = extractMultiLineRevisionMetrics(net);
  points.push({
    key: `${net.id}-current`,
    revisionNumber: currentRev,
    label: `Rev ${currentRev} (Current)`,
    stageKind: 'current',
    date: (net.updatedAt || new Date().toISOString()).slice(0, 10),
    metrics: currentMetrics,
  });

  let futureMetrics: VsmRevisionMetrics | null = null;
  if (net.futureNetwork) {
    futureMetrics = extractMultiLineRevisionMetrics(net.futureNetwork);
    points.push({
      key: `${net.id}-future`,
      revisionNumber: currentRev + 1,
      label: 'Target Future',
      stageKind: 'future',
      date: (net.futureNetwork.updatedAt || new Date().toISOString()).slice(0, 10),
      metrics: futureMetrics,
    });
  }

  const baseline = points[0].metrics;
  const ltRedPct =
    baseline.leadTimeDays > 0
      ? Number(
          (((baseline.leadTimeDays - currentMetrics.leadTimeDays) / baseline.leadTimeDays) * 100).toFixed(1)
        )
      : 0;

  return {
    projectId: net.id,
    projectKind: 'multiline',
    trackingNumber: net.trackingNumber || 'MLN',
    title: net.name,
    facility: net.facility || 'Plant Network',
    revisionNumber: currentRev,
    points,
    baselineLeadTimeDays: baseline.leadTimeDays,
    currentLeadTimeDays: currentMetrics.leadTimeDays,
    futureLeadTimeDays: futureMetrics ? futureMetrics.leadTimeDays : null,
    leadTimeReductionPct: ltRedPct,
    baselinePcePct: baseline.pcePct,
    currentPcePct: currentMetrics.pcePct,
    futurePcePct: futureMetrics ? futureMetrics.pcePct : null,
    pceGainPts: Number((currentMetrics.pcePct - baseline.pcePct).toFixed(2)),
    reviewCyclesCompleted: history.length,
  };
}

export function buildSsmKpiJourney(project: SsmProject): ProjectKpiJourney {
  const history = project.reviewHistory || [];
  const points: KpiProgressionPoint[] = history.map((h) => ({
    key: h.id,
    revisionNumber: h.revisionNumber,
    label: `Rev ${h.revisionNumber}`,
    stageKind: 'historical',
    date: h.reviewedAt.slice(0, 10),
    reviewer: h.reviewer,
    reviewNotes: h.reviewNotes,
    metrics: h.metrics,
    snapshotId: h.id,
  }));

  const currentRev = project.revisionNumber || history.length + 1;
  const currentMetrics = extractSsmRevisionMetrics(project.currentState);
  points.push({
    key: `${project.id}-current`,
    revisionNumber: currentRev,
    label: `Rev ${currentRev} (Current)`,
    stageKind: 'current',
    date: (project.updatedAt || new Date().toISOString()).slice(0, 10),
    metrics: currentMetrics,
  });

  let futureMetrics: VsmRevisionMetrics | null = null;
  if (project.futureState) {
    futureMetrics = extractSsmRevisionMetrics(project.futureState);
    points.push({
      key: `${project.id}-future`,
      revisionNumber: currentRev + 1,
      label: 'Target Future',
      stageKind: 'future',
      date: (project.updatedAt || new Date().toISOString()).slice(0, 10),
      metrics: futureMetrics,
    });
  }

  const baseline = points[0].metrics;
  const ltRedPct =
    baseline.leadTimeHours > 0
      ? Number(
          (((baseline.leadTimeHours - currentMetrics.leadTimeHours) / baseline.leadTimeHours) * 100).toFixed(1)
        )
      : 0;

  return {
    projectId: project.id,
    projectKind: 'service_ssm',
    trackingNumber: project.trackingNumber || 'SSM',
    title: project.title,
    facility: project.organization,
    revisionNumber: currentRev,
    points,
    baselineLeadTimeDays: baseline.leadTimeDays,
    currentLeadTimeDays: currentMetrics.leadTimeDays,
    futureLeadTimeDays: futureMetrics ? futureMetrics.leadTimeDays : null,
    leadTimeReductionPct: ltRedPct,
    baselinePcePct: baseline.pcePct,
    currentPcePct: currentMetrics.pcePct,
    futurePcePct: futureMetrics ? futureMetrics.pcePct : null,
    pceGainPts: Number((currentMetrics.pcePct - baseline.pcePct).toFixed(2)),
    reviewCyclesCompleted: history.length,
  };
}

export interface PortfolioKpiSummary {
  totalProjects: number;
  totalCompletedReviews: number;
  futureBuiltCount: number;
  avgLeadTimeReductionPct: number;
  avgCurrentPcePct: number;
  avgPceGainPts: number;
}

export function buildPortfolioKpiSummary(journeys: ProjectKpiJourney[]): PortfolioKpiSummary {
  if (journeys.length === 0) {
    return {
      totalProjects: 0,
      totalCompletedReviews: 0,
      futureBuiltCount: 0,
      avgLeadTimeReductionPct: 0,
      avgCurrentPcePct: 0,
      avgPceGainPts: 0,
    };
  }
  const totalCompletedReviews = journeys.reduce((sum, j) => sum + j.reviewCyclesCompleted, 0);
  const futureBuiltCount = journeys.filter((j) => j.futureLeadTimeDays !== null).length;
  const reviewedJourneys = journeys.filter((j) => j.reviewCyclesCompleted > 0);
  const avgLeadTimeReductionPct =
    reviewedJourneys.length > 0
      ? Number(
          (
            reviewedJourneys.reduce((s, j) => s + j.leadTimeReductionPct, 0) /
            reviewedJourneys.length
          ).toFixed(1)
        )
      : 0;
  const avgCurrentPcePct = Number(
    (journeys.reduce((s, j) => s + j.currentPcePct, 0) / journeys.length).toFixed(2)
  );
  const avgPceGainPts =
    reviewedJourneys.length > 0
      ? Number(
          (reviewedJourneys.reduce((s, j) => s + j.pceGainPts, 0) / reviewedJourneys.length).toFixed(2)
        )
      : 0;

  return {
    totalProjects: journeys.length,
    totalCompletedReviews,
    futureBuiltCount,
    avgLeadTimeReductionPct,
    avgCurrentPcePct,
    avgPceGainPts,
  };
}
