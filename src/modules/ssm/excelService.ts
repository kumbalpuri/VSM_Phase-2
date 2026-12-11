/**
 * Universal Service SSM Excel Service
 * - Generates exact 8-sheet Universal_Service_SSM_Template.xlsx (with frozen header rows & column widths)
 * - Exports Current State / Future State SSM workbooks & Kaizen Action Plan (.xlsx / .csv)
 * - Inspects uploaded .xlsx workbooks to detect Product VSM vs Service SSM (cross-template mismatch guardrail)
 * - Parses and validates Service SSM workbooks with row-level foreign-key & numeric checks
 */

import * as XLSX from 'xlsx';
import {
  ProjectType,
  SsmActionType,
  SsmCustomerType,
  SsmDemandPeriod,
  SsmExecutionMode,
  SsmFlowType,
  SsmHandoff,
  SsmHandoffChannel,
  SsmInformationSystem,
  SsmIntegrationLevel,
  SsmKaizenItem,
  SsmKaizenStatus,
  SsmProject,
  SsmRole,
  SsmStateData,
  SsmStateType,
  SsmStep,
  SsmStepType,
  SsmValidationIssue,
  SsmValueClass,
  SsmWasteCategory,
} from '../../types/ssm';
import { createSsmProjectFromPreset } from './presets';
import { generateDefaultSequentialHandoffs, validateSsmState } from './calculations';
import { generateTrackingNumber } from '../../utils/vsmMath';

export const SSM_SHEET_NAMES = [
  'Service_Profile_Demand',
  'Roles_Swimlanes',
  'Service_Steps',
  'Handoffs_Routing',
  'Information_Systems',
  'Waste_Kaizen_Log',
  'Project_Charter',
  'CFT_Team',
] as const;

export const SSM_TEMPLATE_FILENAME = 'Universal_Service_SSM_Template.xlsx';

export interface WorkbookDetectionResult {
  detectedType: ProjectType | 'multiline_vsm' | 'unknown';
  sheetNames: string[];
}

/**
 * Automatically detects whether an Excel workbook belongs to Product VSM, Multi-Line VSM, or Service SSM.
 */
export function detectWorkbookTypeFromWorkbook(wb: XLSX.WorkBook): WorkbookDetectionResult {
  const sheetNames = wb.SheetNames || [];
  const lowerSet = new Set(sheetNames.map((n) => n.trim().toLowerCase()));

  const hasSsm =
    lowerSet.has('service_profile_demand') && lowerSet.has('service_steps');
  const hasMultiLine =
    lowerSet.has('lines') && lowerSet.has('line_connections') && lowerSet.has('station_inputs');
  const hasProductVsm =
    lowerSet.has('customer_demand') && lowerSet.has('process_steps');

  if (hasSsm) return { detectedType: 'service_ssm', sheetNames };
  if (hasMultiLine) return { detectedType: 'multiline_vsm', sheetNames };
  if (hasProductVsm) return { detectedType: 'product_vsm', sheetNames };
  return { detectedType: 'unknown', sheetNames };
}

export async function detectWorkbookTypeFromFile(file: File): Promise<WorkbookDetectionResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  return detectWorkbookTypeFromWorkbook(wb);
}

function buildWorksheetWithLayout(
  headers: string[],
  rows: Array<Array<string | number>>,
  colWidths: number[]
): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  // Freeze top header row (supported by Excel / SheetJS viewers)
  (ws as Record<string, unknown>)['!views'] = [{ state: 'frozen', ySplit: 1 }];
  return ws;
}

/**
 * Builds the exact 8-sheet Service SSM XLSX.WorkBook for any SsmProject + state ('current' | 'future').
 */
