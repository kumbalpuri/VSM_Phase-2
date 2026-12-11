import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultiLineNetworkFromSingleLines,
  buildPortfolioKpiSummary,
  buildSingleLineKpiJourney,
  buildSsmKpiJourney,
  createMultiLineFutureClone,
  generateDefaultConnectionsForLines,
  promoteMultiLineFutureToCurrent,
  promoteSingleLineFutureToCurrent,
  promoteSsmFutureToCurrent,
} from './vsmEvolution';
import { evaluateMultiLineNetwork } from './multiLineMath';
import { createSsmProjectFromPreset } from '../modules/ssm/presets';
import { cloneSsmCurrentToFuture } from '../modules/ssm/calculations';
import { ValueStreamMap } from '../types/vsm';

function makeSampleSingleLineMap(
  id: string,
  title: string,
  trackingNumber: string,
  dailyDemand: number,
  ctSec: number,
  wipQty: number
): ValueStreamMap {
  return {
    id,
    projectType: 'product_vsm',
    trackingNumber,
    revisionNumber: 1,
    title,
    organization: 'Powertrain Plant 2',
    productFamily: `${title} Family`,
    author: 'Lean Lead',
    version: 1,
    stateType: 'current',
    createdAt: '2026-01-10T00:00:00.000Z',
    updatedAt: '2026-01-10T00:00:00.000Z',
    demand: {
      customerName: 'OEM Customer',
      dailyDemandUnits: dailyDemand,
      shiftsPerDay: 2,
      hoursPerShift: 8,
      breaksCount: 2,
      breakMinutesEach: 15,
      shippingFrequency: 'Daily',
      shippingHoldingDays: 2,
      isCustomOrder: false,
    },
    supplier: {
      supplierName: 'Tier-1 Foundry',
      procurementWaitingDays: 2,
      deliveryLeadTimeDays: 3,
      transportMode: 'truck',
      rawMaterialStockUnits: dailyDemand * 3,
    },
    informationFlow: {
      controlDepartment: 'Production Control',
      orderReceptionChannel: 'Electronic EDI/Web',
      hasDatabaseStorage: true,
      createBuyingList: true,
      preliminaryScheduleDays: 2,
      weeklySchedule: true,
      scheduleDistribution: 'Floor Supervisors',
      scheduleFrequency: 'Daily',
    },
    processes: [
      {
        id: `${id}-p1`,
        order: 1,
        name: 'OP-10 Machining',
        type: 'dedicated',
        cycleTimeSeconds: ctSec,
        changeoverSeconds: 300,
        uptimePercent: 94,
        qualityPercent: 98,
        operatorsCount: 1,
      },
      {
        id: `${id}-p2`,
        order: 2,
        name: 'OP-20 Assembly & Test',
        type: 'dedicated',
        cycleTimeSeconds: ctSec + 6,
        changeoverSeconds: 180,
        uptimePercent: 96,
        qualityPercent: 99,
        operatorsCount: 1,
      },
    ],
    buffers: [
      {
        id: `${id}-b1`,
        afterProcessId: `${id}-p1`,
        wipQuantity: wipQty,
        calculatedDays: wipQty / dailyDemand,
        flowType: 'push',
      },
    ],
    kaizenBursts: [],
  };
}

test('buildMultiLineNetworkFromSingleLines connects 2 existing single-line VSMs and evaluates cleanly', () => {
  const feeder = makeSampleSingleLineMap('m1', 'Actuator Sub-Assy', 'A12', 1000, 34, 400);
  const main = makeSampleSingleLineMap('m2', 'Module Main Line', 'B34', 1000, 38, 300);

  const defaultEdges = generateDefaultConnectionsForLines([
    { lineId: 'L1_ACT', lineType: 'feeder_subassembly', dailyDemand: 1000 },
    { lineId: 'L2_MOD', lineType: 'main_assembly', dailyDemand: 1000 },
  ]);

  assert.ok(
    defaultEdges.some(
      (e) => e.fromLineId === 'L1_ACT' && e.toLineId === 'L2_MOD' && e.connectionType === 'converging_merge'
    )
  );

  const network = buildMultiLineNetworkFromSingleLines({
    name: 'Actuator + Module Integrated Line',
    facility: 'Powertrain Plant 2',
    selectedLines: [
      { map: feeder, lineId: 'L1_ACT', lineName: 'Actuator Sub-Assy', lineType: 'feeder_subassembly' },
      { map: main, lineId: 'L2_MOD', lineName: 'Module Main Line', lineType: 'main_assembly' },
    ],
    connections: defaultEdges,
  });

  assert.equal(network.lines.length, 2);
  assert.equal(network.stationInputs.length, 4);
  assert.equal(network.lines[0].netAvailableSecPerDay, 54000);
  assert.equal(network.revisionNumber, 1);
  assert.ok(network.trackingNumber && network.trackingNumber.length === 3);

  const evalRes = evaluateMultiLineNetwork(network);
  assert.equal(evalRes.orderedLines.length, 2);
  assert.ok(evalRes.summary.combinedLeadTimeSec > 0);
  assert.ok(evalRes.summary.combinedVaSec > 0);
  assert.equal(evalRes.summary.customerDailyDemand, 1000);
});

