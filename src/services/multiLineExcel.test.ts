import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildMultiLineWorkbook,
  exportMultiLineToExcelBytes,
  parseMultiLineExcelBytes,
  PROCESS_STEPS_HEADERS,
} from './multiLineExcel';
import { createDefaultMultiLineNetworks } from '../utils/multiLineDefaultData';
import { evaluateMultiLineNetwork } from '../utils/multiLineMath';

test('Multi-Line Excel export includes required sheets and exact 9-column Process_Steps schema per line', () => {
  const [egrNetwork] = createDefaultMultiLineNetworks();
  const wb = buildMultiLineWorkbook(egrNetwork);

  assert.ok(wb.SheetNames.includes('Combined_Summary'));
  assert.ok(wb.SheetNames.includes('Lines'));
  assert.ok(wb.SheetNames.includes('Line_Connections'));
  assert.ok(wb.SheetNames.includes('Product_Mix'));
  assert.ok(wb.SheetNames.includes('Station_Inputs'));
  assert.ok(wb.SheetNames.includes('Process_Steps_L1_ACT'));
  assert.ok(wb.SheetNames.includes('Process_Steps_L2_EMEGR'));
  assert.ok(wb.SheetNames.includes('Process_Steps_L3_MOD2'));

  // Verify exact 9-column Process_Steps headers on each line sheet
  for (const line of egrNetwork.lines) {
    const ws = wb.Sheets[`Process_Steps_${line.lineId}`];
    assert.ok(ws, `Missing Process_Steps sheet for ${line.lineId}`);
    const aoa = XLSX.utils.sheet_to_json<Array<unknown>>(ws, { header: 1 });
    assert.deepEqual(aoa[0], [...PROCESS_STEPS_HEADERS]);
  }
});

test('Multi-Line Excel round-trip preserves lines, connections, product mix, skipped stations, and computed KPIs', () => {
  const [egrNetwork] = createDefaultMultiLineNetworks();
  const beforeEval = evaluateMultiLineNetwork(egrNetwork);

  const bytes = exportMultiLineToExcelBytes(egrNetwork);
  const reimported = parseMultiLineExcelBytes(bytes, 'Roundtrip');
  const afterEval = evaluateMultiLineNetwork(reimported);

  assert.equal(reimported.lines.length, egrNetwork.lines.length);
  assert.equal(reimported.connections.length, egrNetwork.connections.length);
  assert.equal(reimported.productMix.length, egrNetwork.productMix.length);
  assert.equal(reimported.stationInputs.length, egrNetwork.stationInputs.length);

  // Verify identical roll-up KPIs after round-trip
  assert.ok(
    Math.abs(afterEval.summary.combinedLeadTimeSec - beforeEval.summary.combinedLeadTimeSec) < 1e-4
  );
  assert.ok(Math.abs(afterEval.summary.combinedVaSec - beforeEval.summary.combinedVaSec) < 1e-4);
  assert.ok(
    Math.abs(afterEval.summary.totalWeightedFte - beforeEval.summary.totalWeightedFte) < 1e-4
  );
  assert.equal(afterEval.summary.hasStarvationRisk, beforeEval.summary.hasStarvationRisk);

  // Verify skipped station P1 CT === 0 on OP-30 L1_ACT survived round-trip
  const op30 = reimported.stationInputs.find(
    (s) => s.lineId === 'L1_ACT' && s.stepOrder === 30
  );
  assert.ok(op30);
  assert.equal(op30.productMetrics['P1'].cycleTimeSec, 0);
  assert.equal(op30.productMetrics['P2'].cycleTimeSec, 68);
});
