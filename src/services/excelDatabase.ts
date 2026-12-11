import * as XLSX from 'xlsx';
import type {
  CftTeamMember,
  CustomCanvasNode,
  FlowType,
  InventoryBuffer,
  KaizenBurst,
  ProcessStep,
  RawMaterialItem,
  ValueStreamMap,
  VendorItem,
  VsmGovernanceTracking,
  VsmStageStatus,
  WasteCategory,
} from '../types/vsm.ts';
import { TRACKER_CFT_DEPARTMENTS } from '../types/vsm.ts';
import {
  calculateVsmMetrics,
  getNormalizedProjectCharter,
  getNormalizedSupplyChain,
  getNormalizedTracking,
  syncSupplierSummary,
} from '../utils/vsmMath.ts';

// ============================================================================
// Types & Constants
// ============================================================================

export const EXCEL_SHEETS = {
  DASHBOARD: 'Dashboard_Summary',
  MAPS: 'VSM_Maps',
  PROCESSES: 'Process_Steps',
  BUFFERS: 'Inventory_Buffers',
  VENDORS: 'Suppliers_Vendors',
  RAW_MATERIALS: 'Raw_Materials',
  KAIZEN: 'Kaizen_Bursts',
  CFT_TEAM: 'CFT_Team',
  CUSTOM_NODES: 'Custom_Nodes',
  README: 'README_Schema',
} as const;

export const SIMPLE_TEMPLATE_SHEETS = {
  CHARTER: 'Project_Charter',
  CFT_TEAM: 'CFT_Team',
  DEMAND: 'Customer_Demand',
  PROCESSES: 'Process_Steps',
  VENDORS: 'Vendors',
  RAW_MATERIALS: 'Raw_Materials',
  OUTBOUND: 'Outbound_Shipping',
  WIP_BUFFERS: 'WIP_Between_Steps',
  INFO_FLOW: 'Information_Flow',
} as const;

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5;

export interface ExcelImportResult {
  success: boolean;
  maps: ValueStreamMap[];
  warnings: string[];
  error?: string;
}

export interface StepExcelImportResult {
  success: boolean;
  updatedMap?: ValueStreamMap;
  summary?: string;
  warnings: string[];
  error?: string;
}

export interface FileSystemFileHandleLike {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: Blob | Uint8Array | ArrayBuffer) => Promise<void>;
    close: () => Promise<void>;
  }>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

declare global {
  interface Window {
    showOpenFilePicker?: (options?: {
      multiple?: boolean;
      types?: Array<{
        description?: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<FileSystemFileHandleLike[]>;
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{
        description?: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<FileSystemFileHandleLike>;
  }
}

const VALID_FLOW_TYPES: FlowType[] = ['push', 'pull_conwip', 'pull_kanban', 'fifo', 'supermarket'];
const VALID_TRANSPORT_MODES: Array<'truck' | 'train' | 'ship' | 'air'> = ['truck', 'train', 'ship', 'air'];
const VALID_WASTE_CATEGORIES: WasteCategory[] = [
  'Overproduction',
  'Waiting',
  'Transport',
  'Overprocessing',
  'Inventory',
  'Motion',
  'Defects',
];
const VALID_ORDER_CHANNELS = [
  'Electronic EDI/Web',
  'Phone & Manual Memos',
  'Email & Spreadsheets',
] as const;
const VALID_SCHEDULE_DIST = [
  'Floor Supervisors',
  'Electronic Kanban',
  'Physical Kanban Post',
  'Heijunka Box',
] as const;
const VALID_SCHEDULE_FREQ = ['Daily', 'Weekly', 'Bi-Weekly', 'Heijunka Leveling'] as const;
const VALID_CUSTOM_SYMBOLS: CustomCanvasNode['symbolType'][] = [
  'cross_dock',
  'safety_stock',
  'heijunka_box',
  'go_see',
  'verbal_info',
  'kanban_post',
  'note_box',
];

// ============================================================================
// Helpers for Parsing Spreadsheet Values Safely
// ============================================================================

function toNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const cleaned = val.replace(/,/g, '').trim();
    const parsed = Number(cleaned);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

function toOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const parsed = toNumber(val, Number.NaN);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function toBool(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const norm = val.trim().toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(norm)) return true;
    if (['false', 'no', 'n', '0'].includes(norm)) return false;
  }
  return fallback;
}

function toStr(val: unknown, fallback = ''): string {
  if (val === undefined || val === null) return fallback;
  return String(val).trim();
}

function matchEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  const s = toStr(val).toLowerCase();
  const found = allowed.find((item) => item.toLowerCase() === s);
  return found ?? fallback;
}

function autoFitColumns(rows: Record<string, unknown>[], headers: string[]): XLSX.ColInfo[] {
  return headers.map((header) => {
    let maxLen = header.length;
    for (const row of rows) {
      const cellVal = row[header];
      const str = cellVal === undefined || cellVal === null ? '' : String(cellVal);
      if (str.length > maxLen) maxLen = str.length;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
  });
}

function createSheetFromRecords(
  rows: Record<string, unknown>[],
  headers: string[]
): XLSX.WorkSheet {
  const ws =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows, { header: headers })
      : XLSX.utils.aoa_to_sheet([headers]);
  ws['!cols'] = autoFitColumns(rows, headers);
  return ws;
}

function normalizeHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[%()/\\-]+/g, ' ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getRowField(row: Record<string, unknown>, aliases: string[]): unknown {
  for (const alias of aliases) {
    if (alias in row && row[alias] !== undefined && row[alias] !== '') {
      return row[alias];
    }
  }
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    const norm = normalizeHeaderKey(k);
    if (!normalizedMap.has(norm) || (normalizedMap.get(norm) === '' && v !== '')) {
      normalizedMap.set(norm, v);
    }
  }
  for (const alias of aliases) {
    const val = normalizedMap.get(normalizeHeaderKey(alias));
    if (val !== undefined && val !== '') {
      return val;
    }
  }
  return '';
}

function findSheetByNames(
  wb: XLSX.WorkBook,
  candidates: string[]
): XLSX.WorkSheet | undefined {
  for (const name of candidates) {
    if (wb.Sheets[name]) return wb.Sheets[name];
  }
  const lowerNames = new Map(
    wb.SheetNames.map((n) => [normalizeHeaderKey(n), n])
  );
  for (const candidate of candidates) {
    const matched = lowerNames.get(normalizeHeaderKey(candidate));
    if (matched && wb.Sheets[matched]) return wb.Sheets[matched];
  }
  return undefined;
}

function readSheetRecords(
  wb: XLSX.WorkBook,
  candidates: string[]
): Record<string, unknown>[] {
  const sheet = findSheetByNames(wb, candidates);
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
}

function parseFlowMode(val: unknown): FlowType {
  const s = toStr(val).toLowerCase();
  if (!s) return 'push';
  if (s.includes('kanban')) return 'pull_kanban';
  if (s.includes('conwip')) return 'pull_conwip';
  if (s.includes('fifo')) return 'fifo';
  if (s.includes('supermarket')) return 'supermarket';
  return matchEnum(s, VALID_FLOW_TYPES, 'push');
}

function parseTransportMode(val: unknown): VendorItem['transportMode'] {
  const s = toStr(val).toLowerCase();
  if (s.includes('rail') || s.includes('train')) return 'train';
  if (s.includes('ship') || s.includes('ocean') || s.includes('sea')) return 'ship';
  if (s.includes('air')) return 'air';
  return 'truck';
}

function parseOrderChannel(
  val: unknown
): ValueStreamMap['informationFlow']['orderReceptionChannel'] {
  const s = toStr(val).toLowerCase();
  if (s.includes('phone') || s.includes('memo')) return 'Phone & Manual Memos';
  if (s.includes('email') || s.includes('spreadsheet')) return 'Email & Spreadsheets';
  return matchEnum(val, VALID_ORDER_CHANNELS, 'Electronic EDI/Web');
}

function parseScheduleDist(
  val: unknown
): ValueStreamMap['informationFlow']['scheduleDistribution'] {
  const s = toStr(val).toLowerCase();
  if (s.includes('electronic')) return 'Electronic Kanban';
  if (s.includes('physical') || s.includes('post')) return 'Physical Kanban Post';
  if (s.includes('heijunka')) return 'Heijunka Box';
  return matchEnum(val, VALID_SCHEDULE_DIST, 'Floor Supervisors');
}

function parseScheduleFreq(
  val: unknown
): ValueStreamMap['informationFlow']['scheduleFrequency'] {
  const s = toStr(val).toLowerCase();
  if (s.includes('daily')) return 'Daily';
  if (s.includes('bi-weekly') || s.includes('biweekly')) return 'Bi-Weekly';
  if (s.includes('heijunka')) return 'Heijunka Leveling';
  return matchEnum(val, VALID_SCHEDULE_FREQ, 'Weekly');
}

// ============================================================================
// Workbook Builder (ValueStreamMap[] -> Excel .xlsx WorkBook)
// ============================================================================