export function buildSsmWorkbook(
  project: SsmProject,
  whichState: SsmStateType = 'current'
): XLSX.WorkBook {
  const stateData: SsmStateData =
    whichState === 'future' && project.futureState
      ? project.futureState
      : project.currentState;
  const p = stateData.profile;
  const charter = project.projectCharter;
  const tr = project.tracking;

  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: `${p.ssmTitle} (${whichState === 'future' ? 'Future State' : 'Current State'})`,
    Subject: 'Universal Service Stream Mapping (Service SSM)',
    Author: charter.processOwner || 'VSM Studio',
    CreatedDate: new Date(),
  };

  // 1. Service_Profile_Demand
  const ws1 = buildWorksheetWithLayout(
    [
      'SSM_Title',
      'Organization',
      'Service_Family',
      'State_Type',
      'Customer_Type',
      'Customer_Name',
      'Service_Trigger',
      'Service_End_Event',
      'Work_Unit_Name',
      'Demand_Volume',
      'Demand_Period',
      'Working_Days_Per_Week',
      'Net_Operating_Hrs_Per_Day',
      'Target_SLA_Hrs',
    ],
    [
      [
        p.ssmTitle,
        p.organization,
        p.serviceFamily,
        whichState,
        p.customerType,
        p.customerName,
        p.serviceTrigger,
        p.serviceEndEvent,
        p.workUnitName,
        p.demandVolume,
        p.demandPeriod,
        p.workingDaysPerWeek,
        p.netOperatingHrsPerDay,
        p.targetSlaHrs,
      ],
    ],
    [32, 24, 20, 12, 14, 26, 28, 30, 18, 14, 14, 22, 24, 16]
  );
  XLSX.utils.book_append_sheet(wb, ws1, 'Service_Profile_Demand');

  // 2. Roles_Swimlanes
  const ws2 = buildWorksheetWithLayout(
    [
      'Role_ID',
      'Role_Name',
      'Department',
      'Total_Headcount_FTE',
      'Pct_Time_On_This_Service',
      'Hourly_Cost_Rate',
    ],
    stateData.roles.map((r) => [
      r.roleId,
      r.roleName,
      r.department,
      r.totalHeadcountFte,
      r.pctTimeOnThisService,
      r.hourlyCostRate ?? '',
    ]),
    [12, 26, 22, 20, 24, 18]
  );
  XLSX.utils.book_append_sheet(wb, ws2, 'Roles_Swimlanes');

  // 3. Service_Steps
  const ws3 = buildWorksheetWithLayout(
    [
      'Step_ID',
      'Step_Order',
      'Step_Name',
      'Role_ID',
      'Step_Type',
      'Value_Class',
      'Process_Time_Min',
      'Wait_Time_Min',
      'Backlog_Queue_Units',
      'Pct_Complete_Accurate',
      'Rework_Effort_Min',
      'Batch_Size',
      'Assigned_FTE',
      'Primary_System_ID',
      'Execution_Mode',
    ],
    stateData.steps
      .filter((s) => !s.eliminated)
      .sort((a, b) => a.stepOrder - b.stepOrder)
      .map((s) => [
        s.stepId,
        s.stepOrder,
        s.stepName,
        s.roleId,
        s.stepType,
        s.valueClass,
        s.processTimeMin,
        s.waitTimeMin,
        s.backlogQueueUnits,
        s.pctCompleteAccurate,
        s.reworkEffortMin,
        s.batchSize,
        s.assignedFte,
        s.primarySystemId,
        s.executionMode,
      ]),
    [10, 12, 30, 10, 14, 12, 16, 15, 20, 22, 18, 12, 14, 18, 15]
  );
  XLSX.utils.book_append_sheet(wb, ws3, 'Service_Steps');

  // 4. Handoffs_Routing
  const ws4 = buildWorksheetWithLayout(
    [
      'From_Step_ID',
      'To_Step_ID',
      'Flow_Type',
      'Traffic_Split_Pct',
      'Handoff_Channel',
      'Transfer_Delay_Min',
    ],
    stateData.handoffs.map((h) => [
      h.fromStepId,
      h.toStepId,
      h.flowType,
      h.trafficSplitPct,
      h.handoffChannel,
      h.transferDelayMin,
    ]),
    [15, 15, 14, 18, 18, 20]
  );
  XLSX.utils.book_append_sheet(wb, ws4, 'Handoffs_Routing');

  // 5. Information_Systems
  const ws5 = buildWorksheetWithLayout(
    ['System_ID', 'System_Name', 'Integration_Level', 'System_Uptime_Pct'],
    stateData.systems.map((sys) => [
      sys.systemId,
      sys.systemName,
      sys.integrationLevel,
      sys.systemUptimePct,
    ]),
    [14, 28, 22, 18]
  );
  XLSX.utils.book_append_sheet(wb, ws5, 'Information_Systems');

  // 6. Waste_Kaizen_Log
  const ws6 = buildWorksheetWithLayout(
    [
      'Kaizen_ID',
      'Linked_Step_ID',
      'Waste_Category',
      'Problem_Summary',
      'Countermeasure',
      'Action_Type',
      'Owner',
      'Target_Date',
      'Status',
    ],
    stateData.kaizenLog.map((k) => [
      k.kaizenId,
      k.linkedStepId,
      k.wasteCategory,
      k.problemSummary,
      k.countermeasure,
      k.actionType,
      k.owner,
      k.targetDate,
      k.status,
    ]),
    [12, 16, 18, 36, 36, 14, 20, 14, 14]
  );
  XLSX.utils.book_append_sheet(wb, ws6, 'Waste_Kaizen_Log');

  // 7. Project_Charter (Exact 22-column Product VSM Governance Schema, VSM Type = 'Service SSM')
  const stageStr = (v?: string) =>
    v === 'done' ? 'Done' : v === 'in_progress' ? 'In Progress' : 'Pending';
  const ws7 = buildWorksheetWithLayout(
    [
      'Workshop Title',
      'Process Owner',
      'Organization / Legal Entity',
      'Project Description',
      'Problem Statement',
      'Expected Business Results',
      'VSM Type',
      'Department',
      'Project Leader',
      'Champion',
      'Process Owner Email',
      'Current Stage (C)',
      'Future Stage (F)',
      'Analysis Stage (A)',
      'Process Change',
      'Creation / Review Date',
      'Next Review Date',
      'Calculated Savings (if Appl.)',
      'Savings in Euro',
      'Lessons Learned or Best Practice',
      'Jira',
      'Comments',
    ],
    [
      [
        charter.workshopTitle || `Service SSM Workshop: ${p.ssmTitle}`,
        charter.processOwner || '',
        charter.disclaimerOrg || p.organization,
        charter.projectDescription || '',
        charter.problemStatement || '',
        charter.expectedBusinessResults || '',
        'Service SSM',
        tr.department || '',
        tr.projectLeader || charter.processOwner || '',
        tr.champion || '',
        tr.processOwnerEmail || '',
        stageStr(tr.currentStage),
        stageStr(tr.futureStage),
        stageStr(tr.analysisStage),
        tr.processChange || 'New',
        tr.reviewDate || '',
        tr.nextReviewDate || '',
        tr.calculatedSavingsText || '',
        tr.savingsEuro || 0,
        tr.lessonsLearned || '',
        tr.jiraTicket || '',
        tr.comments || '',
      ],
    ],
    [
      30, 20, 26, 36, 36, 36, 16, 18, 20, 20, 24, 18, 18, 18, 16, 20, 18, 26, 16, 32, 16, 28,
    ]
  );
  XLSX.utils.book_append_sheet(wb, ws7, 'Project_Charter');

  // 8. CFT_Team (Exact 3-column Product VSM schema)
  const ws8 = buildWorksheetWithLayout(
    ['Department', 'Member Name(s)', 'Role'],
    (charter.cftTeam || []).map((m) => [m.department, m.memberNames, m.role || 'Core Member']),
    [22, 28, 22]
  );
  XLSX.utils.book_append_sheet(wb, ws8, 'CFT_Team');

  return wb;
}

