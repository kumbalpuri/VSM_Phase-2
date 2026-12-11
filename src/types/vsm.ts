/**
 * Value Stream Mapping (VSM) Core Type Definitions
 * Modern Interactive Lean Manufacturing & Value Stream Architecture
 */

export type WasteCategory =
  | 'Overproduction'
  | 'Waiting'
  | 'Transport'
  | 'Overprocessing'
  | 'Inventory'
  | 'Motion'
  | 'Defects';

export type FlowType = 'push' | 'pull_conwip' | 'pull_kanban' | 'fifo' | 'supermarket';

export interface ProcessStep {
  id: string;
  order: number;
  name: string;
  type: 'dedicated' | 'shared';
  cycleTimeSeconds: number;
  changeoverSeconds: number;
  uptimePercent: number;
  qualityPercent: number;
  operatorsCount: number;
  batchSize?: number;
  notes?: string;
  x?: number; // Custom draggable X offset on canvas
  y?: number; // Custom draggable Y offset on canvas
}

export interface InventoryBuffer {
  id: string;
  afterProcessId: string; // 'raw_materials' or process ID
  wipQuantity: number;
  calculatedDays: number;
  flowType: FlowType;
  kanbanCardsCount?: number;
  safetyStockDays?: number;
  x?: number; // Custom draggable X offset on canvas
  y?: number; // Custom draggable Y offset on canvas
}

export interface KaizenBurst {
  id: string;
  nodeId: string; // process ID, buffer ID, or info step
  nodeName: string;
  title: string;
  description: string;
  wasteCategory: WasteCategory;
  priority: 'high' | 'medium' | 'low';
  status: 'identified' | 'in-progress' | 'implemented';
  owner: string;
  targetDate: string;
  expectedGain: string;
  actionPlan?: string;
  presentationFileName?: string;
  presentationDataUrl?: string; // base64 data URL for uploaded presentation file (.pptx, .pdf, .docx, etc.)
  createdAt: string;
  x?: number; // Custom draggable X offset on canvas
  y?: number; // Custom draggable Y offset on canvas
}

export interface CustomCanvasNode {
  id: string;
  symbolType: 'cross_dock' | 'safety_stock' | 'heijunka_box' | 'go_see' | 'verbal_info' | 'kanban_post' | 'note_box';
  label: string;
  subLabel?: string;
  x: number;
  y: number;
}

export interface CustomerDemand {
  customerName: string;
  dailyDemandUnits: number;
  shiftsPerDay: number;
  hoursPerShift: number;
  breaksCount: number;
  breakMinutesEach: number;
  shippingFrequency: string;
  shippingHoldingDays: number;
  isCustomOrder: boolean;
  x?: number;
  y?: number;
  finishedWarehouseX?: number;
  finishedWarehouseY?: number;
}

export interface VendorItem {
  id: string;
  vendorName: string;
  materialSupplied?: string;
  procurementWaitingDays: number;
  deliveryLeadTimeDays: number;
  transportMode: 'truck' | 'train' | 'ship' | 'air';
}

export interface RawMaterialItem {
  id: string;
  materialName: string;
  vendorId?: string;
  vendorName?: string;
  stockUnits: number;
  unitOfMeasure?: string;
  bomQuantity?: number;
}

export interface SupplierInfo {
  supplierName: string;
  procurementWaitingDays: number;
  deliveryLeadTimeDays: number;
  transportMode: 'truck' | 'train' | 'ship' | 'air';
  rawMaterialStockUnits: number;
  vendors?: VendorItem[];
  rawMaterials?: RawMaterialItem[];
  x?: number;
  y?: number;
  rawWarehouseX?: number;
  rawWarehouseY?: number;
}

export interface InformationFlow {
  controlDepartment: string;
  orderReceptionChannel: 'Electronic EDI/Web' | 'Phone & Manual Memos' | 'Email & Spreadsheets';
  hasDatabaseStorage: boolean;
  createBuyingList: boolean;
  preliminaryScheduleDays: number;
  weeklySchedule: boolean;
  scheduleDistribution: 'Floor Supervisors' | 'Electronic Kanban' | 'Physical Kanban Post' | 'Heijunka Box';
  scheduleFrequency: 'Daily' | 'Weekly' | 'Bi-Weekly' | 'Heijunka Leveling';
  x?: number;
  y?: number;
}