export function buildExcelWorkbook(maps: ValueStreamMap[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: 'VSM Studio Excel Database',
    Subject: 'Value Stream Mapping Relational Database',
    Author: 'VSM Studio',
    CreatedDate: new Date(),
  };

  // 1. Dashboard_Summary (Executive KPI Overview - Read-only snapshot)
  const dashboardHeaders = [
    'map_id',
    'tracking_number',
    'title',
    'organization',
    'product_family',
    'state_type',
    'daily_demand_units',
    'takt_time_sec',
    'total_va_process_sec',
    'apparent_cycle_sec',
    'max_station_ct_sec',
    'bottleneck_station',
    'demand_met',
    'storage_time_days',
    'total_lead_time_days',
    'flow_efficiency_pce_pct',
    'total_wip_units',
    'total_operators',
    'kaizen_count',
    'updated_at',
  ];

  const dashboardRows = maps.map((map) => {
    const m = calculateVsmMetrics(map);
    return {
      map_id: map.id,
      tracking_number: map.stateType === 'current' ? map.trackingNumber ?? '' : '',
      title: map.title,
      organization: map.organization,
      product_family: map.productFamily,
      state_type: map.stateType,
      daily_demand_units: map.demand.dailyDemandUnits,
      takt_time_sec: m.taktTimeSeconds,
      total_va_process_sec: m.totalProcessTimeSeconds,
      apparent_cycle_sec: m.cycleTimeSeconds,
      max_station_ct_sec: m.maxCycleTimeSeconds,
      bottleneck_station: m.bottleneckProcessName || '',
      demand_met: m.isDemandMet ? 'YES' : 'NO',
      storage_time_days: m.storageTimeDays,
      total_lead_time_days: m.leadTimeDays,
      flow_efficiency_pce_pct: m.flowEfficiencyPercent,
      total_wip_units: m.totalWipUnits,
      total_operators: m.totalOperators,
      kaizen_count: map.kaizenBursts.length,
      updated_at: map.updatedAt,
    };
  });

  // 2. VSM_Maps (Master Table)
  const mapHeaders = [
    'map_id',
    'tracking_number',
    'title',
    'organization',
    'product_family',
    'author',
    'version',
    'state_type',
    'parent_map_id',
    'customer_name',
    'daily_demand_units',
    'shifts_per_day',
    'hours_per_shift',
    'breaks_count',
    'break_minutes_each',
    'shipping_frequency',
    'shipping_holding_days',
    'is_custom_order',
    'control_department',
    'order_reception_channel',
    'has_database_storage',
    'create_buying_list',
    'preliminary_schedule_days',
    'weekly_schedule',
    'schedule_distribution',
    'schedule_frequency',
    'workshop_title',
    'workshop_date',
    'project_description',
    'problem_statement',
    'process_owner',
    'expected_business_results',
    'disclaimer_org',
    'notes',
    'created_at',
    'updated_at',
    'customer_x',
    'customer_y',
    'finished_wh_x',
    'finished_wh_y',
    'supplier_x',
    'supplier_y',
    'raw_wh_x',
    'raw_wh_y',
    'control_x',
    'control_y',
    'vsm_type',
    'department',
    'project_leader',
    'champion',
    'process_owner_email',
    'current_stage',
    'future_stage',
    'analysis_stage',
    'process_change',
    'review_date',
    'next_review_date',
    'calculated_savings_text',
    'savings_euro',
    'lessons_learned',
    'jira_ticket',
    'tracking_comments',
    'cft_involvement_json',
  ];

  const mapRows = maps.map((map) => {
    const charter = getNormalizedProjectCharter(map);
    const tracking = getNormalizedTracking(map);
    return {
      map_id: map.id,
      tracking_number: map.stateType === 'current' ? map.trackingNumber ?? '' : '',
      title: map.title,
      organization: map.organization,
      product_family: map.productFamily,
      author: map.author,
      version: map.version ?? 1,
      state_type: map.stateType,
      parent_map_id: map.parentMapId ?? '',
      customer_name: map.demand.customerName,
      daily_demand_units: map.demand.dailyDemandUnits,
      shifts_per_day: map.demand.shiftsPerDay,
      hours_per_shift: map.demand.hoursPerShift,
      breaks_count: map.demand.breaksCount,
      break_minutes_each: map.demand.breakMinutesEach,
      shipping_frequency: map.demand.shippingFrequency,
      shipping_holding_days: map.demand.shippingHoldingDays,
      is_custom_order: map.demand.isCustomOrder,
      control_department: map.informationFlow.controlDepartment,
      order_reception_channel: map.informationFlow.orderReceptionChannel,
      has_database_storage: map.informationFlow.hasDatabaseStorage,
      create_buying_list: map.informationFlow.createBuyingList,
      preliminary_schedule_days: map.informationFlow.preliminaryScheduleDays,
      weekly_schedule: map.informationFlow.weeklySchedule,
      schedule_distribution: map.informationFlow.scheduleDistribution,
      schedule_frequency: map.informationFlow.scheduleFrequency,
      workshop_title: charter.workshopTitle ?? '',
      workshop_date: charter.workshopDate ?? '',
      project_description: charter.projectDescription ?? '',
      problem_statement: charter.problemStatement ?? '',
      process_owner: charter.processOwner ?? '',
      expected_business_results: charter.expectedBusinessResults ?? '',
      disclaimer_org: charter.disclaimerOrg ?? '',
      notes: map.notes ?? '',
      created_at: map.createdAt,
      updated_at: map.updatedAt,
      customer_x: map.demand.x ?? '',
      customer_y: map.demand.y ?? '',
      finished_wh_x: map.demand.finishedWarehouseX ?? '',
      finished_wh_y: map.demand.finishedWarehouseY ?? '',
      supplier_x: map.supplier.x ?? '',
      supplier_y: map.supplier.y ?? '',
      raw_wh_x: map.supplier.rawWarehouseX ?? '',
      raw_wh_y: map.supplier.rawWarehouseY ?? '',
      control_x: map.informationFlow.x ?? '',
      control_y: map.informationFlow.y ?? '',
      vsm_type: tracking.vsmType,
      department: tracking.department,
      project_leader: tracking.projectLeader,
      champion: tracking.champion,
      process_owner_email: tracking.processOwnerEmail ?? '',
      current_stage: tracking.currentStage ?? '',
      future_stage: tracking.futureStage ?? '',
      analysis_stage: tracking.analysisStage ?? '',
      process_change: tracking.processChange,
      review_date: tracking.reviewDate,
      next_review_date: tracking.nextReviewDate,
      calculated_savings_text: tracking.calculatedSavingsText ?? '',
      savings_euro: tracking.savingsEuro,
      lessons_learned: tracking.lessonsLearned,
      jira_ticket: tracking.jiraTicket,
      tracking_comments: tracking.comments,
      cft_involvement_json: JSON.stringify(tracking.cftInvolvement),
    };
  });

  // 3. Process_Steps
  const processHeaders = [
    'map_id',
    'step_id',
    'order',
    'name',
    'type',
    'cycle_time_sec',
    'changeover_sec',
    'uptime_pct',
    'quality_pct',
    'operators',
    'batch_size',
    'notes',
    'x',
    'y',
  ];

  const processRows: Record<string, unknown>[] = [];
  maps.forEach((map) => {
    map.processes.forEach((p, idx) => {
      processRows.push({
        map_id: map.id,
        step_id: p.id,
        order: p.order ?? idx + 1,
        name: p.name,
        type: p.type,
        cycle_time_sec: p.cycleTimeSeconds,
        changeover_sec: p.changeoverSeconds,
        uptime_pct: p.uptimePercent,
        quality_pct: p.qualityPercent,
        operators: p.operatorsCount,
        batch_size: p.batchSize ?? '',
        notes: p.notes ?? '',
        x: p.x ?? '',
        y: p.y ?? '',
      });
    });
  });

  // 4. Inventory_Buffers
  const bufferHeaders = [
    'map_id',
    'buffer_id',
    'after_process_id',
    'wip_quantity',
    'calculated_days',
    'flow_type',
    'kanban_cards',
    'safety_stock_days',
    'x',
    'y',
  ];

  const bufferRows: Record<string, unknown>[] = [];
  maps.forEach((map) => {
    const dailyDemand = Math.max(1, map.demand.dailyDemandUnits || 1);
    map.buffers.forEach((b) => {
      bufferRows.push({
        map_id: map.id,
        buffer_id: b.id,
        after_process_id: b.afterProcessId,
        wip_quantity: b.wipQuantity,
        calculated_days: Number(((b.wipQuantity || 0) / dailyDemand).toFixed(2)),
        flow_type: b.flowType,
        kanban_cards: b.kanbanCardsCount ?? '',
        safety_stock_days: b.safetyStockDays ?? '',
        x: b.x ?? '',
        y: b.y ?? '',
      });
    });
  });

  // 5. Suppliers_Vendors & 6. Raw_Materials
  const vendorHeaders = [
    'map_id',
    'vendor_id',
    'vendor_name',
    'material_supplied',
    'procurement_wait_days',
    'delivery_lead_time_days',
    'transport_mode',
  ];

  const rawMaterialHeaders = [
    'map_id',
    'material_id',
    'material_name',
    'vendor_id',
    'vendor_name',
    'stock_units',
    'unit_of_measure',
    'bom_quantity',
  ];

  const vendorRows: Record<string, unknown>[] = [];
  const rawMaterialRows: Record<string, unknown>[] = [];

  maps.forEach((map) => {
    const { vendors, rawMaterials } = getNormalizedSupplyChain(map.supplier);
    vendors.forEach((v) => {
      vendorRows.push({
        map_id: map.id,
        vendor_id: v.id,
        vendor_name: v.vendorName,
        material_supplied: v.materialSupplied ?? '',
        procurement_wait_days: v.procurementWaitingDays,
        delivery_lead_time_days: v.deliveryLeadTimeDays,
        transport_mode: v.transportMode,
      });
    });
    rawMaterials.forEach((rm) => {
      rawMaterialRows.push({
        map_id: map.id,
        material_id: rm.id,
        material_name: rm.materialName,
        vendor_id: rm.vendorId ?? '',
        vendor_name: rm.vendorName ?? '',
        stock_units: rm.stockUnits,
        unit_of_measure: rm.unitOfMeasure ?? 'units',
        bom_quantity: rm.bomQuantity ?? 1,
      });
    });
  });

  // 7. Kaizen_Bursts
  const kaizenHeaders = [
    'map_id',
    'kaizen_id',
    'node_id',
    'node_name',
    'title',
    'description',
    'waste_category',
    'priority',
    'status',
    'owner',
    'target_date',
    'expected_gain',
    'action_plan',
    'created_at',
    'presentation_file_name',
    'presentation_data_url',
    'x',
    'y',
  ];

  const kaizenRows: Record<string, unknown>[] = [];
  maps.forEach((map) => {
    map.kaizenBursts.forEach((k) => {
      kaizenRows.push({
        map_id: map.id,
        kaizen_id: k.id,
        node_id: k.nodeId,
        node_name: k.nodeName,
        title: k.title,
        description: k.description,
        waste_category: k.wasteCategory,
        priority: k.priority,
        status: k.status,
        owner: k.owner,
        target_date: k.targetDate,
        expected_gain: k.expectedGain,
        action_plan: k.actionPlan ?? '',
        created_at: k.createdAt,
        presentation_file_name: k.presentationFileName ?? '',
        presentation_data_url:
          k.presentationDataUrl && k.presentationDataUrl.length <= 32000
            ? k.presentationDataUrl
            : '',
        x: k.x ?? '',
        y: k.y ?? '',
      });
    });
  });

  // 8. CFT_Team (Cross-Functional Team Formation per VSM)
  const cftHeaders = ['map_id', 'member_id', 'department', 'member_names', 'role', 'contact'];
  const cftRows: Record<string, unknown>[] = [];
  maps.forEach((map) => {
    const charter = getNormalizedProjectCharter(map);
    charter.cftTeam.forEach((member) => {
      cftRows.push({
        map_id: map.id,
        member_id: member.id,
        department: member.department,
        member_names: member.memberNames,
        role: member.role ?? 'Core Member',
        contact: member.contact ?? '',
      });
    });
  });

  // 9. Custom_Nodes
  const customNodeHeaders = ['map_id', 'node_id', 'symbol_type', 'label', 'sub_label', 'x', 'y'];
  const customNodeRows: Record<string, unknown>[] = [];
  maps.forEach((map) => {
    (map.customNodes || []).forEach((n) => {
      customNodeRows.push({
        map_id: map.id,
        node_id: n.id,
        symbol_type: n.symbolType,
        label: n.label,
        sub_label: n.subLabel ?? '',
        x: n.x,
        y: n.y,
      });
    });
  });

  // 10. README_Schema
  const readmeRows = [
    {
      Section: 'Overview',
      Details:
        'This Excel workbook is your standalone relational database for VSM Studio. All tables are linked by the "map_id" column.',
    },
    {
      Section: 'Editing in Excel',
      Details:
        'You can edit numbers, process steps, WIP quantities, vendors, raw materials, CFT Team members, and Kaizen items directly in Microsoft Excel, save the file, and click "Reload from Excel" inside VSM Studio.',
    },
    {
      Section: 'Dashboard_Summary',
      Details:
        'Auto-calculated executive KPI report refreshed whenever VSM Studio saves to this workbook. Edits on this tab are ignored during import.',
    },
    {
      Section: 'VSM_Maps',
      Details:
        'Master table (1 row per Value Stream Map including Project Charter fields). Key column: map_id. Valid state_type: current | future.',
    },
    {
      Section: 'Process_Steps',
      Details:
        'Production stations per map_id. Valid type: dedicated | shared. Leave x and y blank for auto-layout.',
    },
    {
      Section: 'Inventory_Buffers',
      Details:
        'WIP buffers between stations. after_process_id must match a step_id from Process_Steps (or "raw_materials"). Valid flow_type: push | pull_conwip | pull_kanban | fifo | supermarket.',
    },
    {
      Section: 'Suppliers_Vendors',
      Details:
        'Upstream vendors per map_id. Valid transport_mode: truck | train | ship | air.',
    },
    {
      Section: 'Raw_Materials',
      Details:
        'Raw material stock items per map_id. stock_units are summed automatically for raw warehouse aging days.',
    },
    {
      Section: 'Kaizen_Bursts',
      Details:
        'Improvement events per map_id. Valid priority: high | medium | low. Valid status: identified | in-progress | implemented. Valid waste_category: Overproduction | Waiting | Transport | Overprocessing | Inventory | Motion | Defects.',
    },
    {
      Section: 'CFT_Team',
      Details:
        'Cross-Functional Team (CFT) formation per map_id (department, member_names, role, contact). Displayed on Slide 3 of every VSM presentation.',
    },
    {
      Section: 'Custom_Nodes',
      Details:
        'Optional Lean floor symbols. Valid symbol_type: cross_dock | safety_stock | heijunka_box | go_see | verbal_info | kanban_post | note_box.',
    },
  ];

  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(dashboardRows, dashboardHeaders),
    EXCEL_SHEETS.DASHBOARD
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(mapRows, mapHeaders),
    EXCEL_SHEETS.MAPS
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(processRows, processHeaders),
    EXCEL_SHEETS.PROCESSES
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(bufferRows, bufferHeaders),
    EXCEL_SHEETS.BUFFERS
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(vendorRows, vendorHeaders),
    EXCEL_SHEETS.VENDORS
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(rawMaterialRows, rawMaterialHeaders),
    EXCEL_SHEETS.RAW_MATERIALS
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(kaizenRows, kaizenHeaders),
    EXCEL_SHEETS.KAIZEN
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(cftRows, cftHeaders),
    EXCEL_SHEETS.CFT_TEAM
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(customNodeRows, customNodeHeaders),
    EXCEL_SHEETS.CUSTOM_NODES
  );
  XLSX.utils.book_append_sheet(
    wb,
    createSheetFromRecords(readmeRows, ['Section', 'Details']),
    EXCEL_SHEETS.README
  );

  return wb;
}

