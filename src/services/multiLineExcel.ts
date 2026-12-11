import * as XLSX from 'xlsx';
import {
  ConnectionType,
  InterLineFlowMode,
  LineConnection,
  LineType,
  MultiLineNetwork,
  ProductionLine,
  ProductMixItem,
  StationFlowMode,
  StationInputRow,
  StationProductMetrics,
} from '../types/multiLine';
import { DEFAULT_ROLLUP_OPTIONS, evaluateMultiLineNetwork, roundTo } from '../utils/multiLineMath';

export const PROCESS_STEPS_HEADERS = [
  'Step Order',
  'Process Name',
  'Cycle Time (sec)',
  'Changeover (sec)',
  'Uptime (%)',
  'Quality Rate (%)',
  'Operators',
  'WIP After Step (Units)',
  'Flow Mode',
] as const;

function sanitizeSheetName(raw: string): string {
  return raw.replace(/[:\\/?*\[\]]/g, '_').slice(0, 31);
}

function getProcessStepsSheetName(lineId: string): string {
  return sanitizeSheetName(`Process_Steps_${lineId}`);
}

function parseNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/,/g, '').replace(/%$/, '');
    if (!cleaned) return fallback;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function parseLineType(val: unknown): LineType {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'feeder_subassembly' || s.includes('feeder') || s.includes('sub')) {
    return 'feeder_subassembly';
  }
  if (s === 'parallel_sister' || s.includes('parallel') || s.includes('sister')) {
    return 'parallel_sister';
  }
  return 'main_assembly';
}

function parseConnectionType(val: unknown): ConnectionType {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'parallel_split' || s.includes('parallel') || s.includes('split')) {
    return 'parallel_split';
  }
  if (s === 'converging_merge' || s.includes('converg') || s.includes('merge')) {
    return 'converging_merge';
  }
  return 'sequential';
}

function parseInterLineFlowMode(val: unknown): InterLineFlowMode {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'pull_supermarket' || s.includes('pull') || s.includes('supermarket')) {
    return 'pull_supermarket';
  }
  if (s === 'fifo') return 'fifo';
  return 'push';
}

function parseStationFlowMode(val: unknown): StationFlowMode {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'pull') return 'pull';
  if (s === 'fifo') return 'fifo';
  return 'push';
}

/**
 * Builds a SheetJS Workbook containing:
 * - Combined_Summary
 * - Lines
 * - Line_Connections
 * - Product_Mix
 * - Station_Inputs (with dynamic 6 columns per Product_ID)
 * - Process_Steps_{Line_ID} (exact 9-column Process_Steps schema per line)
 */