export interface CftTeamMember {
  id: string;
  department: string;
  memberNames: string;
  role?: string;
  contact?: string;
}

export const TRACKER_CFT_DEPARTMENTS = [
  { key: 'Prod', label: 'Prod', aliases: ['prod', 'production', 'mfg'] },
  { key: 'IE', label: 'I.E', aliases: ['ie', 'i.e', 'industrial'] },
  { key: 'Maint', label: 'Maint', aliases: ['maint', 'maintenance'] },
  { key: 'QA', label: 'QA', aliases: ['qa', 'quality'] },
  { key: 'Logistics', label: 'Logistics', aliases: ['logistic', 'logistics', 'supply chain'] },
  { key: 'HR', label: 'HR', aliases: ['hr', 'human resource'] },
  { key: 'Purchase', label: 'Purchase', aliases: ['purchase', 'procurement', 'sqd', 'buying'] },
  { key: 'PM', label: 'PM', aliases: ['pm', 'project management', 'program'] },
  { key: 'FICO', label: 'FICO', aliases: ['fico', 'finance', 'controlling', 'cost'] },
  { key: 'IT', label: 'IT', aliases: ['it', 'erp', 'sap', 'digital'] },
  { key: 'EnggSim', label: 'Engg/ Simulation', aliases: ['engg', 'engineering', 'simulation', 'be', 'tooling'] },
  { key: 'Sales', label: 'Sales', aliases: ['sales', 'commercial', 'customer'] },
] as const;

export type VsmStageStatus = 'done' | 'in_progress' | 'pending';

export interface VsmGovernanceTracking {
  vsmType: string;
  department: string;
  projectLeader: string;
  champion: string;
  processOwnerEmail?: string;
  currentStage?: VsmStageStatus;
  futureStage?: VsmStageStatus;
  analysisStage?: VsmStageStatus;
  processChange: 'Yes' | 'No' | 'New';
  reviewDate: string; // YYYY-MM-DD
  nextReviewDate: string; // YYYY-MM-DD
  calculatedSavingsText?: string;
  savingsEuro: number;
  lessonsLearned: string;
  jiraTicket: string;
  comments: string;
  cftInvolvement: Record<string, boolean>;
}

export interface ProjectCharter {
  workshopTitle?: string;
  workshopDate?: string;
  projectDescription: string;
  problemStatement: string;
  processOwner: string;
  expectedBusinessResults: string;
  disclaimerOrg?: string;
  cftTeam: CftTeamMember[];
}

export type BottleneckSeverity = 'critical' | 'warning' | 'pacemaker' | 'optimal';

export interface ProcessBottleneckAnalysis {
  processId: string;
  processName: string;
  order: number;
  cycleTimeSeconds: number;
  effectiveCycleTimeSeconds: number;
  taktTimeSeconds: number;
  ctToTaktRatio: number;
  ctToTaktPercent: number;
  effectiveToTaktRatio: number;
  deltaFromTaktSeconds: number;
  rank: number;
  isPrimaryBottleneck: boolean;
  isOverTakt: boolean;
  isNearTakt: boolean;
  severity: BottleneckSeverity;
}

export interface CalculatedMetrics {
  effectiveWorkingSeconds: number;
  taktTimeSeconds: number;
  totalProcessTimeSeconds: number;
  cycleTimeSeconds: number;
  storageTimeDays: number;
  leadTimeDays: number;
  flowEfficiencyPercent: number;
  isDemandMet: boolean;
  bottleneckProcessId: string | null;
  bottleneckProcessName: string | null;
  maxCycleTimeSeconds: number;
  maxCtToTaktRatio: number;
  overTaktCount: number;
  nearTaktCount: number;
  bottleneckAnalysis: ProcessBottleneckAnalysis[];
  totalOperators: number;
  totalWipUnits: number;
}

export interface VsmRevisionMetrics {
  leadTimeDays: number;
  leadTimeHours: number;
  vaTimeSec: number;
  pcePct: number;
  taktTimeSec: number;
  dailyDemand: number;
  wipDays?: number;
  rolledCaPct?: number;
  slaStatus?: string;
  bottleneckName?: string | null;
  kaizenCount?: number;
}