// ============================================================================
// Workbook Parser (Excel .xlsx ArrayBuffer -> ValueStreamMap[])
// ============================================================================

export interface ParseExcelOptions {
  generateFreshIds?: boolean;
  allowEmpty?: boolean;
}

export function parseExcelWorkbook(
  buffer: ArrayBuffer,
  options?: ParseExcelOptions
): ExcelImportResult {
  const warnings: string[] = [];

  try {
    const wb = XLSX.read(buffer, { type: 'array' });

    const mapsSheet = wb.Sheets[EXCEL_SHEETS.MAPS];
    if (!mapsSheet) {
      // Check if this is the Simple User-Input Complete Template
      const simpleResult = parseSimpleCompleteTemplateWorkbook(wb, options);
      if (simpleResult) {
        return simpleResult;
      }
      return {
        success: false,
        maps: [],
        warnings,
        error: `Could not recognize VSM worksheets. Please download and fill the VSM Excel Template (.xlsx).`,
      };
    }

    const rawMaps = XLSX.utils.sheet_to_json<Record<string, unknown>>(mapsSheet, { defval: '' });
    const validRawMaps = rawMaps.filter(
      (row) => Boolean(toStr(row.title) || toStr(row.map_id))
    );
    if (validRawMaps.length === 0) {
      if (options?.allowEmpty) {
        return {
          success: true,
          maps: [],
          warnings,
        };
      }
      return {
        success: false,
        maps: [],
        warnings,
        error: `Worksheet "${EXCEL_SHEETS.MAPS}" has no data rows.`,
      };
    }

    const isSingleMapWorkbook = validRawMaps.length === 1;

    const readSheet = (name: string): Record<string, unknown>[] => {
      const sheet = wb.Sheets[name];
      if (!sheet) return [];
      return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    };

    const rawProcesses = readSheet(EXCEL_SHEETS.PROCESSES);
    const rawBuffers = readSheet(EXCEL_SHEETS.BUFFERS);
    const rawVendors = readSheet(EXCEL_SHEETS.VENDORS);
    const rawMaterials = readSheet(EXCEL_SHEETS.RAW_MATERIALS);
    const rawKaizens = readSheet(EXCEL_SHEETS.KAIZEN);
    const rawCftTeam = readSheet(EXCEL_SHEETS.CFT_TEAM);
    const rawCustomNodes = readSheet(EXCEL_SHEETS.CUSTOM_NODES);

    const nowIso = new Date().toISOString();
    const parsedMaps: ValueStreamMap[] = [];

    validRawMaps.forEach((row, mapIdx) => {
      const title = toStr(row.title);
      const originalMapId = toStr(row.map_id);
      const isTemplatePlaceholderId =
        !originalMapId ||
        originalMapId === 'vsm-sample-001' ||
        originalMapId === 'vsm-new-project-template';

      const mapId =
        options?.generateFreshIds || isTemplatePlaceholderId
          ? `vsm-excel-${Date.now()}-${mapIdx + 1}`
          : originalMapId;

      // Helper to check if a child row belongs to this map.
      // For single-project Excel templates, any child row with blank map_id, template default map_id, or matching map_id is automatically linked.
      const belongsToMap = (childRow: Record<string, unknown>): boolean => {
        const childMapId = toStr(childRow.map_id);
        if (isSingleMapWorkbook) {
          if (
            !childMapId ||
            childMapId === originalMapId ||
            childMapId === mapId ||
            childMapId === 'vsm-sample-001' ||
            childMapId === 'vsm-new-project-template'
          ) {
            return true;
          }
        }
        return childMapId === originalMapId || childMapId === mapId;
      };

      const stateTypeRaw = toStr(row.state_type, 'current').toLowerCase();
      const stateType: 'current' | 'future' = stateTypeRaw === 'future' ? 'future' : 'current';

      const dailyDemandUnits = Math.max(1, toNumber(row.daily_demand_units, 100));

      // Keep a map of original step_id -> final step_id so buffer & kaizen references resolve cleanly
      const stepIdLookup = new Map<string, string>();

      // Processes for this map
      const processes: ProcessStep[] = rawProcesses
        .filter((p) => belongsToMap(p) && (toStr(p.name) || toStr(p.step_id) || toStr(p.cycle_time_sec)))
        .map((p, idx) => {
          const rawStepId = toStr(p.step_id);
          const finalStepId =
            options?.generateFreshIds || !rawStepId || rawStepId.startsWith('step-00')
              ? `${mapId}-step-${idx + 1}`
              : rawStepId;
          if (rawStepId) {
            stepIdLookup.set(rawStepId.toLowerCase(), finalStepId);
          }
          return {
            id: finalStepId,
            order: toNumber(p.order, idx + 1),
            name: toStr(p.name, `Process Step ${idx + 1}`),
            type: (toStr(p.type, 'dedicated').toLowerCase() === 'shared'
              ? 'shared'
              : 'dedicated') as ProcessStep['type'],
            cycleTimeSeconds: Math.max(0, toNumber(p.cycle_time_sec, 60)),
            changeoverSeconds: Math.max(0, toNumber(p.changeover_sec, 0)),
            uptimePercent: Math.min(100, Math.max(1, toNumber(p.uptime_pct, 95))),
            qualityPercent: Math.min(100, Math.max(1, toNumber(p.quality_pct, 98))),
            operatorsCount: Math.max(1, toNumber(p.operators, 1)),
            batchSize: toOptionalNumber(p.batch_size),
            notes: toStr(p.notes) || undefined,
            x: toOptionalNumber(p.x),
            y: toOptionalNumber(p.y),
          };
        })
        .sort((a, b) => a.order - b.order);

      if (processes.length === 0) {
        warnings.push(
          `Map "${title || mapId}" had no rows in "${EXCEL_SHEETS.PROCESSES}"; created 1 default station.`
        );
        processes.push({
          id: `${mapId}-step-1`,
          order: 1,
          name: 'Main Process',
          type: 'dedicated',
          cycleTimeSeconds: 60,
          changeoverSeconds: 30,
          uptimePercent: 95,
          qualityPercent: 98,
          operatorsCount: 1,
        });
      }

      // Helper to resolve a process reference by step_id, process name, or process order number
      const resolveProcessId = (refRaw: string, fallbackIdx: number): string => {
        const ref = refRaw.trim();
        if (ref) {
          const byLookup = stepIdLookup.get(ref.toLowerCase());
          if (byLookup) return byLookup;

          const byDirectId = processes.find((p) => p.id.toLowerCase() === ref.toLowerCase());
          if (byDirectId) return byDirectId.id;

          const byName = processes.find((p) => p.name.toLowerCase() === ref.toLowerCase());
          if (byName) return byName.id;

          const asOrderNum = Number(ref);
          if (Number.isFinite(asOrderNum) && asOrderNum >= 1) {
            const byOrder = processes.find((p) => p.order === asOrderNum);
            if (byOrder) return byOrder.id;
          }
        }
        return processes[fallbackIdx] ? processes[fallbackIdx].id : processes[0].id;
      };

      // Buffers for this map
      const buffers: InventoryBuffer[] = rawBuffers
        .filter((b) => belongsToMap(b) && (toStr(b.wip_quantity) !== '' || toStr(b.after_process_id) !== '' || toStr(b.buffer_id) !== ''))
        .map((b, idx) => {
          const wipQuantity = Math.max(0, toNumber(b.wip_quantity, 0));
          const rawBufId = toStr(b.buffer_id);
          const finalBufId =
            options?.generateFreshIds || !rawBufId || rawBufId.startsWith('buf-00')
              ? `${mapId}-buf-${idx + 1}`
              : rawBufId;
          return {
            id: finalBufId,
            afterProcessId: resolveProcessId(toStr(b.after_process_id), idx),
            wipQuantity,
            calculatedDays: Number((wipQuantity / dailyDemandUnits).toFixed(2)),
            flowType: matchEnum(b.flow_type, VALID_FLOW_TYPES, 'push'),
            kanbanCardsCount: toOptionalNumber(b.kanban_cards),
            safetyStockDays: toOptionalNumber(b.safety_stock_days),
            x: toOptionalNumber(b.x),
            y: toOptionalNumber(b.y),
          };
        });

      // Keep a map of original vendor_id -> final vendor_id
      const vendorIdLookup = new Map<string, string>();

      // Vendors for this map
      const vendors: VendorItem[] = rawVendors
        .filter((v) => belongsToMap(v) && (toStr(v.vendor_name) || toStr(v.vendor_id)))
        .map((v, idx) => {
          const rawVendorId = toStr(v.vendor_id);
          const finalVendorId =
            options?.generateFreshIds || !rawVendorId || rawVendorId.startsWith('vendor-00')
              ? `${mapId}-vendor-${idx + 1}`
              : rawVendorId;
          if (rawVendorId) {
            vendorIdLookup.set(rawVendorId.toLowerCase(), finalVendorId);
          }
          return {
            id: finalVendorId,
            vendorName: toStr(v.vendor_name, `Vendor ${idx + 1}`),
            materialSupplied: toStr(v.material_supplied) || undefined,
            procurementWaitingDays: Math.max(0, toNumber(v.procurement_wait_days, 2)),
            deliveryLeadTimeDays: Math.max(0, toNumber(v.delivery_lead_time_days, 5)),
            transportMode: matchEnum(v.transport_mode, VALID_TRANSPORT_MODES, 'truck'),
          };
        });

      // Raw Materials for this map
      const materials: RawMaterialItem[] = rawMaterials
        .filter((rm) => belongsToMap(rm) && (toStr(rm.material_name) || toStr(rm.material_id)))
        .map((rm, idx) => {
          const rawMatId = toStr(rm.material_id);
          const finalMatId =
            options?.generateFreshIds || !rawMatId || rawMatId.startsWith('rm-00')
              ? `${mapId}-rm-${idx + 1}`
              : rawMatId;
          const rawVendorId = toStr(rm.vendor_id);
          const rawVendorName = toStr(rm.vendor_name);
          let resolvedVendor =
            (rawVendorId &&
              vendors.find(
                (v) =>
                  v.id === vendorIdLookup.get(rawVendorId.toLowerCase()) ||
                  v.id.toLowerCase() === rawVendorId.toLowerCase()
              )) ||
            undefined;
          if (!resolvedVendor && rawVendorName) {
            resolvedVendor = vendors.find(
              (v) => v.vendorName.toLowerCase() === rawVendorName.toLowerCase()
            );
          }
          if (!resolvedVendor && vendors.length > 0) {
            resolvedVendor = vendors[0];
          }
          return {
            id: finalMatId,
            materialName: toStr(rm.material_name, `Raw Material ${idx + 1}`),
            vendorId: resolvedVendor?.id || (rawVendorId || undefined),
            vendorName: resolvedVendor?.vendorName || (rawVendorName || undefined),
            stockUnits: Math.max(0, toNumber(rm.stock_units, 0)),
            unitOfMeasure: toStr(rm.unit_of_measure, 'units'),
            bomQuantity: Math.max(
              0.001,
              toNumber(
                rm.bom_quantity ?? rm['BOM Qty'] ?? rm['BOM Quantity'] ?? rm['Usage per Unit'],
                1
              )
            ),
          };
        });

      const supplier = syncSupplierSummary({
        supplierName: vendors[0]?.vendorName || 'Primary Supplier',
        procurementWaitingDays: vendors[0]?.procurementWaitingDays ?? 2,
        deliveryLeadTimeDays: vendors[0]?.deliveryLeadTimeDays ?? 5,
        transportMode: vendors[0]?.transportMode || 'truck',
        rawMaterialStockUnits: materials.reduce((sum, item) => sum + item.stockUnits, 0),
        vendors: vendors.length > 0 ? vendors : undefined,
        rawMaterials: materials.length > 0 ? materials : undefined,
        x: toOptionalNumber(row.supplier_x),
        y: toOptionalNumber(row.supplier_y),
        rawWarehouseX: toOptionalNumber(row.raw_wh_x),
        rawWarehouseY: toOptionalNumber(row.raw_wh_y),
      });

      // Kaizen Bursts for this map
      const kaizenBursts: KaizenBurst[] = rawKaizens
        .filter((k) => belongsToMap(k) && (toStr(k.title) || toStr(k.kaizen_id)))
        .map((k, idx) => {
          const rawKzId = toStr(k.kaizen_id);
          const finalKzId =
            options?.generateFreshIds || !rawKzId || rawKzId.startsWith('kz-00')
              ? `${mapId}-kaizen-${idx + 1}`
              : rawKzId;
          const resolvedNodeId = resolveProcessId(
            toStr(k.node_id) || toStr(k.node_name),
            0
          );
          const matchedProc = processes.find((p) => p.id === resolvedNodeId) || processes[0];
          return {
            id: finalKzId,
            nodeId: matchedProc.id,
            nodeName: toStr(k.node_name) || matchedProc.name,
            title: toStr(k.title, `Kaizen Event ${idx + 1}`),
            description: toStr(k.description),
            wasteCategory: matchEnum(k.waste_category, VALID_WASTE_CATEGORIES, 'Waiting'),
            priority: matchEnum(k.priority, ['high', 'medium', 'low'] as const, 'medium'),
            status: matchEnum(
              k.status,
              ['identified', 'in-progress', 'implemented'] as const,
              'identified'
            ),
            owner: toStr(k.owner, 'Lean Team'),
            targetDate: toStr(k.target_date, nowIso.split('T')[0]),
            expectedGain: toStr(k.expected_gain),
            actionPlan: toStr(k.action_plan) || undefined,
            presentationFileName: toStr(k.presentation_file_name) || undefined,
            presentationDataUrl: toStr(k.presentation_data_url) || undefined,
            createdAt: toStr(k.created_at, nowIso),
            x: toOptionalNumber(k.x),
            y: toOptionalNumber(k.y),
          };
        });

      // Custom Nodes for this map
      const customNodes: CustomCanvasNode[] = rawCustomNodes
        .filter((n) => belongsToMap(n) && (toStr(n.label) || toStr(n.symbol_type)))
        .map((n, idx) => ({
          id:
            options?.generateFreshIds || !toStr(n.node_id)
              ? `${mapId}-node-${idx + 1}`
              : toStr(n.node_id),
          symbolType: matchEnum(n.symbol_type, VALID_CUSTOM_SYMBOLS, 'note_box'),
          label: toStr(n.label, 'Note'),
          subLabel: toStr(n.sub_label) || undefined,
          x: toNumber(n.x, 320 + idx * 140),
          y: toNumber(n.y, 180),
        }));

      // CFT Team Formation for this map
      const cftTeam: CftTeamMember[] = rawCftTeam
        .filter((c) => belongsToMap(c) && (toStr(c.department) || toStr(c.member_names)))
        .map((c, idx) => ({
          id:
            options?.generateFreshIds || !toStr(c.member_id)
              ? `${mapId}-cft-${idx + 1}`
              : toStr(c.member_id),
          department: toStr(c.department, `Function ${idx + 1}`),
          memberNames: toStr(c.member_names),
          role: toStr(c.role) || 'Core Member',
          contact: toStr(c.contact) || undefined,
        }));

      const hasCharterFields =
        toStr(row.workshop_title) ||
        toStr(row.project_description) ||
        toStr(row.problem_statement) ||
        toStr(row.process_owner) ||
        toStr(row.expected_business_results) ||
        cftTeam.length > 0;

      const parsedTrackingNumber =
        stateType === 'current'
          ? toStr(row.tracking_number).trim().toUpperCase() || undefined
          : undefined;

      const vsm: ValueStreamMap = {
        id: mapId,
        trackingNumber: parsedTrackingNumber,
        title: title || `Value Stream ${mapIdx + 1}`,
        organization: toStr(row.organization, 'Local Operations'),
        productFamily: toStr(row.product_family, 'General Product Family'),
        author: toStr(row.author, 'Operations Team'),
        version: Math.max(1, toNumber(row.version, 1)),
        stateType,
        parentMapId: toStr(row.parent_map_id) || undefined,
        createdAt: toStr(row.created_at, nowIso),
        updatedAt: toStr(row.updated_at, nowIso),
        demand: {
          customerName: toStr(row.customer_name, 'Customer Demand'),
          dailyDemandUnits,
          shiftsPerDay: Math.max(1, toNumber(row.shifts_per_day, 1)),
          hoursPerShift: Math.max(1, toNumber(row.hours_per_shift, 8)),
          breaksCount: Math.max(0, toNumber(row.breaks_count, 2)),
          breakMinutesEach: Math.max(0, toNumber(row.break_minutes_each, 15)),
          shippingFrequency: toStr(row.shipping_frequency, 'Daily'),
          shippingHoldingDays: Math.max(0, toNumber(row.shipping_holding_days, 2)),
          isCustomOrder: toBool(row.is_custom_order, false),
          x: toOptionalNumber(row.customer_x),
          y: toOptionalNumber(row.customer_y),
          finishedWarehouseX: toOptionalNumber(row.finished_wh_x),
          finishedWarehouseY: toOptionalNumber(row.finished_wh_y),
        },
        supplier,
        informationFlow: {
          controlDepartment: toStr(row.control_department, 'Production Control'),
          orderReceptionChannel: matchEnum(
            row.order_reception_channel,
            VALID_ORDER_CHANNELS,
            'Electronic EDI/Web'
          ),
          hasDatabaseStorage: toBool(row.has_database_storage, true),
          createBuyingList: toBool(row.create_buying_list, true),
          preliminaryScheduleDays: Math.max(0, toNumber(row.preliminary_schedule_days, 3)),
          weeklySchedule: toBool(row.weekly_schedule, true),
          scheduleDistribution: matchEnum(
            row.schedule_distribution,
            VALID_SCHEDULE_DIST,
            'Floor Supervisors'
          ),
          scheduleFrequency: matchEnum(row.schedule_frequency, VALID_SCHEDULE_FREQ, 'Weekly'),
          x: toOptionalNumber(row.control_x),
          y: toOptionalNumber(row.control_y),
        },
        processes,
        buffers,
        kaizenBursts,
        customNodes: customNodes.length > 0 ? customNodes : undefined,
        projectCharter: hasCharterFields
          ? {
              workshopTitle: toStr(row.workshop_title) || undefined,
              workshopDate: toStr(row.workshop_date) || undefined,
              projectDescription: toStr(row.project_description),
              problemStatement: toStr(row.problem_statement),
              processOwner: toStr(row.process_owner),
              expectedBusinessResults: toStr(row.expected_business_results),
              disclaimerOrg: toStr(row.disclaimer_org) || undefined,
              cftTeam,
            }
          : undefined,
        notes: toStr(row.notes) || undefined,
      };

      const parseStageCell = (rawVal: unknown): VsmStageStatus | undefined => {
        const s = toStr(rawVal).toLowerCase().trim();
        if (!s || s === 'auto') return undefined;
        if (s === 'done' || s === 'completed' || s === 'complete' || s === 'green') return 'done';
        if (s === 'in_progress' || s === 'in progress' || s === 'active' || s === 'amber') {
          return 'in_progress';
        }
        if (s === 'pending' || s === 'not started' || s === 'draft' || s === 'none') {
          return 'pending';
        }
        return undefined;
      };

      const hasTrackingFields =
        toStr(row.vsm_type) ||
        toStr(row.department) ||
        toStr(row.project_leader) ||
        toStr(row.champion) ||
        toStr(row.process_owner_email) ||
        toStr(row.current_stage) ||
        toStr(row.future_stage) ||
        toStr(row.analysis_stage) ||
        toStr(row.process_change) ||
        toStr(row.review_date) ||
        toStr(row.next_review_date) ||
        toStr(row.calculated_savings_text) ||
        toStr(row.savings_euro) !== '' ||
        toStr(row.lessons_learned) ||
        toStr(row.jira_ticket) ||
        toStr(row.tracking_comments) ||
        toStr(row.cft_involvement_json);

      if (hasTrackingFields) {
        let parsedCftFlags: Record<string, boolean> = {};
        try {
          const rawJson = toStr(row.cft_involvement_json);
          if (rawJson) {
            const parsedObj = JSON.parse(rawJson);
            if (parsedObj && typeof parsedObj === 'object') {
              parsedCftFlags = parsedObj as Record<string, boolean>;
            }
          }
        } catch {
          // ignore invalid JSON
        }
        const procChangeNorm = matchEnum(
          row.process_change,
          ['Yes', 'No', 'New'] as const,
          'No'
        );
        const defaultTracking = getNormalizedTracking(vsm);
        vsm.tracking = {
          vsmType: toStr(row.vsm_type) || defaultTracking.vsmType,
          department: toStr(row.department) || defaultTracking.department,
          projectLeader: toStr(row.project_leader) || defaultTracking.projectLeader,
          champion: toStr(row.champion) || defaultTracking.champion,
          processOwnerEmail: toStr(row.process_owner_email),
          currentStage: parseStageCell(row.current_stage),
          futureStage: parseStageCell(row.future_stage),
          analysisStage: parseStageCell(row.analysis_stage),
          processChange: procChangeNorm,
          reviewDate: toStr(row.review_date) || defaultTracking.reviewDate,
          nextReviewDate: toStr(row.next_review_date) || defaultTracking.nextReviewDate,
          calculatedSavingsText: toStr(row.calculated_savings_text),
          savingsEuro: Math.max(0, toNumber(row.savings_euro, 0)),
          lessonsLearned: toStr(row.lessons_learned),
          jiraTicket: toStr(row.jira_ticket),
          comments: toStr(row.tracking_comments),
          cftInvolvement:
            Object.keys(parsedCftFlags).length > 0
              ? { ...defaultTracking.cftInvolvement, ...parsedCftFlags }
              : defaultTracking.cftInvolvement,
        };
      }

      // Refresh calculatedDays on buffers cleanly
      calculateVsmMetrics(vsm);
      parsedMaps.push(vsm);
    });

    if (parsedMaps.length === 0) {
      return {
        success: false,
        maps: [],
        warnings,
        error: 'No valid Value Stream Map rows were found in the workbook.',
      };
    }

    return {
      success: true,
      maps: parsedMaps,
      warnings,
    };
  } catch (err: unknown) {
    return {
      success: false,
      maps: [],
      warnings,
      error: (err as Error).message || 'Failed to parse Excel workbook.',
    };
  }
}