function triggerWorkbookDownload(wb: XLSX.WorkBook, filename: string): void {
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Downloads the Universal Service SSM 8-Sheet Excel Template (pre-filled with realistic sample scenario or blank).
 */
export function downloadSsmExcelTemplate(mode: 'sample' | 'blank' = 'sample'): void {
  const templateProject = createSsmProjectFromPreset(
    mode === 'blank' ? 'blank' : 'procurement_p2p',
    []
  );
  const wb = buildSsmWorkbook(templateProject, 'current');
  triggerWorkbookDownload(wb, SSM_TEMPLATE_FILENAME);
}

export function downloadSsmProjectExcel(
  project: SsmProject,
  whichState: SsmStateType = 'current'
): void {
  const wb = buildSsmWorkbook(project, whichState);
  const safeName = (project.title || 'Service_SSM')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 48);
  const suffix = whichState === 'future' ? 'Future_State' : 'Current_State';
  triggerWorkbookDownload(wb, `${safeName}_${suffix}_SSM.xlsx`);
}

export function downloadSsmKaizenPlan(
  project: SsmProject,
  format: 'xlsx' | 'csv' = 'xlsx'
): void {
  const log = project.futureState?.kaizenLog || project.currentState.kaizenLog;
  const headers = [
    'Kaizen_ID',
    'Linked_Step_ID',
    'Waste_Category',
    'Problem_Summary',
    'Countermeasure',
    'Action_Type',
    'Owner',
    'Target_Date',
    'Status',
  ];
  const rows = log.map((k) => [
    k.kaizenId,
    k.linkedStepId,
    k.wasteCategory,
    k.problemSummary,
    k.countermeasure,
    k.actionType,
    k.owner,
    k.targetDate,
    k.status,
  ]);
  const safeName = (project.title || 'Service_SSM')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40);

  if (format === 'csv') {
    const csvLines = [headers, ...rows].map((row) =>
      row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}_Kaizen_Action_Plan.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const wb = XLSX.utils.book_new();
  const ws = buildWorksheetWithLayout(headers, rows, [12, 16, 18, 38, 38, 14, 20, 14, 14]);
  XLSX.utils.book_append_sheet(wb, ws, 'Kaizen_Action_Plan');
  triggerWorkbookDownload(wb, `${safeName}_Kaizen_Action_Plan.xlsx`);
}

