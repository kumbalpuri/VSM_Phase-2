import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyKaizenActionToFutureState,
  autoDetectSsmOpportunities,
  calculateSsmMetrics,
  cloneSsmCurrentToFuture,
  compareSsmStates,
  convertFromMinutes,
  convertToMinutes,
  normalizeDailyDemand,
} from './calculations';
import { createSsmProjectFromPreset } from './presets';
import { SsmStateData } from '../../types/ssm';

test('normalizeDailyDemand converts day, week, and month periods accurately', () => {
  assert.equal(normalizeDailyDemand(100, 'day', 5), 100);
  assert.equal(normalizeDailyDemand(250, 'week', 5), 50);
  const monthly = normalizeDailyDemand(433.3, 'month', 5);
  assert.ok(Math.abs(monthly - 20) < 0.05);
});

test('smart time unit conversions round-trip cleanly across sec, min, hrs, days', () => {
  assert.equal(convertToMinutes(90, 'sec', 8), 1.5);
  assert.equal(convertToMinutes(2, 'hrs', 8), 120);
  assert.equal(convertToMinutes(1, 'days', 8), 480);
  assert.equal(convertFromMinutes(480, 'days', 8), 1);
  assert.equal(convertFromMinutes(120, 'hrs', 8), 2);
});

test('parallel branches use Math.max lead time so concurrent work is not double-counted', () => {
  const parallelState: SsmStateData = {
    profile: {
      ssmTitle: 'Parallel Approval Test',
      organization: 'Test Org',
      serviceFamily: 'HR',
      stateType: 'current',
      customerType: 'internal',
      customerName: 'Staff',
      serviceTrigger: 'Start',
      serviceEndEvent: 'End',
      workUnitName: 'Cases',
      demandVolume: 10,
      demandPeriod: 'day',
      workingDaysPerWeek: 5,
      netOperatingHrsPerDay: 8,
      targetSlaHrs: 12,
    },
    roles: [
      { roleId: 'R1', roleName: 'HR', department: 'HR', totalHeadcountFte: 1, pctTimeOnThisService: 100 },
      { roleId: 'R2', roleName: 'IT', department: 'IT', totalHeadcountFte: 1, pctTimeOnThisService: 100 },
    ],
    systems: [
      { systemId: 'SYS1', systemName: 'Workday', integrationLevel: 'api_integrated', systemUptimePct: 99.9 },
    ],
    steps: [
      { stepId: 'S01', stepOrder: 1, stepName: 'Intake', roleId: 'R1', stepType: 'task', valueClass: 'VA', processTimeMin: 10, waitTimeMin: 20, backlogQueueUnits: 2, pctCompleteAccurate: 100, reworkEffortMin: 0, batchSize: 1, assignedFte: 1, primarySystemId: 'SYS1', executionMode: 'manual' },
      { stepId: 'S02', stepOrder: 2, stepName: 'IT Provision (Long Branch)', roleId: 'R2', stepType: 'task', valueClass: 'VA', processTimeMin: 30, waitTimeMin: 150, backlogQueueUnits: 5, pctCompleteAccurate: 100, reworkEffortMin: 0, batchSize: 1, assignedFte: 1, primarySystemId: 'SYS1', executionMode: 'manual' },
      { stepId: 'S03', stepOrder: 3, stepName: 'Payroll Setup (Short Branch)', roleId: 'R1', stepType: 'task', valueClass: 'BNVA', processTimeMin: 20, waitTimeMin: 60, backlogQueueUnits: 3, pctCompleteAccurate: 100, reworkEffortMin: 0, batchSize: 1, assignedFte: 1, primarySystemId: 'SYS1', executionMode: 'manual' },
      { stepId: 'S04', stepOrder: 4, stepName: 'Close', roleId: 'R1', stepType: 'task', valueClass: 'VA', processTimeMin: 10, waitTimeMin: 10, backlogQueueUnits: 1, pctCompleteAccurate: 100, reworkEffortMin: 0, batchSize: 1, assignedFte: 1, primarySystemId: 'SYS1', executionMode: 'manual' },
    ],
    handoffs: [
      { id: 'h1', fromStepId: 'S01', toStepId: 'S02', flowType: 'parallel', trafficSplitPct: 100, handoffChannel: 'API', transferDelayMin: 10 },
      { id: 'h2', fromStepId: 'S01', toStepId: 'S03', flowType: 'parallel', trafficSplitPct: 100, handoffChannel: 'API', transferDelayMin: 5 },
      { id: 'h3', fromStepId: 'S02', toStepId: 'S04', flowType: 'sequential', trafficSplitPct: 100, handoffChannel: 'API', transferDelayMin: 0 },
      { id: 'h4', fromStepId: 'S03', toStepId: 'S04', flowType: 'sequential', trafficSplitPct: 100, handoffChannel: 'API', transferDelayMin: 0 },
    ],
    kaizenLog: [],
  };

  const m = calculateSsmMetrics(parallelState);
  // S01 (30) + max(S02 branch: 10+180+20 = 210, S03 branch: 5+80+20 = 105) = 240 min
  assert.equal(m.totalLeadTimeMin, 240);
  assert.equal(m.vaMin, 50); // S01(10) + S02(30) + S04(10)
  assert.equal(m.bnvaMin, 20); // S03(20)
  assert.equal(m.rolledCaPct, 100);
  assert.equal(m.slaStatus, 'On Track');
});

test('conditional split weighting, Rolled %C&A, Role Utilization, and %C&A=0 guard work accurately', () => {
  const proj = createSsmProjectFromPreset('procurement_p2p');
  const m = calculateSsmMetrics(proj.currentState);

  assert.equal(m.dailyDemand, 42); // 210 / 5
  assert.ok(Math.abs(m.taktTimeMin - 480 / 42) < 0.05);
  assert.ok(m.totalLeadTimeMin > 0);
  assert.ok(m.worstCaseCriticalPathMin >= m.totalLeadTimeMin);
  assert.ok(m.rolledCaPct > 50 && m.rolledCaPct < 80); // 0.78*0.88*0.92*0.95*0.97 * 100 = 58.2%
  assert.equal(m.totalHandoffs, 4); // cross-role non-rework edges
  assert.equal(m.slaStatus, 'Breached'); // > 24h SLA

  // Test %C&A = 0 clamp guard (no Infinity / NaN)
  const zeroCaState: SsmStateData = JSON.parse(JSON.stringify(proj.currentState));
  zeroCaState.steps[0].pctCompleteAccurate = 0;
  const zeroMetrics = calculateSsmMetrics(zeroCaState);
  assert.ok(Number.isFinite(zeroMetrics.roleUtilizations[0].roleUtilizationPct));
  assert.equal(zeroMetrics.rolledCaPct, 0);
});

test('auto-detection and Future State Kaizen simulator produce positive improvement deltas', () => {
  const proj = createSsmProjectFromPreset('procurement_p2p');
  const opps = autoDetectSsmOpportunities(proj.currentState);
  assert.ok(opps.length >= 3, 'Should detect waiting, low %C&A, and NVA opportunities');

  let future = cloneSsmCurrentToFuture(proj.currentState);
  for (const k of future.kaizenLog) {
    future = applyKaizenActionToFutureState(proj.currentState, future, k.kaizenId, true);
  }
  const cmp = compareSsmStates(proj.currentState, future);
  assert.ok(cmp.deltas.leadTimeMinReduction > 0, 'Lead time should decrease in future state');
  assert.ok(cmp.deltas.pceGainPts > 0, 'PCE should increase in future state');
  assert.ok(cmp.deltas.rolledCaGainPts > 0, 'Rolled %C&A should improve in future state');
});