export async function readMapsFromExcelFile(
  file: File,
  options?: ParseExcelOptions
): Promise<ExcelImportResult> {
  const arrayBuffer = await file.arrayBuffer();
  return parseExcelWorkbook(arrayBuffer, options);
}

// ============================================================================
// Export / Download Helpers
// ============================================================================

export function exportMapsToExcelBytes(maps: ValueStreamMap[]): Uint8Array<ArrayBuffer> {
  const wb = buildExcelWorkbook(maps);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function downloadExcelWorkbook(
  maps: ValueStreamMap[],
  filename = `VSM_Database_${new Date().toISOString().split('T')[0]}.xlsx`
): void {
  const bytes = exportMapsToExcelBytes(maps);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadSingleProjectExcel(map: ValueStreamMap): void {
  const safeSlug = (map.title || 'VSM_Project')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const wb = buildSimpleCompleteWorkbook(map);
  downloadWorkbookObject(wb, `${safeSlug || 'VSM_Project'}_Input_Data.xlsx`);
}

// ============================================================================
// Simple User-Input-Only Excel Templates (Complete + Per-Step 1..5)
// Zero internal IDs, zero coordinates, zero calculated fields.
// ============================================================================

function downloadWorkbookObject(wb: XLSX.WorkBook, filename: string): void {
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const bytes = new Uint8Array(out);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

function buildStep1Sheets(map: ValueStreamMap): Array<{ name: string; ws: XLSX.WorkSheet }> {
  const charter = getNormalizedProjectCharter(map);
  const tracking = getNormalizedTracking(map);
  const charterHeaders = [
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
  ];
  const charterRows = [
    {
      'Workshop Title': charter.workshopTitle || '',
      'Process Owner': charter.processOwner || '',
      'Organization / Legal Entity': charter.disclaimerOrg || map.organization || '',
      'Project Description': charter.projectDescription || '',
      'Problem Statement': charter.problemStatement || '',
      'Expected Business Results': charter.expectedBusinessResults || '',
      'VSM Type': tracking.vsmType,
      Department: tracking.department,
      'Project Leader': tracking.projectLeader,
      Champion: tracking.champion,
      'Process Owner Email': tracking.processOwnerEmail || '',
      'Current Stage (C)': tracking.currentStage || 'auto',
      'Future Stage (F)': tracking.futureStage || 'auto',
      'Analysis Stage (A)': tracking.analysisStage || 'auto',
      'Process Change': tracking.processChange,
      'Creation / Review Date': tracking.reviewDate,
      'Next Review Date': tracking.nextReviewDate,
      'Calculated Savings (if Appl.)': tracking.calculatedSavingsText || '',
      'Savings in Euro': tracking.savingsEuro,
      'Lessons Learned or Best Practice': tracking.lessonsLearned,
      Jira: tracking.jiraTicket,
      Comments: tracking.comments,
    },
  ];

  const cftHeaders = ['Department', 'Member Name(s)', 'Role'];
  const cftRows = charter.cftTeam.map((m) => ({
    Department: m.department,
    'Member Name(s)': m.memberNames,
    Role: m.role || 'Core Member',
  }));

  return [
    {
      name: SIMPLE_TEMPLATE_SHEETS.CHARTER,
      ws: createSheetFromRecords(charterRows, charterHeaders),
    },
    {
      name: SIMPLE_TEMPLATE_SHEETS.CFT_TEAM,
      ws: createSheetFromRecords(cftRows, cftHeaders),
    },
  ];
}

function buildStep2Sheets(map: ValueStreamMap): Array<{ name: string; ws: XLSX.WorkSheet }> {
  const headers = [
    'Value Stream Title',
    'Organization',
    'Product Family',
    'State Type',
    'Customer Name',
    'Daily Demand (Units/Day)',
    'Shifts per Day',
    'Hours per Shift',
    'Breaks per Shift',
    'Break Duration (Min)',
  ];
  const rows = [
    {
      'Value Stream Title': map.title,
      Organization: map.organization,
      'Product Family': map.productFamily,
      'State Type': map.stateType,
      'Customer Name': map.demand.customerName,
      'Daily Demand (Units/Day)': map.demand.dailyDemandUnits,
      'Shifts per Day': map.demand.shiftsPerDay,
      'Hours per Shift': map.demand.hoursPerShift,
      'Breaks per Shift': map.demand.breaksCount,
      'Break Duration (Min)': map.demand.breakMinutesEach,
    },
  ];

  return [
    {
      name: SIMPLE_TEMPLATE_SHEETS.DEMAND,
      ws: createSheetFromRecords(rows, headers),
    },
  ];
}

function buildStep3Sheets(map: ValueStreamMap): Array<{ name: string; ws: XLSX.WorkSheet }> {
  const headers = [
    'Step Order',
    'Process Name',
    'Cycle Time (sec)',
    'Changeover (sec)',
    'Uptime (%)',
    'Quality Rate (%)',
    'Operators',
    'WIP After Step (Units)',
    'Flow Mode',
  ];

  const sorted = [...map.processes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const rows = sorted.map((p, idx) => {
    const buf = map.buffers.find((b) => b.afterProcessId === p.id);
    const isLast = idx === sorted.length - 1;
    return {
      'Step Order': p.order ?? idx + 1,
      'Process Name': p.name,
      'Cycle Time (sec)': p.cycleTimeSeconds,
      'Changeover (sec)': p.changeoverSeconds,
      'Uptime (%)': p.uptimePercent,
      'Quality Rate (%)': p.qualityPercent,
      Operators: p.operatorsCount,
      'WIP After Step (Units)': isLast && !buf ? '' : buf?.wipQuantity ?? 0,
      'Flow Mode': isLast && !buf ? '' : buf?.flowType ?? 'push',
    };
  });

  return [
    {
      name: SIMPLE_TEMPLATE_SHEETS.PROCESSES,
      ws: createSheetFromRecords(rows, headers),
    },
  ];
}

function buildStep4Sheets(
  map: ValueStreamMap,
  includeInterProcessWip: boolean
): Array<{ name: string; ws: XLSX.WorkSheet }> {
  const { vendors, rawMaterials } = getNormalizedSupplyChain(map.supplier);

  const vendorHeaders = [
    'Vendor Name',
    'Order Wait (Days)',
    'Transit Time (Days)',
    'Transport Mode',
  ];
  const vendorRows = vendors.map((v) => ({
    'Vendor Name': v.vendorName,
    'Order Wait (Days)': v.procurementWaitingDays,
    'Transit Time (Days)': v.deliveryLeadTimeDays,
    'Transport Mode': v.transportMode,
  }));

  const rmHeaders = ['Material Name', 'Vendor Name', 'Warehouse Stock (Units)', 'Unit of Measure', 'BOM Qty'];
  const rmRows = rawMaterials.map((rm) => ({
    'Material Name': rm.materialName,
    'Vendor Name': rm.vendorName || vendors[0]?.vendorName || '',
    'Warehouse Stock (Units)': rm.stockUnits,
    'Unit of Measure': rm.unitOfMeasure || 'pcs',
    'BOM Qty': rm.bomQuantity ?? 1,
  }));

  const outboundHeaders = ['Finished Goods Holding (Days)', 'Shipping Frequency'];
  const outboundRows = [
    {
      'Finished Goods Holding (Days)': map.demand.shippingHoldingDays,
      'Shipping Frequency': map.demand.shippingFrequency || 'Daily',
    },
  ];

  const sheets: Array<{ name: string; ws: XLSX.WorkSheet }> = [
    {
      name: SIMPLE_TEMPLATE_SHEETS.VENDORS,
      ws: createSheetFromRecords(vendorRows, vendorHeaders),
    },
    {
      name: SIMPLE_TEMPLATE_SHEETS.RAW_MATERIALS,
      ws: createSheetFromRecords(rmRows, rmHeaders),
    },
    {
      name: SIMPLE_TEMPLATE_SHEETS.OUTBOUND,
      ws: createSheetFromRecords(outboundRows, outboundHeaders),
    },
  ];

  if (includeInterProcessWip && map.processes.length > 1) {
    const wipHeaders = ['After Process Step', 'WIP Units', 'Flow Mode'];
    const wipRows = map.processes.slice(0, -1).map((proc) => {
      const buf = map.buffers.find((b) => b.afterProcessId === proc.id);
      return {
        'After Process Step': proc.name,
        'WIP Units': buf?.wipQuantity ?? 0,
        'Flow Mode': buf?.flowType ?? 'push',
      };
    });
    sheets.push({
      name: SIMPLE_TEMPLATE_SHEETS.WIP_BUFFERS,
      ws: createSheetFromRecords(wipRows, wipHeaders),
    });
  }

  return sheets;
}

function buildStep5Sheets(map: ValueStreamMap): Array<{ name: string; ws: XLSX.WorkSheet }> {
  const headers = [
    'Control Department',
    'Order Input Channel',
    'Floor Distribution Method',
    'Schedule Cadence',
  ];
  const rows = [
    {
      'Control Department': map.informationFlow.controlDepartment,
      'Order Input Channel': map.informationFlow.orderReceptionChannel,
      'Floor Distribution Method': map.informationFlow.scheduleDistribution,
      'Schedule Cadence': map.informationFlow.scheduleFrequency,
    },
  ];

  return [
    {
      name: SIMPLE_TEMPLATE_SHEETS.INFO_FLOW,
      ws: createSheetFromRecords(rows, headers),
    },
  ];
}

function buildSimpleCompleteWorkbook(map: ValueStreamMap): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: `${map.title} - VSM Input Data`,
    Subject: 'Value Stream Mapping Simple Input Template',
    Author: 'VSM Studio',
    CreatedDate: new Date(),
  };

  const allSheets = [
    ...buildStep2Sheets(map),
    ...buildStep3Sheets(map),
    ...buildStep4Sheets(map, false),
    ...buildStep5Sheets(map),
    ...buildStep1Sheets(map),
  ];

  allSheets.forEach(({ name, ws }) => {
    XLSX.utils.book_append_sheet(wb, ws, name);
  });

  return wb;
}

function createTemplateSampleMap(prefill?: {
  title?: string;
  organization?: string;
  productFamily?: string;
  stateType?: 'current' | 'future';
}): ValueStreamMap {
  const now = new Date().toISOString();
  const title = prefill?.title?.trim() || 'New Value Stream Project';
  const organization = prefill?.organization?.trim() || 'Plant A - Operations';
  const productFamily = prefill?.productFamily?.trim() || 'Standard Product Family';
  const stateType = prefill?.stateType || 'current';

  return {
    id: 'vsm-new-project-template',
    title,
    organization,
    productFamily,
    author: 'Operations Team',
    version: 1,
    stateType,
    createdAt: now,
    updatedAt: now,
    demand: {
      customerName: 'Regional Distribution Center',
      dailyDemandUnits: 200,
      shiftsPerDay: 1,
      hoursPerShift: 8,
      breaksCount: 2,
      breakMinutesEach: 15,
      shippingFrequency: 'Daily',
      shippingHoldingDays: 2,
      isCustomOrder: false,
    },
    supplier: {
      supplierName: 'Steel & Components Co.',
      procurementWaitingDays: 2,
      deliveryLeadTimeDays: 5,
      transportMode: 'truck',
      rawMaterialStockUnits: 1200,
      vendors: [
        {
          id: 'vendor-001',
          vendorName: 'Steel & Components Co.',
          procurementWaitingDays: 2,
          deliveryLeadTimeDays: 5,
          transportMode: 'truck',
        },
        {
          id: 'vendor-002',
          vendorName: 'Precision Fasteners Ltd.',
          procurementWaitingDays: 1,
          deliveryLeadTimeDays: 3,
          transportMode: 'truck',
        },
      ],
      rawMaterials: [
        {
          id: 'rm-001',
          materialName: 'Stamped Housings',
          vendorId: 'vendor-001',
          vendorName: 'Steel & Components Co.',
          stockUnits: 800,
          unitOfMeasure: 'pcs',
        },
        {
          id: 'rm-002',
          materialName: 'Seal & Fastener Kits',
          vendorId: 'vendor-002',
          vendorName: 'Precision Fasteners Ltd.',
          stockUnits: 400,
          unitOfMeasure: 'kits',
        },
      ],
    },
    informationFlow: {
      controlDepartment: 'Production Control',
      orderReceptionChannel: 'Electronic EDI/Web',
      hasDatabaseStorage: true,
      createBuyingList: true,
      preliminaryScheduleDays: 3,
      weeklySchedule: true,
      scheduleDistribution: 'Floor Supervisors',
      scheduleFrequency: 'Weekly',
    },
    processes: [
      {
        id: 'step-001',
        order: 1,
        name: 'Machining',
        type: 'dedicated',
        cycleTimeSeconds: 95,
        changeoverSeconds: 900,
        uptimePercent: 94,
        qualityPercent: 98,
        operatorsCount: 1,
      },
      {
        id: 'step-002',
        order: 2,
        name: 'Sub-Assembly',
        type: 'dedicated',
        cycleTimeSeconds: 145,
        changeoverSeconds: 300,
        uptimePercent: 97,
        qualityPercent: 99,
        operatorsCount: 2,
      },
      {
        id: 'step-003',
        order: 3,
        name: 'Final Test & Pack',
        type: 'dedicated',
        cycleTimeSeconds: 80,
        changeoverSeconds: 120,
        uptimePercent: 99,
        qualityPercent: 99.5,
        operatorsCount: 1,
      },
    ],
    buffers: [
      {
        id: 'buf-001',
        afterProcessId: 'step-001',
        wipQuantity: 450,
        calculatedDays: 2.25,
        flowType: 'push',
      },
      {
        id: 'buf-002',
        afterProcessId: 'step-002',
        wipQuantity: 300,
        calculatedDays: 1.5,
        flowType: 'push',
      },
    ],
    kaizenBursts: [],
    projectCharter: {
      workshopTitle: `VSM Workshop: ${title}`,
      projectDescription: `End-to-end value stream analysis for ${productFamily}.`,
      problemStatement: 'High WIP inventory and production lead time.',
      processOwner: 'Operations Manager',
      expectedBusinessResults: 'Reduce lead time and improve flow efficiency.',
      disclaimerOrg: organization,
      cftTeam: [
        {
          id: 'cft-001',
          department: 'Production',
          memberNames: 'Production Lead',
          role: 'Team Lead',
        },
        {
          id: 'cft-002',
          department: 'QA',
          memberNames: 'Quality Lead',
          role: 'Core Member',
        },
        {
          id: 'cft-003',
          department: 'Logistic',
          memberNames: 'Supply Chain Lead',
          role: 'Core Member',
        },
      ],
    },
  };
}

export function downloadExcelTemplate(prefill?: {
  title?: string;
  organization?: string;
  productFamily?: string;
  stateType?: 'current' | 'future';
}): void {
  const sampleMap = createTemplateSampleMap(prefill);
  const wb = buildSimpleCompleteWorkbook(sampleMap);
  downloadWorkbookObject(wb, 'Product_VSM_Template.xlsx');
}

export function downloadWizardStepTemplate(
  step: WizardStepNumber,
  currentMap: ValueStreamMap
): void {
  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: `${currentMap.title} - Step ${step} Input Template`,
    Subject: `VSM Data Input Step ${step}`,
    Author: 'VSM Studio',
    CreatedDate: new Date(),
  };

  let sheets: Array<{ name: string; ws: XLSX.WorkSheet }> = [];
  let filename = `VSM_Step${step}_Template.xlsx`;

  if (step === 1) {
    sheets = buildStep1Sheets(currentMap);
    filename = 'VSM_Step1_Charter_Team_Template.xlsx';
  } else if (step === 2) {
    sheets = buildStep2Sheets(currentMap);
    filename = 'VSM_Step2_Customer_Demand_Template.xlsx';
  } else if (step === 3) {
    sheets = buildStep3Sheets(currentMap);
    filename = 'VSM_Step3_Process_Steps_Template.xlsx';
  } else if (step === 4) {
    sheets = buildStep4Sheets(currentMap, true);
    filename = 'VSM_Step4_Vendors_Materials_WIP_Template.xlsx';
  } else if (step === 5) {
    sheets = buildStep5Sheets(currentMap);
    filename = 'VSM_Step5_Information_Flow_Template.xlsx';
  }

  sheets.forEach(({ name, ws }) => {
    XLSX.utils.book_append_sheet(wb, ws, name);
  });
  downloadWorkbookObject(wb, filename);
}

// ============================================================================
// Simple Complete & Per-Step Parsers (Calculate everything inside software)
// ============================================================================

function applySimpleStep1(
  wb: XLSX.WorkBook,
  target: ValueStreamMap
): { matched: boolean; details: string[] } {
  const charterRows = readSheetRecords(wb, [SIMPLE_TEMPLATE_SHEETS.CHARTER, 'Charter']);
  const cftRows = readSheetRecords(wb, [SIMPLE_TEMPLATE_SHEETS.CFT_TEAM, 'CFT Team']);

  if (charterRows.length === 0 && cftRows.length === 0) {
    return { matched: false, details: [] };
  }

  const currentCharter = getNormalizedProjectCharter(target);
  const details: string[] = [];

  if (charterRows.length > 0) {
    const r = charterRows[0];
    const workshopTitle = toStr(getRowField(r, ['Workshop Title', 'workshop_title']));
    const processOwner = toStr(getRowField(r, ['Process Owner', 'process_owner']));
    const legalEntity = toStr(
      getRowField(r, ['Organization / Legal Entity', 'Legal Entity', 'Organization', 'disclaimer_org'])
    );
    const projectDesc = toStr(getRowField(r, ['Project Description', 'project_description']));
    const problemStmt = toStr(getRowField(r, ['Problem Statement', 'problem_statement']));
    const expectedResults = toStr(
      getRowField(r, ['Expected Business Results', 'expected_business_results'])
    );
    const projectTitle = toStr(getRowField(r, ['Project Title', 'Value Stream Title', 'title']));

    if (projectTitle) target.title = projectTitle;
    if (legalEntity) target.organization = legalEntity;

    target.projectCharter = {
      ...currentCharter,
      workshopTitle: workshopTitle || currentCharter.workshopTitle,
      processOwner: processOwner || currentCharter.processOwner,
      disclaimerOrg: legalEntity || currentCharter.disclaimerOrg,
      projectDescription: projectDesc || currentCharter.projectDescription,
      problemStatement: problemStmt || currentCharter.problemStatement,
      expectedBusinessResults: expectedResults || currentCharter.expectedBusinessResults,
    };

    const currentTracking = getNormalizedTracking(target);
    const vsmType = toStr(getRowField(r, ['VSM Type', 'Type', 'vsm_type']));
    const dept = toStr(getRowField(r, ['Department', 'department']));
    const leader = toStr(getRowField(r, ['Project Leader', 'project_leader']));
    const champion = toStr(getRowField(r, ['Champion', 'champion']));
    const ownerEmail = toStr(
      getRowField(r, ['Process Owner Email', 'Owner Email', 'process_owner_email'])
    );
    const procChangeRaw = toStr(getRowField(r, ['Process Change', 'process_change']));
    const revDate = toStr(getRowField(r, ['Creation / Review Date', 'Review Date', 'review_date']));
    const nextRevDate = toStr(getRowField(r, ['Next Review Date', 'next_review_date']));
    const calcSav = toStr(
      getRowField(r, ['Calculated Savings (if Appl.)', 'Calculated Savings', 'calculated_savings_text'])
    );
    const euroRaw = getRowField(r, ['Savings in Euro', 'Savings (EUR)', 'savings_euro']);
    const lessons = toStr(
      getRowField(r, ['Lessons Learned or Best Practice', 'Lessons Learned', 'lessons_learned'])
    );
    const jira = toStr(getRowField(r, ['Jira', 'Jira Ticket', 'jira_ticket']));
    const comments = toStr(getRowField(r, ['Comments', 'tracking_comments']));
    const parseStepStage = (
      rawVal: unknown,
      fallback: VsmStageStatus | undefined
    ): VsmStageStatus | undefined => {
      const s = toStr(rawVal).toLowerCase().trim();
      if (!s) return fallback;
      if (s === 'auto') return undefined;
      if (s === 'done' || s === 'completed' || s === 'complete' || s === 'green') return 'done';
      if (s === 'in_progress' || s === 'in progress' || s === 'active' || s === 'amber') {
        return 'in_progress';
      }
      if (s === 'pending' || s === 'not started' || s === 'draft' || s === 'none') {
        return 'pending';
      }
      return fallback;
    };

    const nextTracking: VsmGovernanceTracking = {
      ...currentTracking,
      vsmType: vsmType || currentTracking.vsmType,
      department: dept || currentTracking.department,
      projectLeader: leader || processOwner || currentTracking.projectLeader,
      champion: champion || currentTracking.champion,
      processOwnerEmail: ownerEmail || currentTracking.processOwnerEmail,
      currentStage: parseStepStage(
        getRowField(r, ['Current Stage (C)', 'Current Stage', 'current_stage']),
        currentTracking.currentStage
      ),
      futureStage: parseStepStage(
        getRowField(r, ['Future Stage (F)', 'Future Stage', 'future_stage']),
        currentTracking.futureStage
      ),
      analysisStage: parseStepStage(
        getRowField(r, ['Analysis Stage (A)', 'Analysis Stage', 'analysis_stage']),
        currentTracking.analysisStage
      ),
      processChange: procChangeRaw
        ? matchEnum(procChangeRaw, ['Yes', 'No', 'New'] as const, currentTracking.processChange)
        : currentTracking.processChange,
      reviewDate: revDate || currentTracking.reviewDate,
      nextReviewDate: nextRevDate || currentTracking.nextReviewDate,
      calculatedSavingsText: calcSav || currentTracking.calculatedSavingsText,
      savingsEuro:
        euroRaw !== '' ? Math.max(0, toNumber(euroRaw, currentTracking.savingsEuro)) : currentTracking.savingsEuro,
      lessonsLearned: lessons || currentTracking.lessonsLearned,
      jiraTicket: jira || currentTracking.jiraTicket,
      comments: comments || currentTracking.comments,
    };
    TRACKER_CFT_DEPARTMENTS.forEach((d) => {
      const val = getRowField(r, [d.label, d.key]);
      if (val !== '') {
        nextTracking.cftInvolvement[d.key] = toBool(val, nextTracking.cftInvolvement[d.key]);
      }
    });
    target.tracking = nextTracking;

    details.push('Project Charter');
  }

  const validCft = cftRows.filter(
    (c) =>
      toStr(getRowField(c, ['Department', 'department', 'Function'])) ||
      toStr(getRowField(c, ['Member Name(s)', 'Member Names', 'member_names', 'Members']))
  );

  if (validCft.length > 0) {
    const cftTeam: CftTeamMember[] = validCft.map((c, idx) => ({
      id: `${target.id}-cft-${Date.now()}-${idx + 1}`,
      department: toStr(
        getRowField(c, ['Department', 'department', 'Function']),
        `Function ${idx + 1}`
      ),
      memberNames: toStr(
        getRowField(c, ['Member Name(s)', 'Member Names', 'member_names', 'Members'])
      ),
      role: toStr(getRowField(c, ['Role', 'CFT Role', 'role']), 'Core Member'),
    }));

    target.projectCharter = {
      ...(target.projectCharter || getNormalizedProjectCharter(target)),
      cftTeam,
    };
    details.push(`${cftTeam.length} CFT Team member(s)`);
  }

  return { matched: details.length > 0, details };
}

function applySimpleStep2(
  wb: XLSX.WorkBook,
  target: ValueStreamMap
): { matched: boolean; details: string[] } {
  const demandRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.DEMAND,
    'Demand',
    EXCEL_SHEETS.MAPS,
  ]);
  if (demandRows.length === 0) return { matched: false, details: [] };

  const r = demandRows[0];
  const title = toStr(getRowField(r, ['Value Stream Title', 'Project Title', 'title']));
  const org = toStr(getRowField(r, ['Organization', 'Plant', 'organization']));
  const productFamily = toStr(
    getRowField(r, ['Product Family', 'Product Line', 'product_family'])
  );
  const stateRaw = toStr(getRowField(r, ['State Type', 'State', 'state_type'])).toLowerCase();
  const customerName = toStr(
    getRowField(r, ['Customer Name', 'Customer', 'customer_name'])
  );

  if (title) target.title = title;
  if (org) target.organization = org;
  if (productFamily) target.productFamily = productFamily;
  if (stateRaw === 'future' || stateRaw === 'current') {
    target.stateType = stateRaw;
  }

  const dailyDemandRaw = getRowField(r, [
    'Daily Demand (Units/Day)',
    'Daily Demand',
    'daily_demand_units',
  ]);
  const shiftsRaw = getRowField(r, ['Shifts per Day', 'Shifts', 'shifts_per_day']);
  const hoursRaw = getRowField(r, ['Hours per Shift', 'Hours/Shift', 'hours_per_shift']);
  const breaksRaw = getRowField(r, ['Breaks per Shift', 'Breaks', 'breaks_count']);
  const breakMinRaw = getRowField(r, [
    'Break Duration (Min)',
    'Break Minutes',
    'break_minutes_each',
  ]);

  target.demand = {
    ...target.demand,
    customerName: customerName || target.demand.customerName,
    dailyDemandUnits:
      dailyDemandRaw !== ''
        ? Math.max(1, toNumber(dailyDemandRaw, target.demand.dailyDemandUnits))
        : target.demand.dailyDemandUnits,
    shiftsPerDay:
      shiftsRaw !== ''
        ? Math.max(1, toNumber(shiftsRaw, target.demand.shiftsPerDay))
        : target.demand.shiftsPerDay,
    hoursPerShift:
      hoursRaw !== ''
        ? Math.max(1, toNumber(hoursRaw, target.demand.hoursPerShift))
        : target.demand.hoursPerShift,
    breaksCount:
      breaksRaw !== ''
        ? Math.max(0, toNumber(breaksRaw, target.demand.breaksCount))
        : target.demand.breaksCount,
    breakMinutesEach:
      breakMinRaw !== ''
        ? Math.max(0, toNumber(breakMinRaw, target.demand.breakMinutesEach))
        : target.demand.breakMinutesEach,
  };

  // Re-calculate buffer wait days using updated daily demand
  const dailyDemand = Math.max(1, target.demand.dailyDemandUnits);
  target.buffers = target.buffers.map((b) => ({
    ...b,
    calculatedDays: Number(((b.wipQuantity || 0) / dailyDemand).toFixed(2)),
  }));

  return {
    matched: true,
    details: [`Customer Demand (${target.demand.dailyDemandUnits} units/day)`],
  };
}

