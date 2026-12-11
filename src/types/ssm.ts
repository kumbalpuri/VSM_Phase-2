/**
 * Universal Service Stream Mapping (Service SSM) Core Type Definitions
 * Coexists alongside Product VSM (src/types/vsm.ts) via projectType discriminator.
 */

import { CftTeamMember, ProjectCharter, VsmGovernanceTracking, VsmRevisionSnapshot } from './vsm';

export type ProjectType = 'product_vsm' | 'service_ssm';

export type SsmCustomerType = 'internal' | 'external';
export type SsmDemandPeriod = 'day' | 'week' | 'month';
export type SsmStateType = 'current' | 'future';

export type SsmStepType =
  | 'task'
  | 'approval'
  | 'decision'
  | 'automated'
  | 'external_wait';

export type SsmValueClass = 'VA' | 'BNVA' | 'NVA';
export type SsmExecutionMode = 'manual' | 'semi_auto' | 'automated';

export type SsmFlowType = 'sequential' | 'parallel' | 'conditional' | 'rework';

export type SsmHandoffChannel =
  | 'ERP'
  | 'Email'
  | 'Ticket_System'
  | 'Spreadsheet'
  | 'Phone'
  | 'Paper'
  | 'API';

export type SsmIntegrationLevel =
  | 'standalone'
  | 'manual_copy_paste'
  | 'api_integrated';

export type SsmWasteCategory =
  | 'Waiting'
  | 'Defects_Rework'
  | 'Overprocessing'
  | 'Handoffs'
  | 'Backlog'
  | 'Motion_Clicks'
  | 'Overproduction'
  | 'Unused_Talent';

export type SsmActionType =
  | 'Eliminate'
  | 'Combine'
  | 'Automate'
  | 'Standardize'
  | 'Rebalance';

export type SsmKaizenStatus = 'open' | 'in_progress' | 'done';

export type SsmTimeUnit = 'sec' | 'min' | 'hrs' | 'days';

export type SsmPresetId =
  | 'procurement_p2p'
  | 'it_service_desk'
  | 'hr_onboarding'
  | 'finance_ap'
  | 'customer_support'
  | 'plant_maintenance';

export interface SsmServiceProfileDemand {
  ssmTitle: string;
  organization: string;
  serviceFamily: string;
  stateType: SsmStateType;
  customerType: SsmCustomerType;
  customerName: string;
  serviceTrigger: string;
  serviceEndEvent: string;
  workUnitName: string; // e.g., Tickets, Orders, Invoices, Cases
  demandVolume: number;
  demandPeriod: SsmDemandPeriod;
  workingDaysPerWeek: number;
  netOperatingHrsPerDay: number;
  targetSlaHrs: number;
}

export interface SsmRole {
  roleId: string; // R1, R2...
  roleName: string;
  department: string;
  totalHeadcountFte: number;
  pctTimeOnThisService: number; // 0-100
  hourlyCostRate?: number;
}

export interface SsmInformationSystem {
  systemId: string; // SYS1, SYS2...
  systemName: string;
  integrationLevel: SsmIntegrationLevel;
  systemUptimePct: number; // 0-100
}

export interface SsmStep {
  stepId: string; // S01, S02...
  stepOrder: number;
  stepName: string;
  roleId: string;
  stepType: SsmStepType;
  valueClass: SsmValueClass;
  processTimeMin: number;
  waitTimeMin: number;
  backlogQueueUnits: number;
  pctCompleteAccurate: number; // 0-100
  reworkEffortMin: number;
  batchSize: number;
  assignedFte: number;
  primarySystemId: string;
  executionMode: SsmExecutionMode;
  /** Optional UI display units (values always stored in minutes internally) */
  ptDisplayUnit?: SsmTimeUnit;
  wtDisplayUnit?: SsmTimeUnit;
  /** Future-state simulator flags */
  eliminated?: boolean;
}

export interface SsmHandoff {
  id: string;
  fromStepId: string;
  toStepId: string;
  flowType: SsmFlowType;
  trafficSplitPct: number; // 0-100
  handoffChannel: SsmHandoffChannel;
  transferDelayMin: number;
}

export interface SsmKaizenItem {
  kaizenId: string; // K1, K2...
  linkedStepId: string; // Step_ID or connector key
  wasteCategory: SsmWasteCategory;
  problemSummary: string;
  countermeasure: string;
  actionType: SsmActionType;
  owner: string;
  targetDate: string;
  status: SsmKaizenStatus;
  /** Optional simulator impact metadata */
  appliedInFuture?: boolean;
  simWaitReductionPct?: number;
  simPtReductionPct?: number;
  simTargetCaPct?: number;
  simEliminateStep?: boolean;
  simRemoveRework?: boolean;
  simRebalanceToRoleId?: string;
}