// ============================================================================
// PARSER & VALIDATOR
// ============================================================================

function findSheetCaseInsensitive(wb: XLSX.WorkBook, expected: string): XLSX.WorkSheet | null {
  const found = wb.SheetNames.find(
    (name) => name.trim().toLowerCase() === expected.trim().toLowerCase()
  );
  return found ? wb.Sheets[found] : null;
}

function getRowField(row: Record<string, unknown>, ...keys: string[]): unknown {
  const entries = Object.entries(row);
  for (const key of keys) {
    const target = key.trim().toLowerCase();
    const match = entries.find(([k]) => k.trim().toLowerCase() === target);
    if (match && match[1] !== undefined && match[1] !== null && String(match[1]).trim() !== '') {
      return match[1];
    }
  }
  return undefined;
}

function numField(
  row: Record<string, unknown>,
  fallback: number,
  issues: SsmValidationIssue[],
  sheet: string,
  rowIdx: number,
  field: string,
  required = false
): number {
  const raw = getRowField(row, field);
  if (raw === undefined) {
    if (required) {
      issues.push({
        severity: 'warning',
        sheet,
        row: rowIdx,
        field,
        message: `${sheet} row ${rowIdx}: missing "${field}", defaulted to ${fallback}.`,
      });
    }
    return fallback;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    issues.push({
      severity: 'warning',
      sheet,
      row: rowIdx,
      field,
      message: `${sheet} row ${rowIdx}: non-numeric "${field}" ("${String(raw)}"), defaulted to ${fallback}.`,
    });
    return fallback;
  }
  return n;
}