function applySimpleStep3(
  wb: XLSX.WorkBook,
  target: ValueStreamMap
): { matched: boolean; details: string[] } {
  const procRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.PROCESSES,
    EXCEL_SHEETS.PROCESSES,
    'Processes',
  ]);
  const validRows = procRows.filter(
    (r) =>
      toStr(getRowField(r, ['Process Name', 'Name', 'name', 'Station'])) ||
      getRowField(r, ['Cycle Time (sec)', 'Cycle Time', 'cycle_time_sec']) !== ''
  );

  if (validRows.length === 0) return { matched: false, details: [] };

  const stamp = Date.now();
  const dailyDemand = Math.max(1, target.demand.dailyDemandUnits);

  const paired = validRows
    .map((r, idx) => {
      const orderVal = toNumber(
        getRowField(r, ['Step Order', 'Order', 'order']),
        idx + 1
      );
      const procId = `${target.id}-step-${stamp}-${idx + 1}`;
      const proc: ProcessStep = {
        id: procId,
        order: orderVal,
        name: toStr(
          getRowField(r, ['Process Name', 'Name', 'name', 'Station']),
          `Process Step ${idx + 1}`
        ),
        type: 'dedicated',
        cycleTimeSeconds: Math.max(
          0,
          toNumber(getRowField(r, ['Cycle Time (sec)', 'Cycle Time', 'cycle_time_sec']), 60)
        ),
        changeoverSeconds: Math.max(
          0,
          toNumber(
            getRowField(r, ['Changeover (sec)', 'Changeover', 'changeover_sec']),
            0
          )
        ),
        uptimePercent: Math.min(
          100,
          Math.max(
            1,
            toNumber(getRowField(r, ['Uptime (%)', 'Uptime', 'uptime_pct']), 95)
          )
        ),
        qualityPercent: Math.min(
          100,
          Math.max(
            1,
            toNumber(
              getRowField(r, ['Quality Rate (%)', 'Quality Rate', 'Quality (%)', 'quality_pct']),
              98
            )
          )
        ),
        operatorsCount: Math.max(
          0.1,
          toNumber(getRowField(r, ['Operators', 'operators']), 1)
        ),
      };

      const wipRaw = getRowField(r, [
        'WIP After Step (Units)',
        'WIP After Step',
        'WIP Units',
        'WIP',
        'wip_quantity',
      ]);
      const flowRaw = getRowField(r, ['Flow Mode', 'flow_type', 'Flow Type']);

      return { proc, wipRaw, flowRaw };
    })
    .sort((a, b) => a.proc.order - b.proc.order);

  const processes = paired.map((item, idx) => ({
    ...item.proc,
    order: idx + 1,
  }));

  const buffers: InventoryBuffer[] = [];
  paired.slice(0, -1).forEach((item, idx) => {
    const wipQuantity = Math.max(0, toNumber(item.wipRaw, 0));
    buffers.push({
      id: `${target.id}-buf-${stamp}-${idx + 1}`,
      afterProcessId: processes[idx].id,
      wipQuantity,
      calculatedDays: Number((wipQuantity / dailyDemand).toFixed(2)),
      flowType: parseFlowMode(item.flowRaw),
    });
  });

  // Also check if an optional Inventory_Buffers / WIP_Between_Steps sheet was included without inline WIP
  if (
    paired.every((p) => p.wipRaw === '') &&
    readSheetRecords(wb, [EXCEL_SHEETS.BUFFERS, SIMPLE_TEMPLATE_SHEETS.WIP_BUFFERS]).length > 0
  ) {
    const extraBufRows = readSheetRecords(wb, [
      EXCEL_SHEETS.BUFFERS,
      SIMPLE_TEMPLATE_SHEETS.WIP_BUFFERS,
    ]);
    extraBufRows.forEach((b, idx) => {
      if (idx < buffers.length) {
        const wip = Math.max(
          0,
          toNumber(getRowField(b, ['WIP Units', 'wip_quantity', 'WIP']), 0)
        );
        buffers[idx].wipQuantity = wip;
        buffers[idx].calculatedDays = Number((wip / dailyDemand).toFixed(2));
        buffers[idx].flowType = parseFlowMode(
          getRowField(b, ['Flow Mode', 'flow_type'])
        );
      }
    });
  }

  target.processes = processes;
  target.buffers = buffers;

  return {
    matched: true,
    details: [`${processes.length} process step(s)`, `${buffers.length} WIP buffer(s)`],
  };
}

