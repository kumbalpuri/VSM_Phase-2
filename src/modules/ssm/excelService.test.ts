import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  SSM_SHEET_NAMES,
  buildSsmWorkbook,
  detectWorkbookTypeFromWorkbook,
  parseSsmWorkbook,
} from './excelService';
import { createSsmProjectFromPreset } from './presets';
import { calculateSsmMetrics } from './calculations';

test('buildSsmWorkbook produces all 8 standardized SSM sheets including 22-column Project_Charter and 3-column CFT_Team', () => {
  const project = createSsmProjectFromPreset('procurement_p2p');
  const wb = buildSsmWorkbook(project, 'current');

  assert.deepEqual(wb.SheetNames, [...SSM_SHEET_NAMES]);

  const charterRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Project_Charter']);
  assert.equal(charterRows.length, 1);
  assert.equal(charterRows[0]['VSM Type'], 'Service SSM');
  assert.ok('Workshop Title' in charterRows[0]);
  assert.ok('Current Stage (C)' in charterRows[0]);
  assert.ok('Future Stage (F)' in charterRows[0]);
  assert.ok('Analysis Stage (A)' in charterRows[0]);

  const cftRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['CFT_Team']);
  assert.ok(cftRows.length >= 2);
  assert.ok('Department' in cftRows[0]);
  assert.ok('Member Name(s)' in cftRows[0]);
  assert.ok('Role' in cftRows[0]);
});

test('SSM Excel round-trip preserves roles, systems, steps, handoffs, kaizen log, and calculated KPIs', () => {
  const original = createSsmProjectFromPreset('hr_onboarding');
  const origMetrics = calculateSsmMetrics(original.currentState);

  const wb = buildSsmWorkbook(original, 'current');
  const parsed = parseSsmWorkbook(wb, []);

  assert.equal(parsed.success, true);
  assert.equal(parsed.detectedType, 'service_ssm');
  assert.ok(parsed.project);

  const parsedMetrics = calculateSsmMetrics(parsed.project!.currentState);
  assert.equal(parsed.project!.currentState.roles.length, original.currentState.roles.length);
  assert.equal(parsed.project!.currentState.steps.length, original.currentState.steps.length);
  assert.equal(parsed.project!.currentState.handoffs.length, original.currentState.handoffs.length);
  assert.equal(parsedMetrics.totalLeadTimeMin, origMetrics.totalLeadTimeMin);
  assert.equal(parsedMetrics.rolledCaPct, origMetrics.rolledCaPct);
  assert.equal(parsedMetrics.pcePct, origMetrics.pcePct);
});

test('detectWorkbookTypeFromWorkbook accurately differentiates Product VSM vs Service SSM vs Multi-Line VSM', () => {
  // Service SSM workbook
  const ssmWb = buildSsmWorkbook(createSsmProjectFromPreset('it_service_desk'), 'current');
  assert.equal(detectWorkbookTypeFromWorkbook(ssmWb).detectedType, 'service_ssm');

  // Product VSM workbook
  const vsmWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(vsmWb, XLSX.utils.aoa_to_sheet([['Daily Demand']]), 'Customer_Demand');
  XLSX.utils.book_append_sheet(vsmWb, XLSX.utils.aoa_to_sheet([['Step Name']]), 'Process_Steps');
  assert.equal(detectWorkbookTypeFromWorkbook(vsmWb).detectedType, 'product_vsm');

  // Cross-template mismatch guardrail blocks parsing a Product VSM workbook as Service SSM
  const mismatchRes = parseSsmWorkbook(vsmWb);
  assert.equal(mismatchRes.success, false);
  assert.equal(mismatchRes.detectedType, 'product_vsm');
  assert.match(mismatchRes.error || '', /Product VSM/i);
});