export interface SsmStateData {
  profile: SsmServiceProfileDemand;
  roles: SsmRole[];
  systems: SsmInformationSystem[];
  steps: SsmStep[];
  handoffs: SsmHandoff[];
  kaizenLog: SsmKaizenItem[];
}

export interface SsmProject {
  id: string;
  projectType: 'service_ssm';
  trackingNumber: string;
  revisionNumber?: number;
  title: string;
  organization: string;
  serviceFamily: string;
  presetId?: SsmPresetId | 'blank' | 'excel';
  createdAt: string;
  updatedAt: string;
  version: number;
  currentState: SsmStateData;
  futureState: SsmStateData | null;
  reviewHistory?: VsmRevisionSnapshot<SsmStateData>[];
  projectCharter: ProjectCharter;
  tracking: VsmGovernanceTracking;
}

// ============================================================================
// CALCULATED METRICS INTERFACES
// ============================================================================

export type SsmSlaStatus = 'On Track' | 'At Risk' | 'Breached';

export interface SsmStepMetrics {
  stepId: string;
  stepOrder: number;
  stepName: string;
  roleId: string;
  valueClass: SsmValueClass;
  pathWeight: number;
  effectiveVolumePerDay: number;
  defectRate: number;
  expectedReworkMin: number;
  weightedProcessMin: number;
  weightedWaitMin: number;
  weightedTransferDelayMin: number;
  totalStepLeadTimeMin: number;
  isEliminated: boolean;
}

export interface SsmRoleUtilization {
  roleId: string;
  roleName: string;
  department: string;
  totalHeadcountFte: number;
  pctTimeOnThisService: number;
  hourlyCostRate: number;
  roleWorkloadMinPerDay: number;
  roleAvailableMinPerDay: number;
  roleUtilizationPct: number;
  isBottleneck: boolean; // >= 85%
  isOverloaded: boolean; // > 100%
  stepCount: number;
}

export interface SsmAutoDetectedOpportunity {
  id: string;
  linkedStepId: string;
  stepName: string;
  wasteCategory: SsmWasteCategory;
  severity: 'high' | 'medium';
  problemSummary: string;
  suggestedCountermeasure: string;
  suggestedActionType: SsmActionType;
}

export interface SsmCalculatedMetrics {
  dailyDemand: number;
  netAvailableMinPerDay: number;
  taktTimeMin: number;

  vaMin: number;
  bnvaMin: number;
  nvaMin: number;
  totalTouchMin: number;

  totalWaitMin: number;
  totalTransferDelayMin: number;
  totalReworkMin: number;

  totalLeadTimeMin: number;
  totalLeadTimeHrs: number;
  worstCaseCriticalPathMin: number;
  worstCaseCriticalPathHrs: number;

  pcePct: number;
  rolledCaPct: number;

  totalHandoffs: number;
  systemSwitches: number;
  manualCopyPasteSwitches: number;
  totalBacklogUnits: number;
  reworkLoopCount: number;

  slaStatus: SsmSlaStatus;
  slaRatioPct: number;
  targetSlaHrs: number;

  totalAssignedFte: number;
  totalDailyWorkloadMin: number;
  monthlyLaborCost: number;
  hasCostData: boolean;

  bottleneckRole: SsmRoleUtilization | null;
  roleUtilizations: SsmRoleUtilization[];
  stepMetrics: SsmStepMetrics[];
  stepMetricsById: Record<string, SsmStepMetrics>;
}

export interface SsmComparisonMetrics {
  current: SsmCalculatedMetrics;
  future: SsmCalculatedMetrics;
  deltas: {
    leadTimeMinReduction: number;
    leadTimeReductionPct: number;
    touchTimeMinReduction: number;
    pceGainPts: number;
    rolledCaGainPts: number;
    handoffsEliminated: number;
    systemSwitchesEliminated: number;
    fteHoursFreedPerMonth: number;
    monthlyCostSavings: number;
    annualCostSavings: number;
    slaTransition: string;
  };
}

export interface SsmValidationIssue {
  severity: 'error' | 'warning';
  sheet?: string;
  row?: number;
  field?: string;
  message: string;
}

export interface SsmCftRow {
  department: string;
  memberNames: string;
  role?: string;
}

export type { CftTeamMember, ProjectCharter, VsmGovernanceTracking };