function applySimpleStep4(
  wb: XLSX.WorkBook,
  target: ValueStreamMap
): { matched: boolean; details: string[] } {
  const vendorRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.VENDORS,
    EXCEL_SHEETS.VENDORS,
    'Suppliers',
  ]);
  const rmRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.RAW_MATERIALS,
    EXCEL_SHEETS.RAW_MATERIALS,
    'Raw Materials',
  ]);
  const outboundRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.OUTBOUND,
    'Outbound',
    'Finished Goods',
  ]);
  const wipRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.WIP_BUFFERS,
    'WIP Buffers',
  ]);

  const validVendors = vendorRows.filter((v) =>
    Boolean(toStr(getRowField(v, ['Vendor Name', 'vendor_name', 'Supplier Name', 'Vendor'])))
  );
  const validRm = rmRows.filter((rm) =>
    Boolean(toStr(getRowField(rm, ['Material Name', 'Raw Material Name', 'material_name', 'Material'])))
  );

  if (
    validVendors.length === 0 &&
    validRm.length === 0 &&
    outboundRows.length === 0 &&
    wipRows.length === 0
  ) {
    return { matched: false, details: [] };
  }

  const stamp = Date.now();
  const details: string[] = [];
  const existingSupply = getNormalizedSupplyChain(target.supplier);

  let nextVendors = existingSupply.vendors;
  if (validVendors.length > 0) {
    nextVendors = validVendors.map((v, idx) => ({
      id: `${target.id}-vendor-${stamp}-${idx + 1}`,
      vendorName: toStr(
        getRowField(v, ['Vendor Name', 'vendor_name', 'Supplier Name', 'Vendor']),
        `Vendor ${idx + 1}`
      ),
      procurementWaitingDays: Math.max(
        0,
        toNumber(
          getRowField(v, ['Order Wait (Days)', 'Order Wait', 'procurement_wait_days']),
          0
        )
      ),
      deliveryLeadTimeDays: Math.max(
        0,
        toNumber(
          getRowField(v, ['Transit Time (Days)', 'Transit Time', 'delivery_lead_time_days']),
          0
        )
      ),
      transportMode: parseTransportMode(
        getRowField(v, ['Transport Mode', 'transport_mode', 'Transport'])
      ),
    }));
    details.push(`${nextVendors.length} vendor(s)`);
  }

  let nextMaterials = existingSupply.rawMaterials;
  if (validRm.length > 0) {
    nextMaterials = validRm.map((rm, idx) => {
      const vName = toStr(
        getRowField(rm, ['Vendor Name', 'Supplier Name', 'vendor_name', 'Vendor'])
      );
      const matchedVendor =
        nextVendors.find((v) => v.vendorName.toLowerCase() === vName.toLowerCase()) ||
        nextVendors[0];
      return {
        id: `${target.id}-rm-${stamp}-${idx + 1}`,
        materialName: toStr(
          getRowField(rm, ['Material Name', 'Raw Material Name', 'material_name', 'Material']),
          `Raw Material ${idx + 1}`
        ),
        vendorId: matchedVendor?.id,
        vendorName: matchedVendor?.vendorName || vName || undefined,
        stockUnits: Math.max(
          0,
          toNumber(
            getRowField(rm, ['Warehouse Stock (Units)', 'Warehouse Stock', 'Stock Units', 'stock_units']),
            0
          )
        ),
        unitOfMeasure: toStr(
          getRowField(rm, ['Unit of Measure', 'Unit', 'unit_of_measure']),
          'pcs'
        ),
        bomQuantity: Math.max(
          0.001,
          toNumber(
            getRowField(rm, ['BOM Qty', 'BOM Quantity', 'Usage per Unit', 'bom_quantity']),
            1
          )
        ),
      };
    });
    details.push(`${nextMaterials.length} raw material(s)`);
  }

  target.supplier = syncSupplierSummary({
    ...target.supplier,
    vendors: nextVendors,
    rawMaterials: nextMaterials,
  });

  if (outboundRows.length > 0) {
    const o = outboundRows[0];
    const fgDaysRaw = getRowField(o, [
      'Finished Goods Holding (Days)',
      'FG Holding (Days)',
      'Holding Days',
      'shipping_holding_days',
    ]);
    const shipFreq = toStr(
      getRowField(o, ['Shipping Frequency', 'shipping_frequency'])
    );
    if (fgDaysRaw !== '') {
      target.demand.shippingHoldingDays = Math.max(
        0,
        toNumber(fgDaysRaw, target.demand.shippingHoldingDays)
      );
    }
    if (shipFreq) {
      target.demand.shippingFrequency = shipFreq;
    }
    details.push(`FG holding (${target.demand.shippingHoldingDays}d)`);
  }

  if (wipRows.length > 0 && target.processes.length > 1) {
    const dailyDemand = Math.max(1, target.demand.dailyDemandUnits);
    const updatedBuffers = [...target.buffers];
    let updatedWipCount = 0;

    wipRows.forEach((row, idx) => {
      const afterLabel = toStr(
        getRowField(row, ['After Process Step', 'Process Name', 'after_process_id'])
      );
      const matchedProc =
        target.processes.find(
          (p) => p.name.toLowerCase() === afterLabel.toLowerCase()
        ) || target.processes[idx];

      if (!matchedProc || matchedProc.id === target.processes[target.processes.length - 1].id) {
        return;
      }

      const wip = Math.max(
        0,
        toNumber(getRowField(row, ['WIP Units', 'WIP Inventory', 'wip_quantity']), 0)
      );
      const flowType = parseFlowMode(getRowField(row, ['Flow Mode', 'flow_type']));
      const existingIdx = updatedBuffers.findIndex(
        (b) => b.afterProcessId === matchedProc.id
      );
      if (existingIdx >= 0) {
        updatedBuffers[existingIdx] = {
          ...updatedBuffers[existingIdx],
          wipQuantity: wip,
          calculatedDays: Number((wip / dailyDemand).toFixed(2)),
          flowType,
        };
      } else {
        updatedBuffers.push({
          id: `${target.id}-buf-${stamp}-${idx + 1}`,
          afterProcessId: matchedProc.id,
          wipQuantity: wip,
          calculatedDays: Number((wip / dailyDemand).toFixed(2)),
          flowType,
        });
      }
      updatedWipCount += 1;
    });

    if (updatedWipCount > 0) {
      target.buffers = updatedBuffers;
      details.push(`${updatedWipCount} WIP level(s)`);
    }
  }

  return { matched: details.length > 0, details };
}