export function buildMultiLineWorkbook(network: MultiLineNetwork): XLSX.WorkBook {
  const evaluated = evaluateMultiLineNetwork(network);
  const wb = XLSX.utils.book_new();

  // 1. Combined_Summary sheet
  const summaryRows: Array<Array<string | number>> = [
    ['Multi-Line & Mixed-Model Value Stream Summary'],
    ['Network ID', network.id],
    ['Network Name', network.name],
    ['Facility', network.facility || ''],
    ['Description', network.description || ''],
    ['VA Roll-Up Mode', network.options.vaRollUpMode],
    ['Parallel LT Mode', network.options.parallelLeadTimeMode],
    ['Yield-Adjusted Demand', network.options.yieldAdjustedDemand ? 'Yes' : 'No'],
    [],
    ['Executive KPI', 'Value', 'Unit'],
    ['Customer Daily Demand', roundTo(evaluated.summary.customerDailyDemand, 1), 'units/day'],
    ['Customer Takt Time', roundTo(evaluated.summary.customerTaktSec, 2), 'sec/unit'],
    ['Combined Critical-Path Lead Time (Days)', roundTo(evaluated.summary.combinedLeadTimeDays, 2), 'days'],
    ['Combined Critical-Path Lead Time (Sec)', roundTo(evaluated.summary.combinedLeadTimeSec, 1), 'sec'],
    ['Combined Value-Added Time (VA)', roundTo(evaluated.summary.combinedVaSec, 1), 'sec'],
    ['Value-Added Ratio (VAR %)', roundTo(evaluated.summary.valueAddedRatioPct, 3), '%'],
    ['Combined Effective Bottleneck CT', roundTo(evaluated.summary.combinedBottleneckCtSec, 2), 'sec'],
    ['System Bottleneck Stage', evaluated.summary.systemBottleneckLabel, ''],
    ['Total Combined Weighted FTEs', roundTo(evaluated.summary.totalWeightedFte, 2), 'FTE'],
    ['Total Combined Peak Shift Headcount', roundTo(evaluated.summary.totalPeakShiftHeadcount, 2), 'operators'],
    ['Total Inter-Line WIP', roundTo(evaluated.summary.totalInterLineWipUnits, 1), 'units'],
    ['Total In-Line WIP', roundTo(evaluated.summary.totalInLineWipUnits, 1), 'units'],
    ['Critical Path Lines', evaluated.summary.criticalPathLineIds.join(' -> '), ''],
    ['Starvation Risk Active', evaluated.summary.hasStarvationRisk ? 'YES' : 'NO', ''],
    [],
    [
      'Line_ID',
      'Line_Name',
      'Line_Type',
      'Effective Daily Demand',
      'Line Takt (sec)',
      'Nominal Bottleneck CT (sec)',
      'Effective Bottleneck CT (sec)',
      'Total VA (sec)',
      'Line Lead Time (days)',
      'Weighted FTEs',
      'Peak Shift Headcount',
      'On Critical Path',
      'Status',
    ],
    ...evaluated.orderedLines.map((lm) => [
      lm.line.lineId,
      lm.line.lineName,
      lm.line.lineType,
      roundTo(lm.effectiveDailyDemand, 1),
      roundTo(lm.taktTimeSec, 2),
      roundTo(lm.bottleneckCtSec, 2),
      roundTo(lm.bottleneckEffectiveCtSec, 2),
      roundTo(lm.totalVaSec, 2),
      roundTo(lm.totalLeadTimeDays, 2),
      roundTo(lm.totalWeightedFte, 2),
      roundTo(lm.peakShiftHeadcount, 2),
      lm.isOnCriticalPath ? 'Yes' : 'No',
      lm.status,
    ]),
  ];

  if (evaluated.summary.synchronizationAlerts.length > 0) {
    summaryRows.push(
      [],
      ['Synchronization & Starvation Alerts', 'Severity', 'Line_ID', 'Details'],
      ...evaluated.summary.synchronizationAlerts.map((a) => [
        a.reason,
        a.severity.toUpperCase(),
        a.lineId,
        a.message,
      ])
    );
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 36 },
    { wch: 28 },
    { wch: 18 },
    { wch: 22 },
    { wch: 16 },
    { wch: 24 },
    { wch: 24 },
    { wch: 16 },
    { wch: 20 },
    { wch: 15 },
    { wch: 18 },
    { wch: 16 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Combined_Summary');

  // 2. Lines sheet
  const linesRows = network.lines.map((l) => ({
    Line_ID: l.lineId,
    Line_Name: l.lineName,
    Line_Type: l.lineType,
    Shifts_Per_Day: l.shiftsPerDay,
    Net_Available_Sec_Per_Day: l.netAvailableSecPerDay,
  }));
  const wsLines = XLSX.utils.json_to_sheet(linesRows, {
    header: [
      'Line_ID',
      'Line_Name',
      'Line_Type',
      'Shifts_Per_Day',
      'Net_Available_Sec_Per_Day',
    ],
  });
  wsLines['!cols'] = [{ wch: 16 }, { wch: 28 }, { wch: 22 }, { wch: 16 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, wsLines, 'Lines');

  // 3. Line_Connections sheet
  const connRows = network.connections.map((c) => ({
    From_Line_ID: c.fromLineId,
    To_Line_ID: c.toLineId,
    Connection_Type: c.connectionType,
    Split_Ratio_or_BOM_Qty: c.splitRatioOrBomQty,
    Inter_Line_WIP_Units: c.interLineWipUnits,
    Inter_Line_Flow_Mode: c.interLineFlowMode,
    Transfer_Lead_Time_Sec: c.transferLeadTimeSec,
  }));
  const wsConns = XLSX.utils.json_to_sheet(connRows, {
    header: [
      'From_Line_ID',
      'To_Line_ID',
      'Connection_Type',
      'Split_Ratio_or_BOM_Qty',
      'Inter_Line_WIP_Units',
      'Inter_Line_Flow_Mode',
      'Transfer_Lead_Time_Sec',
    ],
  });
  wsConns['!cols'] = [
    { wch: 16 },
    { wch: 16 },
    { wch: 20 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsConns, 'Line_Connections');

  // 4. Product_Mix sheet
  const mixRows: Array<Record<string, string | number>> = [];
  for (const lm of evaluated.orderedLines) {
    for (const p of lm.products) {
      mixRows.push({
        Line_ID: p.lineId,
        Product_ID: p.productId,
        Product_Name: p.productName,
        Daily_Demand_Units: p.dailyDemandUnits,
        Mix_Share: roundTo(p.mixShare, 4),
      });
    }
  }
  const wsMix = XLSX.utils.json_to_sheet(mixRows, {
    header: ['Line_ID', 'Product_ID', 'Product_Name', 'Daily_Demand_Units', 'Mix_Share'],
  });
  wsMix['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 28 }, { wch: 20 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsMix, 'Product_Mix');

  // 5. Station_Inputs sheet (dynamic 6 columns per unique Product_ID across network)
  const allProductIds: string[] = [];
  const seenProd = new Set<string>();
  for (const p of network.productMix) {
    if (!seenProd.has(p.productId)) {
      seenProd.add(p.productId);
      allProductIds.push(p.productId);
    }
  }
  for (const st of network.stationInputs) {
    for (const pid of Object.keys(st.productMetrics || {})) {
      if (!seenProd.has(pid)) {
        seenProd.add(pid);
        allProductIds.push(pid);
      }
    }
  }

  const stationInputHeaders = ['Line_ID', 'Step_Order', 'Process_Name', 'Flow_Mode'];
  for (const pid of allProductIds) {
    stationInputHeaders.push(
      `${pid}_Cycle Time (sec)`,
      `${pid}_Changeover (sec)`,
      `${pid}_Uptime (%)`,
      `${pid}_Quality Rate (%)`,
      `${pid}_Operators`,
      `${pid}_WIP After Step (Units)`
    );
  }

  const stationInputRows = [...network.stationInputs]
    .sort((a, b) => a.lineId.localeCompare(b.lineId) || a.stepOrder - b.stepOrder)
    .map((st) => {
      const row: Record<string, string | number> = {
        Line_ID: st.lineId,
        Step_Order: st.stepOrder,
        Process_Name: st.processName,
        Flow_Mode: st.flowMode,
      };
      for (const pid of allProductIds) {
        const m = st.productMetrics[pid];
        row[`${pid}_Cycle Time (sec)`] = m ? m.cycleTimeSec : 0;
        row[`${pid}_Changeover (sec)`] = m ? m.changeoverSec : 0;
        row[`${pid}_Uptime (%)`] = m ? m.uptimePct : 0;
        row[`${pid}_Quality Rate (%)`] = m ? m.qualityPct : 0;
        row[`${pid}_Operators`] = m ? m.operators : 0;
        row[`${pid}_WIP After Step (Units)`] = m ? m.wipAfterStepUnits : 0;
      }
      return row;
    });

  const wsStationInputs = XLSX.utils.json_to_sheet(stationInputRows, {
    header: stationInputHeaders,
  });
  wsStationInputs['!cols'] = stationInputHeaders.map((h) => ({
    wch: Math.max(14, Math.min(30, h.length + 3)),
  }));
  XLSX.utils.book_append_sheet(wb, wsStationInputs, 'Station_Inputs');

  // 6. Per-line Process_Steps sheets preserving exact 9-column Process_Steps schema
  for (const lm of evaluated.orderedLines) {
    const stepRows = lm.stations.map((st) => ({
      'Step Order': st.stepOrder,
      'Process Name': st.processName,
      'Cycle Time (sec)': roundTo(st.cycleTimeSec, 2),
      'Changeover (sec)': roundTo(st.changeoverSec, 2),
      'Uptime (%)': roundTo(st.uptimePct, 2),
      'Quality Rate (%)': roundTo(st.qualityPct, 2),
      Operators: roundTo(st.operators, 2),
      'WIP After Step (Units)': roundTo(st.wipAfterStepUnits, 1),
      'Flow Mode': st.flowMode,
    }));

    const wsSteps = XLSX.utils.json_to_sheet(stepRows, {
      header: [...PROCESS_STEPS_HEADERS],
    });
    wsSteps['!cols'] = [
      { wch: 12 },
      { wch: 32 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
      { wch: 18 },
      { wch: 12 },
      { wch: 24 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSteps, getProcessStepsSheetName(lm.line.lineId));
  }

  return wb;
}

export function exportMultiLineToExcelBytes(network: MultiLineNetwork): Uint8Array {
  const wb = buildMultiLineWorkbook(network);
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

export function downloadMultiLineExcel(network: MultiLineNetwork, filename?: string): void {
  const bytes = exportMultiLineToExcelBytes(network);
  const blob = new Blob([bytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (filename || `${network.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_MultiLine_VSM.xlsx`).replace(
    /_+/g,
    '_'
  );
  a.href = url;
  a.download = safeName.endsWith('.xlsx') ? safeName : `${safeName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Parses a Multi-Line Excel workbook back into a MultiLineNetwork.
 * Supports full multi-sheet exports (Lines, Line_Connections, Product_Mix, Station_Inputs, Combined_Summary)
 * and falls back to per-line Process_Steps_{Line_ID} sheets if Station_Inputs is omitted.
 */
export function parseMultiLineExcelBytes(
  data: Uint8Array | ArrayBuffer,
  fallbackName = 'Imported Multi-Line Network'
): MultiLineNetwork {
  const wb = XLSX.read(data, { type: 'array' });

  let networkId = `ml-imp-${Date.now()}`;
  let networkName = fallbackName;
  let facility = '';
  let description = 'Imported from Multi-Line Excel workbook.';
  const options = { ...DEFAULT_ROLLUP_OPTIONS };

  // Parse Combined_Summary metadata if present
  const summarySheet = wb.Sheets['Combined_Summary'];
  if (summarySheet) {
    const aoa = XLSX.utils.sheet_to_json<Array<unknown>>(summarySheet, { header: 1 });
    for (const row of aoa.slice(0, 12)) {
      const key = String(row?.[0] || '').trim().toLowerCase();
      const val = String(row?.[1] || '').trim();
      if (!val) continue;
      if (key === 'network id') networkId = val;
      if (key === 'network name') networkName = val;
      if (key === 'facility') facility = val;
      if (key === 'description') description = val;
      if (key === 'va roll-up mode' && (val === 'sum_all' || val === 'critical_path')) {
        options.vaRollUpMode = val;
      }
      if (key === 'parallel lt mode' && (val === 'critical_path' || val === 'demand_weighted')) {
        options.parallelLeadTimeMode = val;
      }
      if (key === 'yield-adjusted demand') {
        options.yieldAdjustedDemand = val.toLowerCase() === 'yes' || val.toLowerCase() === 'true';
      }
    }
  }

  // Parse Lines sheet
  const linesSheet = wb.Sheets['Lines'];
  const lines: ProductionLine[] = [];
  if (linesSheet) {
    const rawLines = XLSX.utils.sheet_to_json<Record<string, unknown>>(linesSheet);
    for (const r of rawLines) {
      const lineId = String(r['Line_ID'] ?? r['Line ID'] ?? '').trim();
      if (!lineId) continue;
      lines.push({
        lineId,
        lineName: String(r['Line_Name'] ?? r['Line Name'] ?? lineId).trim(),
        lineType: parseLineType(r['Line_Type'] ?? r['Line Type']),
        shiftsPerDay: Math.max(0.5, parseNumber(r['Shifts_Per_Day'] ?? r['Shifts Per Day'], 3)),
        netAvailableSecPerDay: Math.max(
          1,
          parseNumber(r['Net_Available_Sec_Per_Day'] ?? r['Net Available Sec Per Day'], 81000)
        ),
      });
    }
  }

  if (lines.length === 0) {
    throw new Error(
      'Workbook is missing a valid "Lines" sheet with Line_ID and Line_Name columns.'
    );
  }

  // Parse Line_Connections sheet
  const connSheet = wb.Sheets['Line_Connections'];
  const connections: LineConnection[] = [];
  if (connSheet) {
    const rawConns = XLSX.utils.sheet_to_json<Record<string, unknown>>(connSheet);
    rawConns.forEach((r, idx) => {
      const fromLineId = String(r['From_Line_ID'] ?? r['From Line ID'] ?? '').trim();
      const toLineId = String(r['To_Line_ID'] ?? r['To Line ID'] ?? '').trim();
      if (!fromLineId || !toLineId) return;
      connections.push({
        id: `conn-imp-${idx + 1}`,
        fromLineId,
        toLineId,
        connectionType: parseConnectionType(r['Connection_Type'] ?? r['Connection Type']),
        splitRatioOrBomQty: parseNumber(
          r['Split_Ratio_or_BOM_Qty'] ?? r['Split Ratio or BOM Qty'],
          1
        ),
        interLineWipUnits: Math.max(
          0,
          parseNumber(r['Inter_Line_WIP_Units'] ?? r['Inter Line WIP Units'], 0)
        ),
        interLineFlowMode: parseInterLineFlowMode(
          r['Inter_Line_Flow_Mode'] ?? r['Inter Line Flow Mode']
        ),
        transferLeadTimeSec: Math.max(
          0,
          parseNumber(r['Transfer_Lead_Time_Sec'] ?? r['Transfer Lead Time Sec'], 0)
        ),
      });
    });
  }

  // Parse Product_Mix sheet
  const mixSheet = wb.Sheets['Product_Mix'];
  const productMix: ProductMixItem[] = [];
  if (mixSheet) {
    const rawMix = XLSX.utils.sheet_to_json<Record<string, unknown>>(mixSheet);
    for (const r of rawMix) {
      const lineId = String(r['Line_ID'] ?? r['Line ID'] ?? '').trim();
      const productId = String(r['Product_ID'] ?? r['Product ID'] ?? '').trim();
      if (!lineId || !productId) continue;
      productMix.push({
        lineId,
        productId,
        productName: String(r['Product_Name'] ?? r['Product Name'] ?? productId).trim(),
        dailyDemandUnits: Math.max(
          0,
          parseNumber(r['Daily_Demand_Units'] ?? r['Daily Demand Units'], 0)
        ),
      });
    }
  }

  // Ensure every line has at least one product
  for (const l of lines) {
    if (!productMix.some((p) => p.lineId === l.lineId)) {
      productMix.push({
        lineId: l.lineId,
        productId: 'P1',
        productName: `${l.lineName} Standard`,
        dailyDemandUnits: 1000,
      });
    }
  }

  // Parse Station_Inputs sheet (detecting dynamic {Product_ID}_* columns)
  const stationInputs: StationInputRow[] = [];
  const stationSheet = wb.Sheets['Station_Inputs'];

  if (stationSheet) {
    const rawStations = XLSX.utils.sheet_to_json<Record<string, unknown>>(stationSheet);
    // Discover all Product_ID prefixes from column headers
    const discoveredProductIds = new Set<string>();
    for (const row of rawStations) {
      for (const col of Object.keys(row)) {
        const match = col.match(/^(.+?)_Cycle Time \(sec\)$/i);
        if (match && match[1]) {
          discoveredProductIds.add(match[1].trim());
        }
      }
    }
    for (const p of productMix) {
      discoveredProductIds.add(p.productId);
    }

    rawStations.forEach((r, idx) => {
      const lineId = String(r['Line_ID'] ?? r['Line ID'] ?? '').trim();
      const processName = String(r['Process_Name'] ?? r['Process Name'] ?? '').trim();
      if (!lineId || !processName) return;

      const productMetrics: Record<string, StationProductMetrics> = {};
      for (const pid of discoveredProductIds) {
        const ctKey = `${pid}_Cycle Time (sec)`;
        if (ctKey in r || productMix.some((p) => p.lineId === lineId && p.productId === pid)) {
          productMetrics[pid] = {
            cycleTimeSec: Math.max(0, parseNumber(r[ctKey], 0)),
            changeoverSec: Math.max(0, parseNumber(r[`${pid}_Changeover (sec)`], 0)),
            uptimePct: Math.min(100, Math.max(0, parseNumber(r[`${pid}_Uptime (%)`], 95))),
            qualityPct: Math.min(100, Math.max(0, parseNumber(r[`${pid}_Quality Rate (%)`], 99))),
            operators: Math.max(0, parseNumber(r[`${pid}_Operators`], 0)),
            wipAfterStepUnits: Math.max(0, parseNumber(r[`${pid}_WIP After Step (Units)`], 0)),
          };
        }
      }

      stationInputs.push({
        id: `st-imp-${lineId}-${idx + 1}`,
        lineId,
        stepOrder: parseNumber(r['Step_Order'] ?? r['Step Order'], (idx + 1) * 10),
        processName,
        flowMode: parseStationFlowMode(r['Flow_Mode'] ?? r['Flow Mode']),
        productMetrics,
      });
    });
  } else {
    // Fallback: import per-line Process_Steps_{Line_ID} sheets
    for (const line of lines) {
      const sheetName = getProcessStepsSheetName(line.lineId);
      const ws = wb.Sheets[sheetName];
      if (!ws) continue;
      const lineProds = productMix.filter((p) => p.lineId === line.lineId);
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      rows.forEach((r, idx) => {
        const processName = String(r['Process Name'] || '').trim();
        if (!processName) return;
        const baseMetrics: StationProductMetrics = {
          cycleTimeSec: Math.max(0, parseNumber(r['Cycle Time (sec)'], 0)),
          changeoverSec: Math.max(0, parseNumber(r['Changeover (sec)'], 0)),
          uptimePct: Math.min(100, Math.max(0, parseNumber(r['Uptime (%)'], 95))),
          qualityPct: Math.min(100, Math.max(0, parseNumber(r['Quality Rate (%)'], 99))),
          operators: Math.max(0, parseNumber(r['Operators'], 1)),
          wipAfterStepUnits: Math.max(0, parseNumber(r['WIP After Step (Units)'], 0)),
        };
        const productMetrics: Record<string, StationProductMetrics> = {};
        for (const p of lineProds) {
          productMetrics[p.productId] = { ...baseMetrics };
        }
        stationInputs.push({
          id: `st-imp-${line.lineId}-${idx + 1}`,
          lineId: line.lineId,
          stepOrder: parseNumber(r['Step Order'], (idx + 1) * 10),
          processName,
          flowMode: parseStationFlowMode(r['Flow Mode']),
          productMetrics,
        });
      });
    }
  }

  return {
    id: networkId,
    name: networkName,
    description,
    facility,
    updatedAt: new Date().toISOString(),
    lines,
    connections,
    productMix,
    stationInputs,
    options,
  };
}

export async function readMultiLineExcelFile(file: File): Promise<MultiLineNetwork> {
  const buf = await file.arrayBuffer();
  const baseName = file.name.replace(/\.(xlsx|xls)$/i, '');
  return parseMultiLineExcelBytes(buf, baseName);
}