export interface VsmRevisionSnapshot<TSnapshot = unknown> {
  id: string;
  revisionNumber: number;
  cycleLabel: string;
  reviewedAt: string; // ISO string
  reviewer: string;
  reviewNotes: string;
  metrics: VsmRevisionMetrics;
  snapshotData: TSnapshot;
}

export interface ValueStreamMap {
  id: string;
  /** Project type discriminator — defaults to 'product_vsm' for all manufacturing VSM records */
  projectType?: 'product_vsm';
  /** Random 3-character alphanumeric tracking code (Current State VSM projects only; never set on Future State) */
  trackingNumber?: string;
  /** Continuous improvement cycle / revision number (1 = initial Current State, increments on each Review promotion) */
  revisionNumber?: number;
  /** Immutable archive of all past Current State VSM snapshots created during Review cycles */
  reviewHistory?: VsmRevisionSnapshot<ValueStreamMap>[];
  title: string;
  organization: string;
  productFamily: string;
  author: string;
  version: number;
  stateType: 'current' | 'future';
  parentMapId?: string;
  createdAt: string;
  updatedAt: string;
  demand: CustomerDemand;
  supplier: SupplierInfo;
  informationFlow: InformationFlow;
  processes: ProcessStep[];
  buffers: InventoryBuffer[];
  kaizenBursts: KaizenBurst[];
  customNodes?: CustomCanvasNode[];
  projectCharter?: ProjectCharter;
  tracking?: VsmGovernanceTracking;
  notes?: string;
}

export interface StateComparisonMetrics {
  current: CalculatedMetrics;
  future: CalculatedMetrics;
  deltas: {
    leadTimeDaysReduction: number;
    leadTimeReductionPercent: number;
    storageTimeDaysReduction: number;
    processTimeSecondsReduction: number;
    cycleTimeSecondsReduction: number;
    flowEfficiencyGainPercent: number;
    wipUnitsReduction: number;
    wipReductionPercent: number;
    isDemandMetCurrent: boolean;
    isDemandMetFuture: boolean;
  };
}

export type QueueBuildupSeverity =
  | 'critical_buildup'
  | 'moderate_queue'
  | 'balanced_flow'
  | 'starved';

export interface StationWipTrackingItem {
  processId: string;
  processName: string;
  stepOrder: number;
  cycleTimeSeconds: number;
  effectiveCycleTimeSeconds: number;
  taktTimeSeconds: number;
  ctToTaktRatio: number;
  // Incoming (Upstream) WIP Buffer feeding this station
  incomingBufferId: string | null;
  incomingSourceLabel: string;
  incomingCanvasNodeType: 'supplier' | 'buffer' | 'process';
  incomingCanvasNodeId: string;
  incomingWipUnits: number;
  incomingWaitDays: number;
  incomingFlowType: FlowType;
  // Outgoing (Downstream) WIP Buffer after this station
  outgoingBufferId: string | null;
  outgoingTargetLabel: string;
  outgoingCanvasNodeType: 'customer' | 'buffer' | 'process';
  outgoingCanvasNodeId: string;
  outgoingWipUnits: number;
  outgoingWaitDays: number;
  outgoingFlowType: FlowType;
  // Combined station WIP metrics
  totalStationWipUnits: number;
  totalStationWaitDays: number;
  shareOfInterProcessWipPercent: number;
  // Inter-node throughput & queue accumulation dynamics
  upstreamFeederRatePerHour: number;
  stationOutputRatePerHour: number;
  netQueueAccumulationPerHour: number; // > 0 means incoming queue builds up
  netQueueAccumulationPerDay: number;
  queueClearanceHours: number;
  // Classification & Lean diagnostic
  queueSeverity: QueueBuildupSeverity;
  queueStatusLabel: string;
  queueRecommendation: string;
}

export interface StationWipTrackingSummary {
  stations: StationWipTrackingItem[];
  totalInterProcessWipUnits: number;
  totalInterProcessWaitDays: number;
  totalPlantWipUnits: number;
  avgWipPerStationUnits: number;
  criticalBuildupCount: number;
  moderateQueueCount: number;
  peakQueueStation: StationWipTrackingItem | null;
}