function applySimpleStep5(
  wb: XLSX.WorkBook,
  target: ValueStreamMap
): { matched: boolean; details: string[] } {
  const infoRows = readSheetRecords(wb, [
    SIMPLE_TEMPLATE_SHEETS.INFO_FLOW,
    'Info Flow',
    EXCEL_SHEETS.MAPS,
  ]);
  if (infoRows.length === 0) return { matched: false, details: [] };

  const r = infoRows[0];
  const controlDept = toStr(
    getRowField(r, ['Control Department', 'Control Dept', 'control_department'])
  );
  const orderChannel = getRowField(r, [
    'Order Input Channel',
    'Order Reception Channel',
    'order_reception_channel',
  ]);
  const distMethod = getRowField(r, [
    'Floor Distribution Method',
    'Schedule Distribution',
    'schedule_distribution',
  ]);
  const cadence = getRowField(r, [
    'Schedule Cadence',
    'Schedule Frequency',
    'schedule_frequency',
  ]);

  if (!controlDept && !orderChannel && !distMethod && !cadence) {
    return { matched: false, details: [] };
  }

  target.informationFlow = {
    ...target.informationFlow,
    controlDepartment: controlDept || target.informationFlow.controlDepartment,
    orderReceptionChannel:
      orderChannel !== ''
        ? parseOrderChannel(orderChannel)
        : target.informationFlow.orderReceptionChannel,
    scheduleDistribution:
      distMethod !== ''
        ? parseScheduleDist(distMethod)
        : target.informationFlow.scheduleDistribution,
    scheduleFrequency:
      cadence !== ''
        ? parseScheduleFreq(cadence)
        : target.informationFlow.scheduleFrequency,
  };

  return { matched: true, details: ['Information Flow'] };
}