function parseStageStatus(raw?: unknown): 'done' | 'in_progress' | 'pending' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'done' || s === 'completed' || s === 'complete') return 'done';
  if (s === 'in progress' || s === 'in_progress' || s === 'active') return 'in_progress';
  return 'pending';
}

export interface SsmParseResult {
  success: boolean;
  project?: SsmProject;
  detectedType: ProjectType | 'multiline_vsm' | 'unknown';
  issues: SsmValidationIssue[];
  error?: string;
}

export function parseSsmWorkbook(
  wb: XLSX.WorkBook,
  existingTrackingNumbers: string[] = []
): SsmParseResult {
  const detection = detectWorkbookTypeFromWorkbook(wb);
  if (detection.detectedType !== 'service_ssm') {
    return {
      success: false,
      detectedType: detection.detectedType,
      issues: [],
      error:
        detection.detectedType === 'product_vsm'
          ? 'This file uses the Product VSM template, not the Service SSM template.'
          : 'Unrecognized Excel workbook. Expected Service_Profile_Demand and Service_Steps sheets.',
    };
  }

  const issues: SsmValidationIssue[] = [];
  const wsProfile = findSheetCaseInsensitive(wb, 'Service_Profile_Demand');
  const wsRoles = findSheetCaseInsensitive(wb, 'Roles_Swimlanes');
  const wsSteps = findSheetCaseInsensitive(wb, 'Service_Steps');
  const wsHandoffs = findSheetCaseInsensitive(wb, 'Handoffs_Routing');
  const wsSystems = findSheetCaseInsensitive(wb, 'Information_Systems');
  const wsKaizen = findSheetCaseInsensitive(wb, 'Waste_Kaizen_Log');
  const wsCharter = findSheetCaseInsensitive(wb, 'Project_Charter');
  const wsCft = findSheetCaseInsensitive(wb, 'CFT_Team');

  // 1. Profile
  const profileRows = wsProfile ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsProfile) : [];
  const pr = profileRows[0] || {};
  const rawPeriod = String(getRowField(pr, 'Demand_Period') || 'day').toLowerCase();
  const demandPeriod: SsmDemandPeriod =
    rawPeriod === 'week' || rawPeriod === 'month' ? rawPeriod : 'day';
  const rawCustomerType = String(getRowField(pr, 'Customer_Type') || 'internal').toLowerCase();
  const customerType: SsmCustomerType = rawCustomerType === 'external' ? 'external' : 'internal';
  const rawStateType = String(getRowField(pr, 'State_Type') || 'current').toLowerCase();
  const stateType: SsmStateType = rawStateType === 'future' ? 'future' : 'current';

  const profile = {
    ssmTitle: String(getRowField(pr, 'SSM_Title') || 'Imported Service Stream'),
    organization: String(getRowField(pr, 'Organization') || 'Enterprise Operations'),
    serviceFamily: String(getRowField(pr, 'Service_Family') || 'Service Operations'),
    stateType,
    customerType,
    customerName: String(getRowField(pr, 'Customer_Name') || 'Service Customers'),
    serviceTrigger: String(getRowField(pr, 'Service_Trigger') || 'Request Submitted'),
    serviceEndEvent: String(getRowField(pr, 'Service_End_Event') || 'Request Fulfilled'),
    workUnitName: String(getRowField(pr, 'Work_Unit_Name') || 'Cases'),
    demandVolume: numField(pr, 50, issues, 'Service_Profile_Demand', 2, 'Demand_Volume', true),
    demandPeriod,
    workingDaysPerWeek: numField(pr, 5, issues, 'Service_Profile_Demand', 2, 'Working_Days_Per_Week'),
    netOperatingHrsPerDay: numField(pr, 8, issues, 'Service_Profile_Demand', 2, 'Net_Operating_Hrs_Per_Day'),
    targetSlaHrs: numField(pr, 24, issues, 'Service_Profile_Demand', 2, 'Target_SLA_Hrs'),
  };

  // 2. Roles
  const roleRows = wsRoles ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsRoles) : [];
  const roles: SsmRole[] = roleRows.map((row, i) => {
    const rNum = i + 2;
    const rawCost = getRowField(row, 'Hourly_Cost_Rate');
    return {
      roleId: String(getRowField(row, 'Role_ID') || `R${i + 1}`).trim(),
      roleName: String(getRowField(row, 'Role_Name') || `Role ${i + 1}`).trim(),
      department: String(getRowField(row, 'Department') || 'Operations').trim(),
      totalHeadcountFte: numField(row, 1, issues, 'Roles_Swimlanes', rNum, 'Total_Headcount_FTE', true),
      pctTimeOnThisService: numField(row, 100, issues, 'Roles_Swimlanes', rNum, 'Pct_Time_On_This_Service'),
      hourlyCostRate: rawCost !== undefined && Number.isFinite(Number(rawCost)) ? Number(rawCost) : undefined,
    };
  });

  if (roles.length === 0) {
    issues.push({
      severity: 'warning',
      sheet: 'Roles_Swimlanes',
      message: 'No roles found in Roles_Swimlanes; added default Role R1.',
    });
    roles.push({
      roleId: 'R1',
      roleName: 'Service Team',
      department: 'Operations',
      totalHeadcountFte: 2,
      pctTimeOnThisService: 100,
    });
  }

  // 3. Information Systems
  const sysRows = wsSystems ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsSystems) : [];
  const systems: SsmInformationSystem[] = sysRows.map((row, i) => {
    const lvlRaw = String(getRowField(row, 'Integration_Level') || 'manual_copy_paste').toLowerCase();
    const integrationLevel: SsmIntegrationLevel =
      lvlRaw === 'api_integrated' || lvlRaw === 'standalone' ? lvlRaw : 'manual_copy_paste';
    return {
      systemId: String(getRowField(row, 'System_ID') || `SYS${i + 1}`).trim(),
      systemName: String(getRowField(row, 'System_Name') || `System ${i + 1}`).trim(),
      integrationLevel,
      systemUptimePct: numField(row, 99, issues, 'Information_Systems', i + 2, 'System_Uptime_Pct'),
    };
  });

  // 4. Service Steps
  const stepRows = wsSteps ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsSteps) : [];
  const validTypes = new Set<SsmStepType>(['task', 'approval', 'decision', 'automated', 'external_wait']);
  const validClasses = new Set<SsmValueClass>(['VA', 'BNVA', 'NVA']);
  const validModes = new Set<SsmExecutionMode>(['manual', 'semi_auto', 'automated']);

  const steps: SsmStep[] = stepRows.map((row, i) => {
    const rNum = i + 2;
    const rawType = String(getRowField(row, 'Step_Type') || 'task').toLowerCase() as SsmStepType;
    const rawClass = String(getRowField(row, 'Value_Class') || 'VA').toUpperCase() as SsmValueClass;
    const rawMode = String(getRowField(row, 'Execution_Mode') || 'manual').toLowerCase() as SsmExecutionMode;

    return {
      stepId: String(getRowField(row, 'Step_ID') || `S${String(i + 1).padStart(2, '0')}`).trim(),
      stepOrder: numField(row, i + 1, issues, 'Service_Steps', rNum, 'Step_Order'),
      stepName: String(getRowField(row, 'Step_Name') || `Step ${i + 1}`).trim(),
      roleId: String(getRowField(row, 'Role_ID') || roles[0].roleId).trim(),
      stepType: validTypes.has(rawType) ? rawType : 'task',
      valueClass: validClasses.has(rawClass) ? rawClass : 'VA',
      processTimeMin: numField(row, 10, issues, 'Service_Steps', rNum, 'Process_Time_Min', true),
      waitTimeMin: numField(row, 0, issues, 'Service_Steps', rNum, 'Wait_Time_Min'),
      backlogQueueUnits: numField(row, 0, issues, 'Service_Steps', rNum, 'Backlog_Queue_Units'),
      pctCompleteAccurate: numField(row, 100, issues, 'Service_Steps', rNum, 'Pct_Complete_Accurate'),
      reworkEffortMin: numField(row, 0, issues, 'Service_Steps', rNum, 'Rework_Effort_Min'),
      batchSize: numField(row, 1, issues, 'Service_Steps', rNum, 'Batch_Size'),
      assignedFte: numField(row, 1, issues, 'Service_Steps', rNum, 'Assigned_FTE'),
      primarySystemId: String(getRowField(row, 'Primary_System_ID') || systems[0]?.systemId || '').trim(),
      executionMode: validModes.has(rawMode) ? rawMode : 'manual',
    };
  });

  if (steps.length === 0) {
    return {
      success: false,
      detectedType: 'service_ssm',
      issues,
      error: 'Service_Steps sheet has no rows. Add at least one service step and retry.',
    };
  }

  // 5. Handoffs_Routing
  const hfRows = wsHandoffs ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsHandoffs) : [];
  const validFlows = new Set<SsmFlowType>(['sequential', 'parallel', 'conditional', 'rework']);
  const validChannels = new Set<SsmHandoffChannel>([
    'ERP',
    'Email',
    'Ticket_System',
    'Spreadsheet',
    'Phone',
    'Paper',
    'API',
  ]);

  let handoffs: SsmHandoff[] = hfRows.map((row, i) => {
    const rNum = i + 2;
    const rawFlow = String(getRowField(row, 'Flow_Type') || 'sequential').toLowerCase() as SsmFlowType;
    const rawChan = String(getRowField(row, 'Handoff_Channel') || 'Email').trim() as SsmHandoffChannel;
    return {
      id: `hf-imp-${i + 1}`,
      fromStepId: String(getRowField(row, 'From_Step_ID') || '').trim(),
      toStepId: String(getRowField(row, 'To_Step_ID') || '').trim(),
      flowType: validFlows.has(rawFlow) ? rawFlow : 'sequential',
      trafficSplitPct: numField(row, 100, issues, 'Handoffs_Routing', rNum, 'Traffic_Split_Pct'),
      handoffChannel: validChannels.has(rawChan) ? rawChan : 'Email',
      transferDelayMin: numField(row, 0, issues, 'Handoffs_Routing', rNum, 'Transfer_Delay_Min'),
    };
  });

  if (handoffs.length === 0) {
    handoffs = generateDefaultSequentialHandoffs(steps);
  }

  // 6. Waste_Kaizen_Log
  const kzRows = wsKaizen ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsKaizen) : [];
  const kaizenLog: SsmKaizenItem[] = kzRows.map((row, i) => ({
    kaizenId: String(getRowField(row, 'Kaizen_ID') || `K${i + 1}`).trim(),
    linkedStepId: String(getRowField(row, 'Linked_Step_ID') || steps[0].stepId).trim(),
    wasteCategory: (String(getRowField(row, 'Waste_Category') || 'Waiting').trim() as SsmWasteCategory),
    problemSummary: String(getRowField(row, 'Problem_Summary') || '').trim(),
    countermeasure: String(getRowField(row, 'Countermeasure') || '').trim(),
    actionType: (String(getRowField(row, 'Action_Type') || 'Standardize').trim() as SsmActionType),
    owner: String(getRowField(row, 'Owner') || '').trim(),
    targetDate: String(getRowField(row, 'Target_Date') || '').trim(),
    status: (String(getRowField(row, 'Status') || 'open').toLowerCase() as SsmKaizenStatus),
  }));

  // 7. Project_Charter + Governance Tracking
  const chRows = wsCharter ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsCharter) : [];
  const ch = chRows[0] || {};
  const cftRows = wsCft ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsCft) : [];
  const cftTeam = cftRows.map((r, i) => ({
    id: `cft-imp-${i + 1}`,
    department: String(getRowField(r, 'Department') || 'Operations').trim(),
    memberNames: String(getRowField(r, 'Member Name(s)', 'Member Names') || '').trim(),
    role: String(getRowField(r, 'Role') || 'Core Member').trim(),
  }));

  const stateData: SsmStateData = {
    profile,
    roles,
    systems,
    steps,
    handoffs,
    kaizenLog,
  };

  // Run FK & routing validator
  const stateIssues = validateSsmState(stateData);
  issues.push(...stateIssues);

  const now = new Date().toISOString();
  const project: SsmProject = {
    id: `ssm-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectType: 'service_ssm',
    trackingNumber: generateTrackingNumber(existingTrackingNumbers),
    title: profile.ssmTitle,
    organization: profile.organization,
    serviceFamily: profile.serviceFamily,
    presetId: 'excel',
    createdAt: now,
    updatedAt: now,
    version: 1,
    currentState: { ...stateData, profile: { ...profile, stateType: 'current' } },
    futureState: stateType === 'future' ? stateData : null,
    projectCharter: {
      workshopTitle: String(getRowField(ch, 'Workshop Title') || `Service SSM Workshop: ${profile.ssmTitle}`),
      projectDescription: String(getRowField(ch, 'Project Description') || ''),
      problemStatement: String(getRowField(ch, 'Problem Statement') || ''),
      processOwner: String(getRowField(ch, 'Process Owner') || 'Process Owner'),
      expectedBusinessResults: String(getRowField(ch, 'Expected Business Results') || ''),
      disclaimerOrg: String(getRowField(ch, 'Organization / Legal Entity') || profile.organization),
      cftTeam,
    },
    tracking: {
      vsmType: 'Service SSM',
      department: String(getRowField(ch, 'Department') || roles[0].department),
      projectLeader: String(getRowField(ch, 'Project Leader') || getRowField(ch, 'Process Owner') || ''),
      champion: String(getRowField(ch, 'Champion') || ''),
      processOwnerEmail: String(getRowField(ch, 'Process Owner Email') || ''),
      currentStage: parseStageStatus(getRowField(ch, 'Current Stage (C)')),
      futureStage: parseStageStatus(getRowField(ch, 'Future Stage (F)')),
      analysisStage: parseStageStatus(getRowField(ch, 'Analysis Stage (A)')),
      processChange: (String(getRowField(ch, 'Process Change') || 'New') as 'Yes' | 'No' | 'New'),
      reviewDate: String(getRowField(ch, 'Creation / Review Date') || now.slice(0, 10)),
      nextReviewDate: String(getRowField(ch, 'Next Review Date') || ''),
      calculatedSavingsText: String(getRowField(ch, 'Calculated Savings (if Appl.)') || ''),
      savingsEuro: Number(getRowField(ch, 'Savings in Euro') || 0) || 0,
      lessonsLearned: String(getRowField(ch, 'Lessons Learned or Best Practice') || ''),
      jiraTicket: String(getRowField(ch, 'Jira') || ''),
      comments: String(getRowField(ch, 'Comments') || ''),
      cftInvolvement: {},
    },
  };

  return {
    success: true,
    project,
    detectedType: 'service_ssm',
    issues,
  };
}

export async function parseSsmExcelFile(
  file: File,
  existingTrackingNumbers: string[] = []
): Promise<SsmParseResult> {
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    return parseSsmWorkbook(wb, existingTrackingNumbers);
  } catch (err: unknown) {
    return {
      success: false,
      detectedType: 'unknown',
      issues: [],
      error: `Failed to read Excel file: ${(err as Error).message}`,
    };
  }
}
