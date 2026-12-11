import type { VsmRevisionSnapshot } from './vsm';

export type LineType = 'feeder_subassembly' | 'parallel_sister' | 'main_assembly';

export type ConnectionType = 'sequential' | 'parallel_split' | 'converging_merge';

export type InterLineFlowMode = 'push' | 'pull_supermarket' | 'fifo';

export type StationFlowMode = 'push' | 'pull' | 'fifo';

export type VaRollUpMode = 'sum_all' | 'critical_path';

export type ParallelLeadTimeMode = 'critical_path' | 'demand_weighted';

export interface ProductionLine {
  lineId: string;
  lineName: string;
  lineType: LineType;
  shiftsPerDay: number;
  netAvailableSecPerDay: number;
}

export interface LineConnection {
  id: string;
  fromLineId: string; // 'SUPPLIER' | 'RAW_MATERIAL' | lineId
  toLineId: string; // 'CUSTOMER' | 'FINISHED_GOODS' | lineId
  connectionType: ConnectionType;
  splitRatioOrBomQty: number; // 0..1 share for parallel_split, or BOM qty per parent for converging_merge, 1 for sequential
  interLineWipUnits: number;
  interLineFlowMode: InterLineFlowMode;
  transferLeadTimeSec: number;
}

export interface ProductMixItem {
  lineId: string;
  productId: string; // P1, P2, ...
  productName: string;
  dailyDemandUnits: number;
}

export interface StationProductMetrics {
  cycleTimeSec: number; // 0 or blank if skipped
  changeoverSec: number;
  uptimePct: number;
  qualityPct: number;
  operators: number; // 1.0 dedicated, 0.5 shared, 0 if skipped
  wipAfterStepUnits: number;
}

export interface StationInputRow {
  id: string;
  lineId: string;
  stepOrder: number;
  processName: string;
  flowMode: StationFlowMode;
  productMetrics: Record<string, StationProductMetrics>; // keyed by productId
}

export interface MultiLineRollUpOptions {
  vaRollUpMode: VaRollUpMode;
  parallelLeadTimeMode: ParallelLeadTimeMode;
  yieldAdjustedDemand: boolean;
}

export interface MultiLineNetwork {
  id: string;
  trackingNumber?: string;
  revisionNumber?: number;
  name: string;
  description: string;
  facility?: string;
  updatedAt: string;
  lines: ProductionLine[];
  connections: LineConnection[];
  productMix: ProductMixItem[];
  stationInputs: StationInputRow[];
  options: MultiLineRollUpOptions;
  /** Optional Future State Multi-Line VSM linked to this Current State network */
  futureNetwork?: MultiLineNetwork | null;
  /** Immutable archive of all past Current State Multi-Line VSM snapshots */
  reviewHistory?: VsmRevisionSnapshot<MultiLineNetwork>[];
}

export interface ComputedProductMixItem extends ProductMixItem {
  mixShare: number; // 0..1
  effectiveDailyDemandUnits: number; // scaled by propagated line demand
}

export interface ComputedStationMetrics {
  id: string;
  lineId: string;
  stepOrder: number;
  processName: string;
  flowMode: StationFlowMode;
  activeProductIds: string[];
  skippedProductIds: string[];
  activeWeightSum: number; // sum of w_{L,i} for active products
  cycleTimeSec: number; // active-only weighted average
  changeoverSec: number; // active-only weighted average
  uptimePct: number; // active-only weighted average
  qualityPct: number; // active-only weighted average
  operators: number; // full-plan weighted average
  wipAfterStepUnits: number; // full-plan weighted average
  effectiveCycleTimeSec: number; // CT / ((Uptime/100) * (Quality/100))
  wipWaitSec: number;
  wipWaitDays: number;
  isBottleneckNominal: boolean;
  isBottleneckEffective: boolean;
  taktUtilizationPct: number;
  effectiveTaktUtilizationPct: number;
  productMetrics: Record<string, StationProductMetrics>;
}

export interface ComputedLineMetrics {
  line: ProductionLine;
  products: ComputedProductMixItem[];
  stations: ComputedStationMetrics[];
  baseDailyDemand: number;
  propagatedDailyDemand: number;
  effectiveDailyDemand: number;
  taktTimeSec: number;
  bottleneckCtSec: number;
  bottleneckEffectiveCtSec: number;
  bottleneckStationName: string;
  bottleneckEffectiveStationName: string;
  totalVaSec: number;
  totalWipUnits: number;
  totalWipWaitSec: number;
  totalWipWaitDays: number;
  totalLeadTimeSec: number;
  totalLeadTimeDays: number;
  valueAddedRatioPct: number;
  totalWeightedFte: number;
  peakShiftHeadcount: number;
  peakShiftProductId: string | null;
  firstPassYieldPct: number;
  taktUtilizationPct: number;
  effectiveTaktUtilizationPct: number;
  status: 'optimal' | 'near_takt' | 'over_takt';
  isOnCriticalPath: boolean;
  cumulativeLeadTimeSec: number;
  cumulativeLeadTimeDays: number;
  topologicalColumn: number;
  bomMultiplierToCustomer: number;
}

export interface ComputedConnectionMetrics {
  connection: LineConnection;
  flowDemandPerDay: number;
  bufferWaitSec: number;
  bufferWaitDays: number;
  totalEdgeLeadTimeSec: number;
  totalEdgeLeadTimeDays: number;
  isOnCriticalPath: boolean;
  isStarvationRisk: boolean;
  bufferRunwayHours: number | null;
}

export interface ParallelGroupSummary {
  groupId: string;
  downstreamLineId: string;
  memberLineIds: string[];
  splitRatios: Record<string, number>;
  combinedParallelCtSec: number;
  combinedParallelEffectiveCtSec: number;
  groupLeadTimeSec: number;
  groupLeadTimeDays: number;
  groupVaSec: number;
  groupWeightedFte: number;
  groupPeakHeadcount: number;
}

export interface SynchronizationAlert {
  id: string;
  severity: 'critical' | 'warning';
  lineId: string;
  lineName: string;
  downstreamLineIds: string[];
  downstreamLineNames: string[];
  reason: 'nominal_over_takt' | 'effective_over_takt' | 'near_takt';
  bottleneckCtSec: number;
  effectiveBottleneckCtSec: number;
  lineTaktSec: number;
  utilizationPct: number;
  dailyCapacityShortfallUnits: number;
  bufferRunwayHours: number | null;
  message: string;
}

export interface CombinedMultiLineSummary {
  customerDailyDemand: number;
  customerNetAvailableSecPerDay: number;
  customerTaktSec: number;
  combinedLeadTimeSec: number;
  combinedLeadTimeDays: number;
  combinedVaSec: number;
  valueAddedRatioPct: number;
  combinedBottleneckCtSec: number;
  combinedBottleneckEffectiveCtSec: number;
  systemBottleneckLabel: string;
  systemBottleneckLineId: string | null;
  totalWeightedFte: number;
  totalPeakShiftHeadcount: number;
  totalInterLineWipUnits: number;
  totalInLineWipUnits: number;
  criticalPathLineIds: string[];
  criticalPathConnectionIds: string[];
  parallelGroups: ParallelGroupSummary[];
  synchronizationAlerts: SynchronizationAlert[];
  hasStarvationRisk: boolean;
}

export interface MultiLineEvaluationResult {
  networkId: string;
  linesById: Record<string, ComputedLineMetrics>;
  orderedLines: ComputedLineMetrics[];
  connections: ComputedConnectionMetrics[];
  summary: CombinedMultiLineSummary;
}
