import * as XLSX from 'xlsx';
import {
  ProductMixItem,
  StationInputRow,
  StationProductMetrics,
} from '../types/multiLine';
import { ValueStreamMap } from '../types/vsm';
import {
  applyMixedModelToSingleLineMap,
  SingleLineMixedModelState,
} from '../components/SingleLineProductMixPanel';
import { createDefaultMultiLineNetworks } from '../utils/multiLineDefaultData';
import { downloadMultiLineExcel, PROCESS_STEPS_HEADERS } from './multiLineExcel';
import { evaluateSingleLine, roundTo } from '../utils/multiLineMath';

/**
 * Downloads the dedicated Single-Line Mixed-Model VSM Excel Template.
 * Preserves the exact classic single-line sheets (Project_Demand, Process_Steps, Vendors, Raw_Materials, Info_Flow)
 * AND includes Product_Mix & Station_Inputs sheets so single-line users can use mixed-model product mix directly from Excel!
 */
export function downloadSingleLineMixedTemplate(prefill?: {
  title?: string;
  organization?: string;
  productFamily?: string;
}): void {
  const wb = XLSX.utils.book_new();
  const title = prefill?.title?.trim() || 'Single-Line Assembly VSM (Mixed-Model)';
  const org = prefill?.organization?.trim() || 'Plant A - Operations';
  const family = prefill?.productFamily?.trim() || 'Standard Product Family';

  // 1. Project_Demand (matches classic single-line excelDatabase parser)
  const wsDemand = XLSX.utils.aoa_to_sheet([
    ['Field', 'Value'],
    ['Project Title', title],
    ['Organization / Facility', org],
    ['Product Family', family],
    ['Customer Name', 'OEM Customer'],
    ['Daily Demand (Units)', 1000],
    ['Shifts Per Day', 3],
    ['Hours Per Shift', 8],
    ['Breaks Per Shift', 1],
    ['Minutes Per Break', 30],
    ['Shipping Frequency', 'Daily'],
    ['Finished Goods Holding (Days)', 1],
  ]);
  wsDemand['!cols'] = [{ wch: 30 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(wb, wsDemand, 'Project_Demand');

  // 2. Product_Mix (Single-line mixed-model)
  const sampleProducts: ProductMixItem[] = [
    { lineId: 'L1_SINGLE', productId: 'P1', productName: 'Standard Model', dailyDemandUnits: 500 },
    { lineId: 'L1_SINGLE', productId: 'P2', productName: 'Heavy-Duty Model', dailyDemandUnits: 300 },
    { lineId: 'L1_SINGLE', productId: 'P3', productName: 'Premium Variant', dailyDemandUnits: 200 },
  ];
  const wsMix = XLSX.utils.json_to_sheet(
    sampleProducts.map((p) => ({
      Product_ID: p.productId,
      Product_Name: p.productName,
      Daily_Demand_Units: p.dailyDemandUnits,
      Mix_Share: roundTo(p.dailyDemandUnits / 1000, 3),
    })),
    { header: ['Product_ID', 'Product_Name', 'Daily_Demand_Units', 'Mix_Share'] }
  );
  wsMix['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 20 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsMix, 'Product_Mix');

  // 3. Station_Inputs (Single-line mixed-model matrix with skipped station example)
  const sampleStations: StationInputRow[] = [
    {
      id: 's1',
      lineId: 'L1_SINGLE',
      stepOrder: 10,
      processName: 'OP-10 Machining & Prep',
      flowMode: 'fifo',
      productMetrics: {
        P1: { cycleTimeSec: 46, changeoverSec: 300, uptimePct: 95, qualityPct: 99.2, operators: 1.0, wipAfterStepUnits: 50 },
        P2: { cycleTimeSec: 54, changeoverSec: 420, uptimePct: 93, qualityPct: 98.8, operators: 1.0, wipAfterStepUnits: 60 },
        P3: { cycleTimeSec: 58, changeoverSec: 480, uptimePct: 92, qualityPct: 98.5, operators: 1.0, wipAfterStepUnits: 55 },
      },
    },
    {
      id: 's2',
      lineId: 'L1_SINGLE',
      stepOrder: 20,
      processName: 'OP-20 Thermal Calibration (P2/P3 Only)',
      flowMode: 'pull',
      productMetrics: {
        P1: { cycleTimeSec: 0, changeoverSec: 0, uptimePct: 0, qualityPct: 0, operators: 0, wipAfterStepUnits: 0 },
        P2: { cycleTimeSec: 66, changeoverSec: 420, uptimePct: 92, qualityPct: 98.5, operators: 1.0, wipAfterStepUnits: 70 },
        P3: { cycleTimeSec: 72, changeoverSec: 480, uptimePct: 91, qualityPct: 98.2, operators: 1.0, wipAfterStepUnits: 80 },
      },
    },
    {
      id: 's3',
      lineId: 'L1_SINGLE',
      stepOrder: 30,
      processName: 'OP-30 Final Assembly & EOL Test',
      flowMode: 'fifo',
      productMetrics: {
        P1: { cycleTimeSec: 56, changeoverSec: 180, uptimePct: 95, qualityPct: 99.1, operators: 1.0, wipAfterStepUnits: 90 },
        P2: { cycleTimeSec: 64, changeoverSec: 240, uptimePct: 94, qualityPct: 98.8, operators: 1.0, wipAfterStepUnits: 110 },
        P3: { cycleTimeSec: 68, changeoverSec: 300, uptimePct: 93, qualityPct: 98.5, operators: 1.5, wipAfterStepUnits: 120 },
      },
    },
  ];

  const pids = ['P1', 'P2', 'P3'];
  const stationHeaders = ['Step_Order', 'Process_Name', 'Flow_Mode'];
  for (const pid of pids) {
    stationHeaders.push(
      `${pid}_Cycle Time (sec)`,
      `${pid}_Changeover (sec)`,
      `${pid}_Uptime (%)`,
      `${pid}_Quality Rate (%)`,
      `${pid}_Operators`,
      `${pid}_WIP After Step (Units)`
    );
  }
  const stationRows = sampleStations.map((st) => {
    const row: Record<string, string | number> = {
      Step_Order: st.stepOrder,
      Process_Name: st.processName,
      Flow_Mode: st.flowMode,
    };
    for (const pid of pids) {
      const m = st.productMetrics[pid];
      row[`${pid}_Cycle Time (sec)`] = m.cycleTimeSec;
      row[`${pid}_Changeover (sec)`] = m.changeoverSec;
      row[`${pid}_Uptime (%)`] = m.uptimePct;
      row[`${pid}_Quality Rate (%)`] = m.qualityPct;
      row[`${pid}_Operators`] = m.operators;
      row[`${pid}_WIP After Step (Units)`] = m.wipAfterStepUnits;
    }
    return row;
  });
  const wsStations = XLSX.utils.json_to_sheet(stationRows, { header: stationHeaders });
  XLSX.utils.book_append_sheet(wb, wsStations, 'Station_Inputs');

  // 4. Process_Steps (Exact 9-column aggregated schema for immediate backward compatibility)
  const evaluated = evaluateSingleLine(
    {
      lineId: 'L1_SINGLE',
      lineName: title,
      lineType: 'main_assembly',
      shiftsPerDay: 3,
      netAvailableSecPerDay: 81000,
    },
    sampleProducts,
    sampleStations
  );
  const wsProcessSteps = XLSX.utils.json_to_sheet(
    evaluated.stations.map((st) => ({
      'Step Order': st.stepOrder,
      'Process Name': st.processName,
      'Cycle Time (sec)': roundTo(st.cycleTimeSec, 2),
      'Changeover (sec)': roundTo(st.changeoverSec, 2),
      'Uptime (%)': roundTo(st.uptimePct, 2),
      'Quality Rate (%)': roundTo(st.qualityPct, 2),
      Operators: roundTo(st.operators, 2),
      'WIP After Step (Units)': roundTo(st.wipAfterStepUnits, 1),
      'Flow Mode': st.flowMode,
    })),
    { header: [...PROCESS_STEPS_HEADERS] }
  );
  XLSX.utils.book_append_sheet(wb, wsProcessSteps, 'Process_Steps');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const blob = new Blob([new Uint8Array(out).slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'VSM_SingleLine_MixedModel_Template.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Downloads the dedicated Multi-Line Mixed-Model VSM Excel Template.
 */
export function downloadMultiLineTemplateFile(prefill?: {
  title?: string;
  organization?: string;
}): void {
  const [sample] = createDefaultMultiLineNetworks();
  const customized = {
    ...sample,
    name: prefill?.title?.trim() || sample.name,
    facility: prefill?.organization?.trim() || sample.facility,
  };
  downloadMultiLineExcel(customized, 'VSM_MultiLine_MixedModel_Template.xlsx');
}

/**
 * Checks if an uploaded Single-Line Excel workbook contains Product_Mix & Station_Inputs sheets;
 * if so, computes mixed-model aggregation and enriches the parsed ValueStreamMap seamlessly.
 */
export async function enrichSingleLineMapFromMixedExcel(
  file: File,
  baseMap: ValueStreamMap
): Promise<ValueStreamMap> {
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const mixSheet = wb.Sheets['Product_Mix'];
    const stationSheet = wb.Sheets['Station_Inputs'];
    if (!mixSheet || !stationSheet) return baseMap;

    const rawMix = XLSX.utils.sheet_to_json<Record<string, unknown>>(mixSheet);
    const products: ProductMixItem[] = rawMix
      .map((r) => ({
        lineId: 'L1_SINGLE',
        productId: String(r['Product_ID'] ?? r['Product ID'] ?? '').trim(),
        productName: String(r['Product_Name'] ?? r['Product Name'] ?? '').trim(),
        dailyDemandUnits: Math.max(0, Number(r['Daily_Demand_Units'] ?? r['Daily Demand Units'] ?? 0) || 0),
      }))
      .filter((p) => p.productId);

    if (products.length === 0) return baseMap;

    const rawStations = XLSX.utils.sheet_to_json<Record<string, unknown>>(stationSheet);
    const stationInputs: StationInputRow[] = rawStations
      .map((r, idx) => {
        const processName = String(r['Process_Name'] ?? r['Process Name'] ?? '').trim();
        if (!processName) return null;
        const flowRaw = String(r['Flow_Mode'] ?? r['Flow Mode'] ?? 'fifo').trim().toLowerCase();
        const flowMode: 'push' | 'pull' | 'fifo' =
          flowRaw === 'pull' ? 'pull' : flowRaw === 'push' ? 'push' : 'fifo';

        const productMetrics: Record<string, StationProductMetrics> = {};
        for (const p of products) {
          const pid = p.productId;
          productMetrics[pid] = {
            cycleTimeSec: Math.max(0, Number(r[`${pid}_Cycle Time (sec)`] ?? 0) || 0),
            changeoverSec: Math.max(0, Number(r[`${pid}_Changeover (sec)`] ?? 0) || 0),
            uptimePct: Math.min(100, Math.max(0, Number(r[`${pid}_Uptime (%)`] ?? 95) || 0)),
            qualityPct: Math.min(100, Math.max(0, Number(r[`${pid}_Quality Rate (%)`] ?? 99) || 0)),
            operators: Math.max(0, Number(r[`${pid}_Operators`] ?? 0) || 0),
            wipAfterStepUnits: Math.max(0, Number(r[`${pid}_WIP After Step (Units)`] ?? 0) || 0),
          };
        }

        return {
          id: baseMap.processes[idx]?.id || `st-sl-${idx + 1}`,
          lineId: 'L1_SINGLE',
          stepOrder: Number(r['Step_Order'] ?? r['Step Order'] ?? (idx + 1) * 10) || (idx + 1) * 10,
          processName,
          flowMode,
          productMetrics,
        };
      })
      .filter((s): s is StationInputRow => Boolean(s));

    if (stationInputs.length === 0) return baseMap;

    const mixedState: SingleLineMixedModelState = {
      enabled: true,
      products,
      stationInputs,
    };

    return applyMixedModelToSingleLineMap(baseMap, mixedState);
  } catch {
    return baseMap;
  }
}