test('promoteSingleLineFutureToCurrent archives old Current VSM, promotes Future to Current, and updates KPI journey', () => {
  const current = makeSampleSingleLineMap('m1', 'Stator Winding', 'ST1', 500, 50, 1500);
  const future: ValueStreamMap = {
    ...JSON.parse(JSON.stringify(current)),
    id: 'm1-fut',
    stateType: 'future',
    parentMapId: 'm1',
    trackingNumber: undefined,
    supplier: {
      ...current.supplier,
      rawMaterialStockUnits: 500, // 1 day instead of 3 days
    },
    buffers: [
      {
        ...current.buffers[0],
        wipQuantity: 250, // 0.5 day instead of 3 days
        flowType: 'pull_kanban',
      },
    ],
  };

  const { nextCurrent, nextFuture, archivedSnapshot } = promoteSingleLineFutureToCurrent(
    current,
    future,
    {
      cycleLabel: 'Q1 Review — Cycle 1',
      reviewer: 'Plant Lean Lead',
      reviewNotes: 'Implemented supermarket pull and cut raw material stock.',
      initializeNextFuture: true,
    }
  );

  assert.equal(nextCurrent.id, 'm1');
  assert.equal(nextCurrent.trackingNumber, 'ST1');
  assert.equal(nextCurrent.stateType, 'current');
  assert.equal(nextCurrent.revisionNumber, 2);
  assert.equal(nextCurrent.reviewHistory?.length, 1);
  assert.equal(archivedSnapshot.revisionNumber, 1);
  assert.ok(nextFuture !== null);
  assert.equal(nextFuture?.parentMapId, 'm1');
  assert.equal(nextFuture?.stateType, 'future');

  const journey = buildSingleLineKpiJourney(nextCurrent, nextFuture);
  assert.equal(journey.points.length, 3); // Rev 1, Rev 2 (Current), Target Future
  assert.equal(journey.reviewCyclesCompleted, 1);
  assert.ok(journey.leadTimeReductionPct > 0, 'Expected positive lead time reduction after promotion');
  assert.ok(journey.currentLeadTimeDays < journey.baselineLeadTimeDays);

  const summary = buildPortfolioKpiSummary([journey]);
  assert.equal(summary.totalProjects, 1);
  assert.equal(summary.totalCompletedReviews, 1);
  assert.ok(summary.avgLeadTimeReductionPct > 0);
});

test('promoteMultiLineFutureToCurrent archives old Multi-Line state and creates next future clone', () => {
  const lineA = makeSampleSingleLineMap('m1', 'Line A', 'AA1', 800, 30, 500);
  const lineB = makeSampleSingleLineMap('m2', 'Line B', 'BB2', 800, 35, 400);
  const net = buildMultiLineNetworkFromSingleLines({
    name: 'Dual Line Flow',
    facility: 'Plant 1',
    selectedLines: [
      { map: lineA, lineId: 'L1', lineName: 'Line A', lineType: 'feeder_subassembly' },
      { map: lineB, lineId: 'L2', lineName: 'Line B', lineType: 'main_assembly' },
    ],
    connections: generateDefaultConnectionsForLines([
      { lineId: 'L1', lineType: 'feeder_subassembly', dailyDemand: 800 },
      { lineId: 'L2', lineType: 'main_assembly', dailyDemand: 800 },
    ]),
  });

  net.futureNetwork = createMultiLineFutureClone(net);

  const { nextNetwork, archivedSnapshot } = promoteMultiLineFutureToCurrent(net, {
    cycleLabel: 'Cycle 1 Review',
    reviewer: 'Ops Director',
    reviewNotes: 'Reduced inter-line supermarket WIP by 45%.',
    initializeNextFuture: true,
  });

  assert.equal(nextNetwork.revisionNumber, 2);
  assert.equal(nextNetwork.reviewHistory?.length, 1);
  assert.ok(nextNetwork.futureNetwork !== null);
  assert.ok(archivedSnapshot.metrics.leadTimeDays > 0);
});

test('promoteSsmFutureToCurrent archives Service SSM baseline and tracks progression', () => {
  const ssm = createSsmProjectFromPreset('procurement_p2p', []);
  const fut = cloneSsmCurrentToFuture(ssm.currentState);
  // Simulate cutting wait time in half on step 3
  fut.steps = fut.steps.map((s) =>
    s.stepId === 'S03' ? { ...s, waitTimeMin: Math.round(s.waitTimeMin * 0.25) } : s
  );
  ssm.futureState = fut;

  const { nextProject } = promoteSsmFutureToCurrent(ssm, {
    cycleLabel: 'P2P Cycle 1',
    reviewer: 'Shared Services Lead',
    reviewNotes: 'Automated Finance PO approval workflow.',
    initializeNextFuture: true,
  });

  assert.equal(nextProject.revisionNumber, 2);
  assert.equal(nextProject.reviewHistory?.length, 1);
  assert.ok(nextProject.futureState !== null);

  const journey = buildSsmKpiJourney(nextProject);
  assert.equal(journey.points.length, 3);
  assert.ok(journey.leadTimeReductionPct > 0);
});
