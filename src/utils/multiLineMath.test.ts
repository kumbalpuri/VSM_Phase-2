import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMultiLineNetwork,
  evaluateSingleLine,
  projectLineToValueStreamMap,
} from './multiLineMath';
import { createDefaultMultiLineNetworks } from './multiLineDefaultData';
import { MultiLineNetwork, ProductionLine, ProductMixItem, StationInputRow } from '../types/multiLine';

test('Part A: Active-only weighted average for equipment metrics & full-plan weighted average for operators/WIP when a product skips a station', () => {
  const line: ProductionLine = {
    lineId: 'L_TEST',
    lineName: 'Mixed Model Test Line',
    lineType: 'main_assembly',
    shiftsPerDay: 2,
    netAvailableSecPerDay: 54000,
  };

  // P1: 50% (500), P2: 30% (300), P3: 20% (200) -> total = 1000/day -> Takt = 54s
  const products: ProductMixItem[] = [
    { lineId: 'L_TEST', productId: 'P1', productName: 'Prod 1', dailyDemandUnits: 500 },
    { lineId: 'L_TEST', productId: 'P2', productName: 'Prod 2', dailyDemandUnits: 300 },
    { lineId: 'L_TEST', productId: 'P3', productName: 'Prod 3', dailyDemandUnits: 200 },
  ];

  const stations: StationInputRow[] = [
    {
      id: 's1',
      lineId: 'L_TEST',
      stepOrder: 10,
      processName: 'Dedicated Op',
      flowMode: 'fifo',
      productMetrics: {
        P1: { cycleTimeSec: 40, changeoverSec: 100, uptimePct: 90, qualityPct: 98, operators: 1.0, wipAfterStepUnits: 100 },
        P2: { cycleTimeSec: 50, changeoverSec: 200, uptimePct: 95, qualityPct: 99, operators: 1.0, wipAfterStepUnits: 50 },
        P3: { cycleTimeSec: 60, changeoverSec: 300, uptimePct: 100, qualityPct: 100, operators: 0.5, wipAfterStepUnits: 25 },
      },
    },
    {
      id: 's2',
      lineId: 'L_TEST',
      stepOrder: 20,
      processName: 'Optional Op (P1 Skips)',
      flowMode: 'pull',
      productMetrics: {
        // P1 skips (CT = 0) — even if stale values existed, skipped products must not dilute equipment or add operators/WIP
        P1: { cycleTimeSec: 0, changeoverSec: 999, uptimePct: 50, qualityPct: 50, operators: 1.0, wipAfterStepUnits: 999 },
        P2: { cycleTimeSec: 60, changeoverSec: 300, uptimePct: 90, qualityPct: 95, operators: 1.0, wipAfterStepUnits: 100 },
        P3: { cycleTimeSec: 80, changeoverSec: 500, uptimePct: 100, qualityPct: 100, operators: 0.5, wipAfterStepUnits: 50 },
      },
    },
  ];

  const res = evaluateSingleLine(line, products, stations);

  assert.equal(res.taktTimeSec, 54);
  assert.equal(res.baseDailyDemand, 1000);

  // Station 2: Active set = {P2 (0.3), P3 (0.2)}, sum(w_active) = 0.5
  const s2 = res.stations[1];
  assert.deepEqual(s2.activeProductIds, ['P2', 'P3']);
  assert.deepEqual(s2.skippedProductIds, ['P1']);

  // Active-only CT = (60*0.3 + 80*0.2) / 0.5 = (18 + 16) / 0.5 = 68s (NOT 34s!)
  assert.ok(Math.abs(s2.cycleTimeSec - 68) < 1e-6);
  // Active-only CO = (300*0.3 + 500*0.2) / 0.5 = 190 / 0.5 = 380s
  assert.ok(Math.abs(s2.changeoverSec - 380) < 1e-6);
  // Active-only Uptime = (90*0.3 + 100*0.2) / 0.5 = 47 / 0.5 = 94%
  assert.ok(Math.abs(s2.uptimePct - 94) < 1e-6);
  // Active-only Quality = (95*0.3 + 100*0.2) / 0.5 = 48.5 / 0.5 = 97%
  assert.ok(Math.abs(s2.qualityPct - 97) < 1e-6);

  // Full-plan Operators = 0*0.5 + 1.0*0.3 + 0.5*0.2 = 0.40 FTE
  assert.ok(Math.abs(s2.operators - 0.4) < 1e-6);
  // Full-plan WIP = 0*0.5 + 100*0.3 + 50*0.2 = 40 units
  assert.ok(Math.abs(s2.wipAfterStepUnits - 40) < 1e-6);

  // Effective CT = 68 / (0.94 * 0.97) = 74.5777...
  const expectedEffCt = 68 / (0.94 * 0.97);
  assert.ok(Math.abs(s2.effectiveCycleTimeSec - expectedEffCt) < 1e-6);

  // Total Weighted FTE: s1 = (1*0.5 + 1*0.3 + 0.5*0.2 = 0.9) + s2 (0.4) = 1.3
  assert.ok(Math.abs(res.totalWeightedFte - 1.3) < 1e-6);

  // Peak Shift Headcount: P1 = 1.0 + 0 = 1.0; P2 = 1.0 + 1.0 = 2.0; P3 = 0.5 + 0.5 = 1.0 -> Peak = 2.0
  assert.equal(res.peakShiftHeadcount, 2.0);
  assert.equal(res.peakShiftProductId, 'P2');
});

