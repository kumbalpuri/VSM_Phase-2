import test from 'node:test';
import assert from 'node:assert/strict';
import { createBatch20DummyProductVsms } from './dummyProductVsms20';
import { createBatch20DummyServiceVsms } from './dummyServiceVsms';
import { calculateVsmMetrics } from '../utils/vsmMath';
import { calculateSsmMetrics } from '../modules/ssm/calculations';
import { exportMapsToExcelBytes, parseExcelWorkbook } from '../services/excelDatabase';

test('createBatch20DummyProductVsms generates 20 valid distinct Product VSMs with Future States & Review History and round-trips through Excel', () => {
  const maps = createBatch20DummyProductVsms();
  const currents = maps.filter((m) => m.stateType === 'current');
  const futures = maps.filter((m) => m.stateType === 'future');

  assert.equal(currents.length, 20);
  assert.equal(futures.length, 10);

  const ids = new Set(maps.map((m) => m.id));
  assert.equal(ids.size, maps.length);

  const codes = new Set(currents.map((m) => m.trackingNumber));
  assert.equal(codes.size, 20);

  let reviewedCount = 0;
  for (const m of currents) {
    const metrics = calculateVsmMetrics(m);
    assert.ok(Number.isFinite(metrics.leadTimeDays) && metrics.leadTimeDays > 0, `Invalid LT for ${m.title}`);
    assert.ok(Number.isFinite(metrics.taktTimeSeconds) && metrics.taktTimeSeconds > 0, `Invalid Takt for ${m.title}`);
    assert.ok(Number.isFinite(metrics.flowEfficiencyPercent) && metrics.flowEfficiencyPercent > 0, `Invalid PCE for ${m.title}`);
    if (m.reviewHistory && m.reviewHistory.length > 0) {
      reviewedCount += 1;
      assert.ok(m.reviewHistory[0].metrics.leadTimeDays > metrics.leadTimeDays, `Rev 1 LT should be higher than Rev 2 for ${m.title}`);
    }
  }
  assert.equal(reviewedCount, 6);

  // Excel 8-sheet round-trip
  const bytes = exportMapsToExcelBytes(maps);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const parsed = parseExcelWorkbook(ab, { allowEmpty: false });
  assert.equal(parsed.success, true);
  assert.equal(parsed.maps.length, maps.length);
});

test('createBatch20DummyServiceVsms generates 20 valid distinct Service VSMs with Future States & Review History', () => {
  const projects = createBatch20DummyServiceVsms();
  assert.equal(projects.length, 20);

  const ids = new Set(projects.map((p) => p.id));
  assert.equal(ids.size, 20);

  const codes = new Set(projects.map((p) => p.trackingNumber));
  assert.equal(codes.size, 20);

  let withFuture = 0;
  let withHistory = 0;
  for (const proj of projects) {
    assert.equal(proj.projectType, 'service_ssm');
    const curMetrics = calculateSsmMetrics(proj.currentState);
    assert.ok(Number.isFinite(curMetrics.totalLeadTimeHrs) && curMetrics.totalLeadTimeHrs > 0, `Invalid LT for ${proj.title}`);
    assert.ok(Number.isFinite(curMetrics.pcePct) && curMetrics.pcePct > 0, `Invalid PCE for ${proj.title}`);
    assert.ok(Number.isFinite(curMetrics.rolledCaPct) && curMetrics.rolledCaPct > 0, `Invalid Rolled %C&A for ${proj.title}`);

    if (proj.futureState) {
      withFuture += 1;
      const futMetrics = calculateSsmMetrics(proj.futureState);
      assert.ok(futMetrics.totalLeadTimeHrs < curMetrics.totalLeadTimeHrs, `Future LT should improve for ${proj.title}`);
    }
    if (proj.reviewHistory && proj.reviewHistory.length > 0) {
      withHistory += 1;
      assert.ok(proj.reviewHistory[0].metrics.leadTimeHours > curMetrics.totalLeadTimeHrs, `Rev 1 LT should be higher than Rev 2 for ${proj.title}`);
    }
  }
  assert.equal(withFuture, 10);
  assert.equal(withHistory, 6);
});