function parseSimpleCompleteTemplateWorkbook(
  wb: XLSX.WorkBook,
  options?: ParseExcelOptions
): ExcelImportResult | null {
  const knownSimpleSheets = Object.values(SIMPLE_TEMPLATE_SHEETS);
  const hasAnySimpleSheet = knownSimpleSheets.some((name) =>
    Boolean(findSheetByNames(wb, [name]))
  );
  if (!hasAnySimpleSheet) {
    return null;
  }

  const warnings: string[] = [];
  const map = createTemplateSampleMap();
  const stamp = Date.now();
  map.id = options?.generateFreshIds ? `vsm-excel-${stamp}` : `vsm-excel-${stamp}`;
  map.processes = [];
  map.buffers = [];
  map.supplier = syncSupplierSummary({
    supplierName: 'Primary Supplier',
    procurementWaitingDays: 2,
    deliveryLeadTimeDays: 5,
    transportMode: 'truck',
    rawMaterialStockUnits: 0,
  });

  const s2 = applySimpleStep2(wb, map);
  const s3 = applySimpleStep3(wb, map);
  const s4 = applySimpleStep4(wb, map);
  const s5 = applySimpleStep5(wb, map);
  const s1 = applySimpleStep1(wb, map);

  if (!s2.matched) {
    warnings.push('Customer_Demand sheet was empty or missing; default demand values were applied.');
  }
  if (!s3.matched || map.processes.length === 0) {
    warnings.push('Process_Steps sheet had no rows; created 1 default station.');
    map.processes = [
      {
        id: `${map.id}-step-1`,
        order: 1,
        name: 'Main Process',
        type: 'dedicated',
        cycleTimeSeconds: 60,
        changeoverSeconds: 30,
        uptimePercent: 95,
        qualityPercent: 98,
        operatorsCount: 1,
      },
    ];
  }
  if (!s4.matched) {
    warnings.push('Vendors / Raw_Materials sheets were empty; default supplier values kept.');
  }
  if (!s5.matched) {
    // Keep default information flow silently
  }
  if (!s1.matched) {
    map.projectCharter = getNormalizedProjectCharter(map);
  }

  calculateVsmMetrics(map);

  return {
    success: true,
    maps: [map],
    warnings,
  };
}

export async function readWizardStepFromExcelFile(
  file: File,
  step: WizardStepNumber,
  baseMap: ValueStreamMap
): Promise<StepExcelImportResult> {
  const warnings: string[] = [];
  try {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const nextMap: ValueStreamMap = JSON.parse(JSON.stringify(baseMap));

    // Also support full VSM_Database.xlsx if user uploads one into a step
    if (wb.Sheets[EXCEL_SHEETS.MAPS]) {
      const full = parseExcelWorkbook(buffer);
      if (full.success && full.maps.length > 0) {
        const imported = full.maps[0];
        if (step === 1) {
          nextMap.projectCharter = getNormalizedProjectCharter(imported);
          calculateVsmMetrics(nextMap);
          return {
            success: true,
            updatedMap: nextMap,
            summary: `Loaded Project Charter & ${nextMap.projectCharter.cftTeam.length} CFT Team member(s) from "${file.name}".`,
            warnings: full.warnings,
          };
        }
        if (step === 2) {
          nextMap.title = imported.title;
          nextMap.productFamily = imported.productFamily;
          nextMap.demand = { ...nextMap.demand, ...imported.demand };
          calculateVsmMetrics(nextMap);
          return {
            success: true,
            updatedMap: nextMap,
            summary: `Loaded Customer Demand (${nextMap.demand.dailyDemandUnits} units/day) from "${file.name}".`,
            warnings: full.warnings,
          };
        }
        if (step === 3) {
          nextMap.processes = imported.processes;
          nextMap.buffers = imported.buffers;
          calculateVsmMetrics(nextMap);
          return {
            success: true,
            updatedMap: nextMap,
            summary: `Loaded ${nextMap.processes.length} process step(s) & ${nextMap.buffers.length} WIP buffer(s) from "${file.name}".`,
            warnings: full.warnings,
          };
        }
        if (step === 4) {
          nextMap.supplier = syncSupplierSummary(imported.supplier);
          nextMap.demand.shippingHoldingDays = imported.demand.shippingHoldingDays;
          calculateVsmMetrics(nextMap);
          return {
            success: true,
            updatedMap: nextMap,
            summary: `Loaded supply chain & outbound holding (${nextMap.demand.shippingHoldingDays}d) from "${file.name}".`,
            warnings: full.warnings,
          };
        }
        if (step === 5) {
          nextMap.informationFlow = imported.informationFlow;
          calculateVsmMetrics(nextMap);
          return {
            success: true,
            updatedMap: nextMap,
            summary: `Loaded Information Flow from "${file.name}".`,
            warnings: full.warnings,
          };
        }
      }
    }

    let result: { matched: boolean; details: string[] } = { matched: false, details: [] };
    let expectedTabs = '';

    if (step === 1) {
      expectedTabs = `${SIMPLE_TEMPLATE_SHEETS.CHARTER} / ${SIMPLE_TEMPLATE_SHEETS.CFT_TEAM}`;
      result = applySimpleStep1(wb, nextMap);
    } else if (step === 2) {
      expectedTabs = SIMPLE_TEMPLATE_SHEETS.DEMAND;
      result = applySimpleStep2(wb, nextMap);
    } else if (step === 3) {
      expectedTabs = SIMPLE_TEMPLATE_SHEETS.PROCESSES;
      result = applySimpleStep3(wb, nextMap);
    } else if (step === 4) {
      expectedTabs = `${SIMPLE_TEMPLATE_SHEETS.VENDORS} / ${SIMPLE_TEMPLATE_SHEETS.RAW_MATERIALS} / ${SIMPLE_TEMPLATE_SHEETS.OUTBOUND}`;
      result = applySimpleStep4(wb, nextMap);
    } else if (step === 5) {
      expectedTabs = SIMPLE_TEMPLATE_SHEETS.INFO_FLOW;
      result = applySimpleStep5(wb, nextMap);
    }

    if (!result.matched) {
      return {
        success: false,
        warnings,
        error: `No Step ${step} data found in "${file.name}". Please use the Step ${step} Excel Template (${expectedTabs}).`,
      };
    }

    nextMap.updatedAt = new Date().toISOString();
    calculateVsmMetrics(nextMap);

    return {
      success: true,
      updatedMap: nextMap,
      summary: `Loaded ${result.details.join(' & ')} from "${file.name}". All calculations refreshed automatically.`,
      warnings,
    };
  } catch (err: unknown) {
    return {
      success: false,
      warnings,
      error: (err as Error)?.message || `Failed to parse Step ${step} Excel file.`,
    };
  }
}

// ============================================================================
// Direct Local File System Access API (Two-Way Local .xlsx Sync on PC)
// ============================================================================

export function isFileSystemAccessAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof window.showOpenFilePicker === 'function' &&
    typeof window.showSaveFilePicker === 'function'
  );
}

export async function openLocalExcelHandle(): Promise<
  | { status: 'ok'; handle: FileSystemFileHandleLike; file: File }
  | { status: 'cancelled' }
  | { status: 'fallback'; reason: string }
> {
  if (!isFileSystemAccessAvailable() || !window.showOpenFilePicker) {
    return {
      status: 'fallback',
      reason: 'Direct local file binding requires Chrome or Edge running locally (not inside a restricted iframe).',
    };
  }

  try {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Excel Database Workbook (.xlsx)',
          accept: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          },
        },
      ],
    });
    const file = await handle.getFile();
    return { status: 'ok', handle, file };
  } catch (err: unknown) {
    const e = err as DOMException;
    if (e?.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return {
      status: 'fallback',
      reason: e?.message || 'Browser blocked direct file picker in this context.',
    };
  }
}

export async function createLocalExcelHandle(
  suggestedName = 'VSM_Database.xlsx'
): Promise<
  | { status: 'ok'; handle: FileSystemFileHandleLike }
  | { status: 'cancelled' }
  | { status: 'fallback'; reason: string }
> {
  if (!isFileSystemAccessAvailable() || !window.showSaveFilePicker) {
    return {
      status: 'fallback',
      reason: 'Direct local file saving requires Chrome or Edge running locally.',
    };
  }

  try {
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: 'Excel Database Workbook (.xlsx)',
          accept: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          },
        },
      ],
    });
    return { status: 'ok', handle };
  } catch (err: unknown) {
    const e = err as DOMException;
    if (e?.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return {
      status: 'fallback',
      reason: e?.message || 'Browser blocked direct save picker in this context.',
    };
  }
}

export async function verifyHandlePermission(
  handle: FileSystemFileHandleLike,
  readWrite: boolean
): Promise<boolean> {
  const opts = { mode: readWrite ? ('readwrite' as const) : ('read' as const) };
  if (handle.queryPermission) {
    const current = await handle.queryPermission(opts);
    if (current === 'granted') return true;
  }
  if (handle.requestPermission) {
    const requested = await handle.requestPermission(opts);
    return requested === 'granted';
  }
  return true;
}

export async function writeMapsToExcelHandle(
  handle: FileSystemFileHandleLike,
  maps: ValueStreamMap[]
): Promise<void> {
  const bytes = exportMapsToExcelBytes(maps);
  const writable = await handle.createWritable();
  await writable.write(bytes);
  await writable.close();
}

// ============================================================================
// IndexedDB Handle Persistence (Remember Linked .xlsx Across Local Restarts)
// ============================================================================

const IDB_NAME = 'vsm_studio_excel_handle_db';
const IDB_STORE = 'handles';
const IDB_KEY = 'active_excel_db';

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveStoredExcelHandle(
  handle: FileSystemFileHandleLike | null
): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (handle) {
        store.put(handle, IDB_KEY);
      } else {
        store.delete(IDB_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore when IndexedDB is unavailable
  }
}

export async function loadStoredExcelHandle(): Promise<FileSystemFileHandleLike | null> {
  try {
    const db = await openHandleDb();
    const handle = await new Promise<FileSystemFileHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemFileHandleLike) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

// ============================================================================
// Standalone Local PC Launcher Script Generators
// ============================================================================

export function downloadLocalLauncherScript(platform: 'windows' | 'mac-linux'): void {
  if (platform === 'windows') {
    const bat = `@echo off
title VSM Studio - Local Standalone Server (Excel Database Mode)
echo ============================================================
echo   VSM Studio - Standalone Local PC Runner (No Cloud / No DB)
echo ============================================================
echo.
if not exist "node_modules" (
  echo Installing dependencies first time only...
  call npm install
)
echo Building standalone app if needed...
echo Starting local VSM Studio on http://localhost:3000 ...
echo Keep this window open while using VSM Studio.
start "" http://localhost:3000
call npm run dev
pause
`;
    const blob = new Blob([bat], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'start-local.bat';
    a.click();
    URL.revokeObjectURL(url);
  } else {
    const sh = `#!/usr/bin/env bash
set -e
echo "============================================================"
echo "  VSM Studio - Standalone Local PC Runner (No Cloud / No DB)"
echo "============================================================"
if [ ! -d "node_modules" ]; then
  echo "Installing dependencies (first time only)..."
  npm install
fi
echo "Starting VSM Studio locally at http://localhost:3000 ..."
(sleep 2 && (open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 2>/dev/null || true)) &
npm run dev
`;
    const blob = new Blob([sh], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'start-local.sh';
    a.click();
    URL.revokeObjectURL(url);
  }
}