test('Part B: Sequential roll-up math (LT, VA, Bottleneck, FTE, Demand Propagation)', () => {
  const network: MultiLineNetwork = {
    id: 'seq-test',
    name: 'Sequential Test',
    description: '',
    updatedAt: '',
    options: { vaRollUpMode: 'sum_all', parallelLeadTimeMode: 'critical_path', yieldAdjustedDemand: false },
    lines: [
      { lineId: 'A', lineName: 'Line A', lineType: 'feeder_subassembly', shiftsPerDay: 1, netAvailableSecPerDay: 36000 },
      { lineId: 'B', lineName: 'Line B', lineType: 'main_assembly', shiftsPerDay: 1, netAvailableSecPerDay: 36000 },
    ],
    connections: [
      {
        id: 'e1',
        fromLineId: 'A',
        toLineId: 'B',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 500,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 1000,
      },
      {
        id: 'e2',
        fromLineId: 'B',
        toLineId: 'CUSTOMER',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 0,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 0,
      },
    ],
    productMix: [
      { lineId: 'A', productId: 'P1', productName: 'P1', dailyDemandUnits: 800 }, // Should be overridden by propagated B demand (1000)
      { lineId: 'B', productId: 'P1', productName: 'P1', dailyDemandUnits: 1000 },
    ],
    stationInputs: [
      {
        id: 'a1',
        lineId: 'A',
        stepOrder: 1,
        processName: 'A1',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 30, changeoverSec: 0, uptimePct: 100, qualityPct: 100, operators: 2, wipAfterStepUnits: 100 },
        },
      },
      {
        id: 'b1',
        lineId: 'B',
        stepOrder: 1,
        processName: 'B1',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 25, changeoverSec: 0, uptimePct: 100, qualityPct: 100, operators: 3, wipAfterStepUnits: 200 },
        },
      },
    ],
  };

  const res = evaluateMultiLineNetwork(network);

  // Demand propagation: A inherits 1000/day from B -> Takt = 36s for both
  assert.equal(res.linesById['A'].effectiveDailyDemand, 1000);
  assert.equal(res.linesById['A'].taktTimeSec, 36);
  assert.equal(res.linesById['B'].taktTimeSec, 36);

  // Line A LT = 30 + 100*36 = 3630s
  // Buffer LT = 500*36 + 1000 = 19000s
  // Line B LT = 25 + 200*36 = 7225s
  // Combined LT = 3630 + 19000 + 7225 = 29855s
  assert.equal(res.summary.combinedLeadTimeSec, 29855);
  assert.equal(res.summary.combinedVaSec, 55);
  assert.equal(res.summary.combinedBottleneckCtSec, 30);
  assert.equal(res.summary.totalWeightedFte, 5);
  assert.deepEqual(res.summary.criticalPathLineIds, ['A', 'B']);
});

test('Part B: Parallel split roll-up math (demand split, concurrent capacity CT, weighted VA, critical vs weighted LT)', () => {
  const network: MultiLineNetwork = {
    id: 'par-test',
    name: 'Parallel Test',
    description: '',
    updatedAt: '',
    options: { vaRollUpMode: 'sum_all', parallelLeadTimeMode: 'critical_path', yieldAdjustedDemand: false },
    lines: [
      { lineId: 'A', lineName: 'Parallel A', lineType: 'parallel_sister', shiftsPerDay: 1, netAvailableSecPerDay: 36000 },
      { lineId: 'B', lineName: 'Parallel B', lineType: 'parallel_sister', shiftsPerDay: 1, netAvailableSecPerDay: 36000 },
      { lineId: 'C', lineName: 'Downstream C', lineType: 'main_assembly', shiftsPerDay: 1, netAvailableSecPerDay: 36000 },
    ],
    connections: [
      {
        id: 'eA',
        fromLineId: 'A',
        toLineId: 'C',
        connectionType: 'parallel_split',
        splitRatioOrBomQty: 0.6,
        interLineWipUnits: 0,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 0,
      },
      {
        id: 'eB',
        fromLineId: 'B',
        toLineId: 'C',
        connectionType: 'parallel_split',
        splitRatioOrBomQty: 0.4,
        interLineWipUnits: 0,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 0,
      },
      {
        id: 'eC',
        fromLineId: 'C',
        toLineId: 'CUSTOMER',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 0,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 0,
      },
    ],
    productMix: [
      { lineId: 'A', productId: 'P1', productName: 'P1', dailyDemandUnits: 600 },
      { lineId: 'B', productId: 'P1', productName: 'P1', dailyDemandUnits: 400 },
      { lineId: 'C', productId: 'P1', productName: 'P1', dailyDemandUnits: 1000 },
    ],
    stationInputs: [
      {
        id: 'sa',
        lineId: 'A',
        stepOrder: 1,
        processName: 'A1',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 60, changeoverSec: 0, uptimePct: 100, qualityPct: 100, operators: 2, wipAfterStepUnits: 60 },
        },
      },
      {
        id: 'sb',
        lineId: 'B',
        stepOrder: 1,
        processName: 'B1',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 90, changeoverSec: 0, uptimePct: 100, qualityPct: 100, operators: 2, wipAfterStepUnits: 80 },
        },
      },
      {
        id: 'sc',
        lineId: 'C',
        stepOrder: 1,
        processName: 'C1',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 30, changeoverSec: 0, uptimePct: 100, qualityPct: 100, operators: 1, wipAfterStepUnits: 100 },
        },
      },
    ],
  };

  const res = evaluateMultiLineNetwork(network);

  assert.equal(res.linesById['A'].effectiveDailyDemand, 600);
  assert.equal(res.linesById['B'].effectiveDailyDemand, 400);
  assert.equal(res.summary.parallelGroups.length, 1);

  const pg = res.summary.parallelGroups[0];
  // 1 / (1/60 + 1/90) = 36s
  assert.ok(Math.abs(pg.combinedParallelCtSec - 36) < 1e-6);
  // Demand-weighted VA across A (60s * 0.6) and B (90s * 0.4) = 36 + 36 = 72s
  assert.ok(Math.abs(pg.groupVaSec - 72) < 1e-6);
  // Combined VA = 72 + 30 (C) = 102s
  assert.ok(Math.abs(res.summary.combinedVaSec - 102) < 1e-6);
  // Combined FTE = 2 + 2 + 1 = 5
  assert.equal(res.summary.totalWeightedFte, 5);
  // Combined bottleneck CT = max(36 parallel, 30 C) = 36s
  assert.ok(Math.abs(res.summary.combinedBottleneckCtSec - 36) < 1e-6);

  // LT A = 60 + 60*(36000/600=60) = 3660s; LT B = 90 + 80*(36000/400=90) = 7290s; LT C = 30 + 100*36 = 3630s
  // Critical path LT = max(3660, 7290) + 3630 = 10920s
  assert.equal(res.summary.combinedLeadTimeSec, 10920);

  // Test demand-weighted parallel LT toggle
  const weightedRes = evaluateMultiLineNetwork({
    ...network,
    options: { ...network.options, parallelLeadTimeMode: 'demand_weighted' },
  });
  const expectedWeightedIncoming = 3660 * 0.6 + 7290 * 0.4; // 2196 + 2916 = 5112
  assert.ok(Math.abs(weightedRes.summary.combinedLeadTimeSec - (expectedWeightedIncoming + 3630)) < 1e-6);
});

test('Part B: Converging merge roll-up, BOM demand propagation, VA toggle, and feeder starvation alert on default EGR network', () => {
  const [egrNetwork] = createDefaultMultiLineNetworks();
  const res = evaluateMultiLineNetwork(egrNetwork);

  assert.equal(res.summary.customerDailyDemand, 1000);
  assert.equal(res.summary.customerTaktSec, 81);
  assert.equal(res.linesById['L1_ACT'].taktTimeSec, 81);
  assert.equal(res.linesById['L2_EMEGR'].taktTimeSec, 67.5);
  assert.equal(res.linesById['L3_MOD2'].taktTimeSec, 81);

  // L2_EMEGR OP-30 CT = 68*0.5 + 72*0.3 + 75*0.2 = 34 + 21.6 + 15 = 70.6s > 67.5s Takt -> Starvation alert!
  assert.ok(Math.abs(res.linesById['L2_EMEGR'].bottleneckCtSec - 70.6) < 1e-6);
  assert.equal(res.summary.hasStarvationRisk, true);
  assert.ok(
    res.summary.synchronizationAlerts.some(
      (a) => a.lineId === 'L2_EMEGR' && a.severity === 'critical' && a.downstreamLineIds.includes('L3_MOD2')
    )
  );

  // Critical path VA mode should be strictly less than sum_all VA mode (since sum_all includes both converging feeders)
  const critVaRes = evaluateMultiLineNetwork({
    ...egrNetwork,
    options: { ...egrNetwork.options, vaRollUpMode: 'critical_path' },
  });
  assert.ok(critVaRes.summary.combinedVaSec < res.summary.combinedVaSec);

  // Projecting a line to single-line ValueStreamMap works cleanly
  const projected = projectLineToValueStreamMap(res.linesById['L1_ACT'], egrNetwork);
  assert.equal(projected.processes.length, 5);
  assert.equal(projected.buffers.length, 6);
  assert.equal(projected.demand.dailyDemandUnits, 1000);
});
