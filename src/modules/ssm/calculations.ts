/**
 * Universal Service Stream Mapping (Service SSM) Calculation & Diagnostic Engine
 * Pure, deterministic functions for demand normalization, path weighting,
 * parallel/conditional/rework lead time, PCE %, Rolled %C&A, Role FTE utilization,
 * SLA evaluation, bottleneck/waste auto-detection, and Future State simulation.
 */

import {
  SsmAutoDetectedOpportunity,
  SsmCalculatedMetrics,
  SsmComparisonMetrics,
  SsmHandoff,
  SsmKaizenItem,
  SsmRoleUtilization,
  SsmSlaStatus,
  SsmStateData,
  SsmStep,
  SsmStepMetrics,
  SsmTimeUnit,
  SsmValidationIssue,
} from '../../types/ssm';

export function roundSsm(val: number, decimals = 2): number {
  if (!Number.isFinite(val)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function convertToMinutes(value: number, unit: SsmTimeUnit, netOperatingHrsPerDay = 8): number {
  const safeVal = Number.isFinite(value) ? Math.max(0, value) : 0;
  switch (unit) {
    case 'sec':
      return safeVal / 60;
    case 'min':
      return safeVal;
    case 'hrs':
      return safeVal * 60;
    case 'days':
      return safeVal * Math.max(1, netOperatingHrsPerDay) * 60;
    default:
      return safeVal;
  }
}

export function convertFromMinutes(minutes: number, unit: SsmTimeUnit, netOperatingHrsPerDay = 8): number {
  const safeMin = Number.isFinite(minutes) ? Math.max(0, minutes) : 0;
  switch (unit) {
    case 'sec':
      return roundSsm(safeMin * 60, 1);
    case 'min':
      return roundSsm(safeMin, 2);
    case 'hrs':
      return roundSsm(safeMin / 60, 2);
    case 'days':
      return roundSsm(safeMin / (Math.max(1, netOperatingHrsPerDay) * 60), 2);
    default:
      return roundSsm(safeMin, 2);
  }
}

export function formatMinutesSmart(minutes: number, netOperatingHrsPerDay = 8): string {
  const safe = Number.isFinite(minutes) ? Math.max(0, minutes) : 0;
  if (safe === 0) return '0m';
  if (safe < 1) return `${roundSsm(safe * 60, 0)}s`;
  if (safe < 90) return `${roundSsm(safe, 1)}m`;
  const hrs = safe / 60;
  if (hrs < netOperatingHrsPerDay * 1.5) return `${roundSsm(hrs, 1)}h`;
  const days = hrs / Math.max(1, netOperatingHrsPerDay);
  return `${roundSsm(days, 1)}d`;
}

export function normalizeDailyDemand(
  demandVolume: number,
  demandPeriod: 'day' | 'week' | 'month',
  workingDaysPerWeek: number
): number {
  const vol = Math.max(0, Number.isFinite(demandVolume) ? demandVolume : 0);
  const wdpw = Math.max(1, Number.isFinite(workingDaysPerWeek) ? workingDaysPerWeek : 5);
  if (demandPeriod === 'day') return vol;
  if (demandPeriod === 'week') return vol / wdpw;
  return vol / (wdpw * 4.333);
}

/**
 * Generates clean sequential handoffs for steps if none are defined yet.
 */
export function generateDefaultSequentialHandoffs(
  steps: SsmStep[],
  existingHandoffs: SsmHandoff[] = []
): SsmHandoff[] {
  const sorted = [...steps].sort((a, b) => a.stepOrder - b.stepOrder);
  const byPair = new Map<string, SsmHandoff>();
  existingHandoffs.forEach((h) => {
    byPair.set(`${h.fromStepId}->${h.toStepId}:${h.flowType}`, h);
  });

  const nonSeq = existingHandoffs.filter((h) => h.flowType !== 'sequential');
  const seq: SsmHandoff[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const from = sorted[i];
    const to = sorted[i + 1];
    const existing =
      byPair.get(`${from.stepId}->${to.stepId}:sequential`) ||
      existingHandoffs.find(
        (h) => h.fromStepId === from.stepId && h.toStepId === to.stepId && h.flowType === 'sequential'
      );

    // Skip auto-creating sequential edge if from already splits via parallel/conditional
    const hasCustomForward = nonSeq.some(
      (h) => h.fromStepId === from.stepId && (h.flowType === 'parallel' || h.flowType === 'conditional')
    );
    if (hasCustomForward && !existing) continue;

    seq.push(
      existing || {
        id: `hf-${from.stepId}-${to.stepId}`,
        fromStepId: from.stepId,
        toStepId: to.stepId,
        flowType: 'sequential',
        trafficSplitPct: 100,
        handoffChannel: from.primarySystemId === to.primarySystemId ? 'ERP' : 'Email',
        transferDelayMin: from.roleId === to.roleId ? 0 : 15,
      }
    );
  }

  return [...seq, ...nonSeq];
}

/**
 * Computes expected visit weight (`pathWeight`) for each active step via topological DAG traversal.
 * - Root nodes start at weight 1.0
 * - Sequential edges carry 100% of predecessor weight
 * - Parallel edges carry 100% of predecessor weight to each concurrent branch
 * - Conditional edges carry (trafficSplitPct / 100) * predecessor weight
 * - Converging parallel branches merge back to max(branch weights) rather than summing > 1.0
 */
function computePathWeights(
  activeSteps: SsmStep[],
  forwardEdges: SsmHandoff[]
): Map<string, number> {
  const weights = new Map<string, number>();
  const stepMap = new Map(activeSteps.map((s) => [s.stepId, s]));
  const inEdges = new Map<string, SsmHandoff[]>();
  const outEdges = new Map<string, SsmHandoff[]>();

  activeSteps.forEach((s) => {
    inEdges.set(s.stepId, []);
    outEdges.set(s.stepId, []);
  });

  forwardEdges.forEach((e) => {
    if (!stepMap.has(e.fromStepId) || !stepMap.has(e.toStepId)) return;
    if (e.fromStepId === e.toStepId) return;
    outEdges.get(e.fromStepId)!.push(e);
    inEdges.get(e.toStepId)!.push(e);
  });

  // Order by stepOrder (respecting DAG topology)
  const ordered = [...activeSteps].sort((a, b) => a.stepOrder - b.stepOrder);
  const inDegree = new Map<string, number>();
  ordered.forEach((s) => inDegree.set(s.stepId, inEdges.get(s.stepId)!.length));

  const queue: SsmStep[] = ordered.filter((s) => (inDegree.get(s.stepId) || 0) === 0);
  const topoOrder: SsmStep[] = [];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr.stepId)) continue;
    visited.add(curr.stepId);
    topoOrder.push(curr);
    for (const edge of outEdges.get(curr.stepId) || []) {
      const nextDeg = (inDegree.get(edge.toStepId) || 1) - 1;
      inDegree.set(edge.toStepId, nextDeg);
      if (nextDeg <= 0) {
        const target = stepMap.get(edge.toStepId);
        if (target && !visited.has(target.stepId)) {
          queue.push(target);
        }
      }
    }
  }
  // Append any remaining steps (e.g., if user drew an accidental cycle)
  ordered.forEach((s) => {
    if (!visited.has(s.stepId)) topoOrder.push(s);
  });

  topoOrder.forEach((s) => {
    const incoming = inEdges.get(s.stepId) || [];
    if (incoming.length === 0) {
      weights.set(s.stepId, 1.0);
      return;
    }

    // Group incoming edges: parallel merges take max; conditional/sequential sum clamped to 1.0
    const allFromParallelBranch =
      incoming.length > 1 &&
      incoming.every((e) => {
        const predIn = inEdges.get(e.fromStepId) || [];
        return (
          e.flowType === 'parallel' ||
          predIn.some((pe) => pe.flowType === 'parallel')
        );
      });

    if (allFromParallelBranch) {
      const maxW = Math.max(
        ...incoming.map((e) => {
          const pw = weights.get(e.fromStepId) ?? 1.0;
          const mult = e.flowType === 'conditional' ? Math.max(0, e.trafficSplitPct) / 100 : 1.0;
          return pw * mult;
        })
      );
      weights.set(s.stepId, Math.min(1.0, Math.max(0, maxW)));
    } else {
      const sumW = incoming.reduce((acc, e) => {
        const pw = weights.get(e.fromStepId) ?? 1.0;
        const mult = e.flowType === 'conditional' ? Math.max(0, e.trafficSplitPct) / 100 : 1.0;
        return acc + pw * mult;
      }, 0);
      weights.set(s.stepId, Math.min(1.0, Math.max(0, sumW)));
    }
  });

  return weights;
}

/**
 * Evaluates Critical-Path-Aware Expected Lead Time and Worst-Case Lead Time
 * across sequential, parallel (Math.max), and conditional (weighted avg / max) DAG paths.
 */
function computeGraphLeadTimes(
  activeSteps: SsmStep[],
  forwardEdges: SsmHandoff[],
  nodeSelfLeadTime: Map<string, number>
): { expectedLeadTimeMin: number; worstCaseLeadTimeMin: number } {
  if (activeSteps.length === 0) {
    return { expectedLeadTimeMin: 0, worstCaseLeadTimeMin: 0 };
  }

  const stepMap = new Map(activeSteps.map((s) => [s.stepId, s]));
  const outEdges = new Map<string, SsmHandoff[]>();
  const inDegree = new Map<string, number>();

  activeSteps.forEach((s) => {
    outEdges.set(s.stepId, []);
    inDegree.set(s.stepId, 0);
  });

  forwardEdges.forEach((e) => {
    if (!stepMap.has(e.fromStepId) || !stepMap.has(e.toStepId)) return;
    if (e.fromStepId === e.toStepId) return;
    outEdges.get(e.fromStepId)!.push(e);
    inDegree.set(e.toStepId, (inDegree.get(e.toStepId) || 0) + 1);
  });

  // Memoized DFS from each node to terminal end (guarded against cycles)
  const expectedMemo = new Map<string, number>();
  const worstMemo = new Map<string, number>();

  const evalExpectedFrom = (stepId: string, stack: Set<string>): number => {
    if (expectedMemo.has(stepId)) return expectedMemo.get(stepId)!;
    if (stack.has(stepId)) return 0;
    stack.add(stepId);

    const selfLt = nodeSelfLeadTime.get(stepId) || 0;
    const edges = outEdges.get(stepId) || [];
    let downstream = 0;

    if (edges.length === 0) {
      downstream = 0;
    } else if (edges.some((e) => e.flowType === 'parallel')) {
      // Parallel fork: take Math.max(branchLeadTimes) so concurrent work is NOT double-counted
      downstream = Math.max(
        ...edges.map(
          (e) => Math.max(0, e.transferDelayMin || 0) + evalExpectedFrom(e.toStepId, new Set(stack))
        )
      );
    } else if (edges.some((e) => e.flowType === 'conditional')) {
      // Conditional split: traffic-split-weighted average of branches
      const totalPct = edges.reduce((acc, e) => acc + Math.max(0, e.trafficSplitPct || 0), 0);
      const norm = totalPct > 0 ? totalPct : edges.length * 100;
      downstream = edges.reduce((acc, e) => {
        const w = totalPct > 0 ? Math.max(0, e.trafficSplitPct || 0) / norm : 1 / edges.length;
        const branchLt =
          Math.max(0, e.transferDelayMin || 0) + evalExpectedFrom(e.toStepId, new Set(stack));
        return acc + w * branchLt;
      }, 0);
    } else {
      // Standard sequential (if multiple sequential edges exist, take max)
      downstream = Math.max(
        ...edges.map(
          (e) => Math.max(0, e.transferDelayMin || 0) + evalExpectedFrom(e.toStepId, new Set(stack))
        )
      );
    }

    const total = selfLt + downstream;
    expectedMemo.set(stepId, total);
    return total;
  };

  const evalWorstFrom = (stepId: string, stack: Set<string>): number => {
    if (worstMemo.has(stepId)) return worstMemo.get(stepId)!;
    if (stack.has(stepId)) return 0;
    stack.add(stepId);

    const selfLt = nodeSelfLeadTime.get(stepId) || 0;
    const edges = outEdges.get(stepId) || [];
    const downstream =
      edges.length === 0
        ? 0
        : Math.max(
            ...edges.map(
              (e) => Math.max(0, e.transferDelayMin || 0) + evalWorstFrom(e.toStepId, new Set(stack))
            )
          );

    const total = selfLt + downstream;
    worstMemo.set(stepId, total);
    return total;
  };

  const roots = activeSteps.filter((s) => (inDegree.get(s.stepId) || 0) === 0);
  const startNodes = roots.length > 0 ? roots : [[...activeSteps].sort((a, b) => a.stepOrder - b.stepOrder)[0]];

  // If multiple disconnected components exist without edges between them, sum disconnected chains
  // Otherwise take max across parallel start roots
  const hasAnyEdges = forwardEdges.some(
    (e) => stepMap.has(e.fromStepId) && stepMap.has(e.toStepId) && e.fromStepId !== e.toStepId
  );

  if (!hasAnyEdges) {
    const sumSelf = activeSteps.reduce((acc, s) => acc + (nodeSelfLeadTime.get(s.stepId) || 0), 0);
    return { expectedLeadTimeMin: sumSelf, worstCaseLeadTimeMin: sumSelf };
  }

  const expectedLeadTimeMin = Math.max(
    ...startNodes.map((r) => evalExpectedFrom(r.stepId, new Set()))
  );
  const worstCaseLeadTimeMin = Math.max(
    ...startNodes.map((r) => evalWorstFrom(r.stepId, new Set()))
  );

  return { expectedLeadTimeMin, worstCaseLeadTimeMin };
}

/**
 * Main Universal Service SSM Calculation Engine
 */
export function calculateSsmMetrics(state: SsmStateData): SsmCalculatedMetrics {
  const { profile, roles, systems, steps, handoffs } = state;
  const activeSteps = [...steps]
    .filter((s) => !s.eliminated)
    .sort((a, b) => a.stepOrder - b.stepOrder);
  const activeStepIds = new Set(activeSteps.map((s) => s.stepId));

  // 1. Normalized Daily Demand & Service Takt Time
  const dailyDemand = normalizeDailyDemand(
    profile.demandVolume,
    profile.demandPeriod,
    profile.workingDaysPerWeek
  );
  const netAvailableMinPerDay = Math.max(1, profile.netOperatingHrsPerDay || 8) * 60;
  const taktTimeMin = dailyDemand > 0 ? netAvailableMinPerDay / dailyDemand : 0;

  // Partition edges
  const activeHandoffs = handoffs.filter(
    (h) => activeStepIds.has(h.fromStepId) && activeStepIds.has(h.toStepId)
  );
  const forwardEdges = activeHandoffs.filter((h) => h.flowType !== 'rework');
  const reworkEdges = activeHandoffs.filter((h) => h.flowType === 'rework');

  // If user eliminated a middle step in Future State, bridge forward flow cleanly so graph stays connected
  const effectiveForwardEdges: SsmHandoff[] =
    forwardEdges.length > 0 || activeSteps.length <= 1
      ? forwardEdges
      : generateDefaultSequentialHandoffs(activeSteps, []);

  // 2. Path Weighting
  const pathWeights = computePathWeights(activeSteps, effectiveForwardEdges);

  // Rework transfer delay lookup per source step
  const reworkDelayByStep = new Map<string, number>();
  reworkEdges.forEach((re) => {
    const curr = reworkDelayByStep.get(re.fromStepId) || 0;
    reworkDelayByStep.set(re.fromStepId, curr + Math.max(0, re.transferDelayMin || 0));
  });

  // Outgoing forward transfer delay weighted per step (for reporting)
  const forwardTransferDelayByStep = new Map<string, number>();
  effectiveForwardEdges.forEach((fe) => {
    const mult = fe.flowType === 'conditional' ? Math.max(0, fe.trafficSplitPct) / 100 : 1;
    const prev = forwardTransferDelayByStep.get(fe.fromStepId) || 0;
    forwardTransferDelayByStep.set(
      fe.fromStepId,
      prev + Math.max(0, fe.transferDelayMin || 0) * mult
    );
  });

  // 3. Per-step Touch, Wait, Rework & Effective Volume
  let vaMin = 0;
  let bnvaMin = 0;
  let nvaMin = 0;
  let totalWaitMin = 0;
  let totalTransferDelayMin = 0;
  let totalReworkMin = 0;
  let rolledCaFactor = 1.0;

  const nodeSelfLeadTime = new Map<string, number>();
  const stepMetrics: SsmStepMetrics[] = [];
  const stepMetricsById: Record<string, SsmStepMetrics> = {};

  steps
    .slice()
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .forEach((step) => {
      if (step.eliminated) {
        const zeroMetric: SsmStepMetrics = {
          stepId: step.stepId,
          stepOrder: step.stepOrder,
          stepName: step.stepName,
          roleId: step.roleId,
          valueClass: step.valueClass,
          pathWeight: 0,
          effectiveVolumePerDay: 0,
          defectRate: 0,
          expectedReworkMin: 0,
          weightedProcessMin: 0,
          weightedWaitMin: 0,
          weightedTransferDelayMin: 0,
          totalStepLeadTimeMin: 0,
          isEliminated: true,
        };
        stepMetrics.push(zeroMetric);
        stepMetricsById[step.stepId] = zeroMetric;
        return;
      }

      const pw = pathWeights.get(step.stepId) ?? 1.0;
      const pt = Math.max(0, step.processTimeMin || 0);
      const wt = Math.max(0, step.waitTimeMin || 0);
      const clampedCaPct = Math.min(100, Math.max(1, Number.isFinite(step.pctCompleteAccurate) ? step.pctCompleteAccurate : 100));
      const rawCaPct = Math.min(100, Math.max(0, Number.isFinite(step.pctCompleteAccurate) ? step.pctCompleteAccurate : 100));
      const defectRate = (100 - rawCaPct) / 100;
      const reworkDelay = reworkDelayByStep.get(step.stepId) || 0;
      const expectedReworkMin = defectRate * (Math.max(0, step.reworkEffortMin || 0) + reworkDelay);

      const weightedPt = pt * pw;
      const weightedWt = wt * pw;
      const weightedTransfer = (forwardTransferDelayByStep.get(step.stepId) || 0) * pw;
      const weightedRework = expectedReworkMin * pw;

      if (step.valueClass === 'VA') vaMin += weightedPt;
      else if (step.valueClass === 'BNVA') bnvaMin += weightedPt;
      else nvaMin += weightedPt;

      totalWaitMin += weightedWt;
      totalTransferDelayMin += weightedTransfer;
      totalReworkMin += weightedRework;

      // Rolled %C&A across active steps
      rolledCaFactor *= rawCaPct / 100;

      // Self lead time used in critical-path graph traversal
      const selfLt = wt + pt + expectedReworkMin;
      nodeSelfLeadTime.set(step.stepId, selfLt);

      // Guard against Pct_Complete_Accurate === 0 by clamping denominator to 1%
      const effectiveVolumePerDay = (dailyDemand * pw) / (clampedCaPct / 100);

      const sm: SsmStepMetrics = {
        stepId: step.stepId,
        stepOrder: step.stepOrder,
        stepName: step.stepName,
        roleId: step.roleId,
        valueClass: step.valueClass,
        pathWeight: roundSsm(pw, 3),
        effectiveVolumePerDay: roundSsm(effectiveVolumePerDay, 2),
        defectRate: roundSsm(defectRate, 4),
        expectedReworkMin: roundSsm(expectedReworkMin, 2),
        weightedProcessMin: roundSsm(weightedPt, 2),
        weightedWaitMin: roundSsm(weightedWt, 2),
        weightedTransferDelayMin: roundSsm(weightedTransfer, 2),
        totalStepLeadTimeMin: roundSsm(selfLt + (forwardTransferDelayByStep.get(step.stepId) || 0), 2),
        isEliminated: false,
      };
      stepMetrics.push(sm);
      stepMetricsById[step.stepId] = sm;
    });

  const totalTouchMin = vaMin + bnvaMin + nvaMin;

  // 4. Critical-Path-Aware Total Lead Time
  const { expectedLeadTimeMin, worstCaseLeadTimeMin } = computeGraphLeadTimes(
    activeSteps,
    effectiveForwardEdges,
    nodeSelfLeadTime
  );
  const totalLeadTimeMin = expectedLeadTimeMin;
  const totalLeadTimeHrs = totalLeadTimeMin / 60;
  const worstCaseCriticalPathHrs = worstCaseLeadTimeMin / 60;

  // 5. Process Cycle Efficiency (PCE %) & Rolled %C&A
  const pcePct = totalLeadTimeMin > 0 ? (vaMin / totalLeadTimeMin) * 100 : 0;
  const rolledCaPct = activeSteps.length > 0 ? rolledCaFactor * 100 : 100;

  // 6. Role FTE Utilization & Cost
  let totalDailyWorkloadMin = 0;
  let monthlyLaborCost = 0;
  let hasCostData = false;
  const workingDaysPerMonth = Math.max(1, profile.workingDaysPerWeek || 5) * 4.333;

  const roleUtilizations: SsmRoleUtilization[] = roles.map((role) => {
    const roleSteps = activeSteps.filter((s) => s.roleId === role.roleId);
    const workloadMin = roleSteps.reduce((acc, step) => {
      const sm = stepMetricsById[step.stepId];
      if (!sm) return acc;
      const pw = pathWeights.get(step.stepId) ?? 1.0;
      const rawCa = Math.min(100, Math.max(0, step.pctCompleteAccurate ?? 100));
      const clampedCa = Math.max(1, rawCa);
      const effVol = (dailyDemand * pw) / (clampedCa / 100);
      const defectRate = (100 - rawCa) / 100;
      const stepWork =
        effVol * Math.max(0, step.processTimeMin || 0) +
        dailyDemand * pw * defectRate * Math.max(0, step.reworkEffortMin || 0);
      return acc + stepWork;
    }, 0);

    const availMin =
      netAvailableMinPerDay *
      Math.max(0, role.totalHeadcountFte || 0) *
      (Math.max(0, role.pctTimeOnThisService || 0) / 100);
    const utilPct = availMin > 0 ? (workloadMin / availMin) * 100 : workloadMin > 0 ? 999 : 0;

    totalDailyWorkloadMin += workloadMin;
    const rate = Math.max(0, role.hourlyCostRate || 0);
    if (rate > 0) {
      hasCostData = true;
      monthlyLaborCost += (workloadMin / 60) * workingDaysPerMonth * rate;
    }

    return {
      roleId: role.roleId,
      roleName: role.roleName,
      department: role.department,
      totalHeadcountFte: role.totalHeadcountFte,
      pctTimeOnThisService: role.pctTimeOnThisService,
      hourlyCostRate: rate,
      roleWorkloadMinPerDay: roundSsm(workloadMin, 1),
      roleAvailableMinPerDay: roundSsm(availMin, 1),
      roleUtilizationPct: roundSsm(utilPct, 1),
      isBottleneck: utilPct >= 85,
      isOverloaded: utilPct > 100,
      stepCount: roleSteps.length,
    };
  });

  const bottleneckRole =
    roleUtilizations.length > 0
      ? [...roleUtilizations].sort((a, b) => b.roleUtilizationPct - a.roleUtilizationPct)[0]
      : null;

  // 7. Service Friction & SLA Counters
  const stepById = new Map(activeSteps.map((s) => [s.stepId, s]));
  const sysById = new Map(systems.map((s) => [s.systemId, s]));

  let totalHandoffs = 0;
  let systemSwitches = 0;
  let manualCopyPasteSwitches = 0;

  effectiveForwardEdges.forEach((edge) => {
    const fromStep = stepById.get(edge.fromStepId);
    const toStep = stepById.get(edge.toStepId);
    if (!fromStep || !toStep) return;
    if (fromStep.roleId !== toStep.roleId) {
      totalHandoffs += 1;
    }
    if (
      fromStep.primarySystemId &&
      toStep.primarySystemId &&
      fromStep.primarySystemId !== toStep.primarySystemId
    ) {
      systemSwitches += 1;
      const fromSys = sysById.get(fromStep.primarySystemId);
      const toSys = sysById.get(toStep.primarySystemId);
      if (
        fromSys?.integrationLevel === 'manual_copy_paste' ||
        toSys?.integrationLevel === 'manual_copy_paste' ||
        fromSys?.integrationLevel === 'standalone' ||
        toSys?.integrationLevel === 'standalone'
      ) {
        manualCopyPasteSwitches += 1;
      }
    }
  });

  const totalBacklogUnits = activeSteps.reduce(
    (acc, s) => acc + Math.max(0, s.backlogQueueUnits || 0),
    0
  );

  const targetSlaHrs = Math.max(0.01, profile.targetSlaHrs || 24);
  const slaRatioPct = (totalLeadTimeHrs / targetSlaHrs) * 100;
  let slaStatus: SsmSlaStatus = 'On Track';
  if (slaRatioPct > 100) slaStatus = 'Breached';
  else if (slaRatioPct > 90) slaStatus = 'At Risk';

  const totalAssignedFte = roles.reduce(
    (acc, r) => acc + Math.max(0, r.totalHeadcountFte || 0) * (Math.max(0, r.pctTimeOnThisService || 0) / 100),
    0
  );

  return {
    dailyDemand: roundSsm(dailyDemand, 2),
    netAvailableMinPerDay: roundSsm(netAvailableMinPerDay, 1),
    taktTimeMin: roundSsm(taktTimeMin, 2),

    vaMin: roundSsm(vaMin, 2),
    bnvaMin: roundSsm(bnvaMin, 2),
    nvaMin: roundSsm(nvaMin, 2),
    totalTouchMin: roundSsm(totalTouchMin, 2),

    totalWaitMin: roundSsm(totalWaitMin, 2),
    totalTransferDelayMin: roundSsm(totalTransferDelayMin, 2),
    totalReworkMin: roundSsm(totalReworkMin, 2),

    totalLeadTimeMin: roundSsm(totalLeadTimeMin, 2),
    totalLeadTimeHrs: roundSsm(totalLeadTimeHrs, 2),
    worstCaseCriticalPathMin: roundSsm(worstCaseLeadTimeMin, 2),
    worstCaseCriticalPathHrs: roundSsm(worstCaseCriticalPathHrs, 2),

    pcePct: roundSsm(pcePct, 2),
    rolledCaPct: roundSsm(rolledCaPct, 1),

    totalHandoffs,
    systemSwitches,
    manualCopyPasteSwitches,
    totalBacklogUnits: Math.round(totalBacklogUnits),
    reworkLoopCount: reworkEdges.length,

    slaStatus,
    slaRatioPct: roundSsm(slaRatioPct, 1),
    targetSlaHrs: roundSsm(targetSlaHrs, 2),

    totalAssignedFte: roundSsm(totalAssignedFte, 2),
    totalDailyWorkloadMin: roundSsm(totalDailyWorkloadMin, 1),
    monthlyLaborCost: roundSsm(monthlyLaborCost, 0),
    hasCostData,

    bottleneckRole,
    roleUtilizations,
    stepMetrics,
    stepMetricsById,
  };
}

/**
 * Auto-Detect Bottlenecks & Lean Service Wastes helper for Step 6 Canvas
 */
export function autoDetectSsmOpportunities(state: SsmStateData): SsmAutoDetectedOpportunity[] {
  const metrics = calculateSsmMetrics(state);
  const opportunities: SsmAutoDetectedOpportunity[] = [];
  const activeSteps = state.steps.filter((s) => !s.eliminated);
  const sysById = new Map(state.systems.map((s) => [s.systemId, s]));

  // 1. Highest Wait / Backlog Queue step
  const byWait = [...activeSteps].sort((a, b) => b.waitTimeMin - a.waitTimeMin);
  if (byWait[0] && byWait[0].waitTimeMin >= 60) {
    opportunities.push({
      id: `opp-wait-${byWait[0].stepId}`,
      linkedStepId: byWait[0].stepId,
      stepName: byWait[0].stepName,
      wasteCategory: 'Waiting',
      severity: 'high',
      problemSummary: `Longest queue wait (${formatMinutesSmart(byWait[0].waitTimeMin, state.profile.netOperatingHrsPerDay)}, ${byWait[0].backlogQueueUnits} ${state.profile.workUnitName} waiting).`,
      suggestedCountermeasure: 'Reduce batch release, introduce FIFO queue WIP cap, or parallelize approval.',
      suggestedActionType: 'Standardize',
    });
  }

  // 2. Lowest %C&A quality defect source
  const byLowCa = [...activeSteps]
    .filter((s) => s.pctCompleteAccurate < 90)
    .sort((a, b) => a.pctCompleteAccurate - b.pctCompleteAccurate);
  if (byLowCa[0]) {
    opportunities.push({
      id: `opp-ca-${byLowCa[0].stepId}`,
      linkedStepId: byLowCa[0].stepId,
      stepName: byLowCa[0].stepName,
      wasteCategory: 'Defects_Rework',
      severity: byLowCa[0].pctCompleteAccurate < 80 ? 'high' : 'medium',
      problemSummary: `Low quality pass rate (${byLowCa[0].pctCompleteAccurate}% C&A) causing ${byLowCa[0].reworkEffortMin}m rework per defect.`,
      suggestedCountermeasure: 'Add mandatory intake validation fields & poka-yoke checklist at source.',
      suggestedActionType: 'Standardize',
    });
  }

  // 3. Overloaded / Bottleneck Roles (>= 85% utilization)
  metrics.roleUtilizations
    .filter((r) => r.isBottleneck)
    .forEach((role) => {
      const heaviestStep = activeSteps
        .filter((s) => s.roleId === role.roleId)
        .sort((a, b) => b.processTimeMin - a.processTimeMin)[0];
      if (heaviestStep) {
        opportunities.push({
          id: `opp-role-${role.roleId}`,
          linkedStepId: heaviestStep.stepId,
          stepName: `${role.roleName} (${heaviestStep.stepName})`,
          wasteCategory: 'Backlog',
          severity: 'high',
          problemSummary: `Role "${role.roleName}" is at ${role.roleUtilizationPct}% FTE utilization (bottleneck threshold 85%).`,
          suggestedCountermeasure: 'Automate repetitive sub-tasks or rebalance low-skill verification to adjacent role.',
          suggestedActionType: 'Rebalance',
        });
      }
    });

  // 4. NVA Approvals or pure NVA steps
  activeSteps
    .filter((s) => s.valueClass === 'NVA' || (s.stepType === 'approval' && s.waitTimeMin >= 120))
    .slice(0, 2)
    .forEach((step) => {
      if (!opportunities.some((o) => o.linkedStepId === step.stepId && o.wasteCategory === 'Overprocessing')) {
        opportunities.push({
          id: `opp-nva-${step.stepId}`,
          linkedStepId: step.stepId,
          stepName: step.stepName,
          wasteCategory: 'Overprocessing',
          severity: step.valueClass === 'NVA' ? 'high' : 'medium',
          problemSummary: `${step.valueClass} ${step.stepType} adds ${formatMinutesSmart(step.waitTimeMin + step.processTimeMin, state.profile.netOperatingHrsPerDay)} without direct customer value.`,
          suggestedCountermeasure:
            step.stepType === 'approval'
              ? 'Implement threshold-based auto-approval for low-risk requests.'
              : 'Eliminate redundant check or combine with upstream step.',
          suggestedActionType: step.stepType === 'approval' ? 'Automate' : 'Eliminate',
        });
      }
    });

  // 5. Manual copy-paste system handoffs
  state.handoffs
    .filter((h) => h.flowType !== 'rework')
    .forEach((h) => {
      const from = activeSteps.find((s) => s.stepId === h.fromStepId);
      const to = activeSteps.find((s) => s.stepId === h.toStepId);
      if (!from || !to || from.primarySystemId === to.primarySystemId) return;
      const toSys = sysById.get(to.primarySystemId);
      const fromSys = sysById.get(from.primarySystemId);
      if (
        toSys?.integrationLevel === 'manual_copy_paste' ||
        fromSys?.integrationLevel === 'manual_copy_paste'
      ) {
        if (opportunities.length < 7 && !opportunities.some((o) => o.linkedStepId === to.stepId && o.wasteCategory === 'Handoffs')) {
          opportunities.push({
            id: `opp-sys-${from.stepId}-${to.stepId}`,
            linkedStepId: to.stepId,
            stepName: `${from.stepName} → ${to.stepName}`,
            wasteCategory: 'Handoffs',
            severity: 'medium',
            problemSummary: `Manual copy-paste transfer between ${fromSys?.systemName || from.primarySystemId} and ${toSys?.systemName || to.primarySystemId} (${h.transferDelayMin}m delay).`,
            suggestedCountermeasure: 'Connect systems via webhook/API integration to remove manual re-keying.',
            suggestedActionType: 'Automate',
          });
        }
      }
    });

  return opportunities;
}

/**
 * Validates step routing, conditional splits, rework coverage, and foreign keys.
 */
export function validateSsmState(state: SsmStateData): SsmValidationIssue[] {
  const issues: SsmValidationIssue[] = [];
  const roleIds = new Set(state.roles.map((r) => r.roleId));
  const systemIds = new Set(state.systems.map((s) => s.systemId));
  const stepIds = new Set(state.steps.map((s) => s.stepId));

  state.steps.forEach((step, idx) => {
    if (!roleIds.has(step.roleId)) {
      issues.push({
        severity: 'error',
        sheet: 'Service_Steps',
        row: idx + 2,
        field: 'Role_ID',
        message: `Step ${step.stepId} ("${step.stepName}") references unknown Role_ID "${step.roleId}".`,
      });
    }
    if (step.primarySystemId && !systemIds.has(step.primarySystemId)) {
      issues.push({
        severity: 'warning',
        sheet: 'Service_Steps',
        row: idx + 2,
        field: 'Primary_System_ID',
        message: `Step ${step.stepId} references unknown System_ID "${step.primarySystemId}".`,
      });
    }
    if (step.pctCompleteAccurate < 100 && !step.eliminated) {
      const hasReworkEdge = state.handoffs.some(
        (h) => h.flowType === 'rework' && h.fromStepId === step.stepId
      );
      if (!hasReworkEdge && (step.reworkEffortMin || 0) <= 0) {
        issues.push({
          severity: 'warning',
          sheet: 'Handoffs_Routing',
          field: 'Pct_Complete_Accurate',
          message: `Step ${step.stepId} ("${step.stepName}") has ${step.pctCompleteAccurate}% C&A (<100%) but no Rework loop or Rework Effort defined.`,
        });
      }
    }
  });

  // Conditional split sum check
  const condGroups = new Map<string, SsmHandoff[]>();
  state.handoffs.forEach((h, idx) => {
    if (!stepIds.has(h.fromStepId) || !stepIds.has(h.toStepId)) {
      issues.push({
        severity: 'error',
        sheet: 'Handoffs_Routing',
        row: idx + 2,
        message: `Handoff "${h.fromStepId} -> ${h.toStepId}" references a missing Step_ID.`,
      });
    }
    if (h.flowType === 'conditional') {
      const arr = condGroups.get(h.fromStepId) || [];
      arr.push(h);
      condGroups.set(h.fromStepId, arr);
    }
  });

  condGroups.forEach((edges, fromId) => {
    const sum = edges.reduce((acc, e) => acc + (Number(e.trafficSplitPct) || 0), 0);
    if (Math.abs(sum - 100) > 0.5) {
      issues.push({
        severity: 'warning',
        sheet: 'Handoffs_Routing',
        field: 'Traffic_Split_Pct',
        message: `Conditional branches from ${fromId} sum to ${roundSsm(sum, 1)}% (should equal 100%).`,
      });
    }
  });

  return issues;
}

/**
 * Clones Current State into an editable Future State with stateType = 'future'
 */
export function cloneSsmCurrentToFuture(currentState: SsmStateData): SsmStateData {
  const cloned: SsmStateData = JSON.parse(JSON.stringify(currentState));
  cloned.profile.stateType = 'future';
  cloned.kaizenLog = cloned.kaizenLog.map((k) => ({
    ...k,
    appliedInFuture: k.appliedInFuture ?? false,
  }));
  return cloned;
}

/**
 * Applies a Kaizen toggle cleanly onto a Future State copy (used in Step 7 Simulator)
 */
export function applyKaizenActionToFutureState(
  currentState: SsmStateData,
  futureState: SsmStateData,
  kaizenId: string,
  apply: boolean
): SsmStateData {
  const next: SsmStateData = JSON.parse(JSON.stringify(futureState));
  const kaizen = next.kaizenLog.find((k) => k.kaizenId === kaizenId);
  if (!kaizen) return next;
  kaizen.appliedInFuture = apply;
  kaizen.status = apply ? 'done' : 'open';

  // Rebuild step & handoff parameters from currentState baseline + all active applied Kaizens
  const baseSteps = new Map(currentState.steps.map((s) => [s.stepId, s]));
  next.steps = currentState.steps.map((s) => ({ ...s, eliminated: false }));
  next.handoffs = currentState.handoffs.map((h) => ({ ...h }));

  const activeKaizens = next.kaizenLog.filter((k) => k.appliedInFuture);
  activeKaizens.forEach((k) => {
    const step = next.steps.find((s) => s.stepId === k.linkedStepId);
    if (!step) return;
    const orig = baseSteps.get(step.stepId) || step;

    if (k.simEliminateStep || k.actionType === 'Eliminate') {
      step.eliminated = true;
      step.waitTimeMin = 0;
      step.processTimeMin = 0;
      step.backlogQueueUnits = 0;
      // Bridge incoming edges to outgoing target so flow stays unbroken
      const inc = next.handoffs.filter((h) => h.toStepId === step.stepId && h.flowType !== 'rework');
      const out = next.handoffs.filter((h) => h.fromStepId === step.stepId && h.flowType !== 'rework');
      next.handoffs = next.handoffs.filter(
        (h) => h.fromStepId !== step.stepId && h.toStepId !== step.stepId
      );
      if (inc.length > 0 && out.length > 0) {
        inc.forEach((iEdge) => {
          out.forEach((oEdge) => {
            next.handoffs.push({
              ...iEdge,
              id: `hf-bridge-${iEdge.fromStepId}-${oEdge.toStepId}`,
              toStepId: oEdge.toStepId,
              transferDelayMin: Math.min(iEdge.transferDelayMin, oEdge.transferDelayMin),
            });
          });
        });
      }
      return;
    }

    if (k.actionType === 'Automate') {
      const ptCut = k.simPtReductionPct ?? 65;
      const wtCut = k.simWaitReductionPct ?? 75;
      step.processTimeMin = roundSsm(step.processTimeMin * (1 - ptCut / 100), 1);
      step.waitTimeMin = roundSsm(step.waitTimeMin * (1 - wtCut / 100), 1);
      step.backlogQueueUnits = Math.round(step.backlogQueueUnits * (1 - wtCut / 100));
      step.executionMode = 'automated';
      step.stepType = step.stepType === 'approval' ? 'automated' : step.stepType;
      step.pctCompleteAccurate = Math.min(100, Math.max(step.pctCompleteAccurate, k.simTargetCaPct ?? 98));
      // Reduce incoming transfer delay via API
      next.handoffs.forEach((h) => {
        if (h.toStepId === step.stepId && h.flowType !== 'rework') {
          h.handoffChannel = 'API';
          h.transferDelayMin = 0;
        }
      });
    } else if (k.actionType === 'Standardize') {
      const wtCut = k.simWaitReductionPct ?? 55;
      step.waitTimeMin = roundSsm(step.waitTimeMin * (1 - wtCut / 100), 1);
      step.backlogQueueUnits = Math.round(step.backlogQueueUnits * (1 - wtCut / 100));
      step.pctCompleteAccurate = Math.min(100, Math.max(step.pctCompleteAccurate, k.simTargetCaPct ?? 96));
      step.reworkEffortMin = roundSsm(orig.reworkEffortMin * 0.4, 1);
      if (k.simRemoveRework) {
        next.handoffs = next.handoffs.filter(
          (h) => !(h.flowType === 'rework' && h.fromStepId === step.stepId)
        );
      }
    } else if (k.actionType === 'Combine') {
      step.waitTimeMin = roundSsm(step.waitTimeMin * 0.35, 1);
      step.processTimeMin = roundSsm(step.processTimeMin * 0.75, 1);
      step.backlogQueueUnits = Math.round(step.backlogQueueUnits * 0.4);
      // Align role with previous active step to remove handoff
      const prevStep = next.steps.find((s) => !s.eliminated && s.stepOrder === step.stepOrder - 1);
      if (prevStep) step.roleId = prevStep.roleId;
    } else if (k.actionType === 'Rebalance') {
      step.waitTimeMin = roundSsm(step.waitTimeMin * 0.5, 1);
      step.backlogQueueUnits = Math.round(step.backlogQueueUnits * 0.5);
      if (k.simRebalanceToRoleId) {
        step.roleId = k.simRebalanceToRoleId;
      } else {
        // Pick least-utilized role
        const curMetrics = calculateSsmMetrics(currentState);
        const lowestRole = [...curMetrics.roleUtilizations]
          .filter((r) => r.roleId !== step.roleId)
          .sort((a, b) => a.roleUtilizationPct - b.roleUtilizationPct)[0];
        if (lowestRole) step.roleId = lowestRole.roleId;
      }
    }
  });

  return next;
}

/**
 * Before vs. After Impact Comparison Engine
 */
export function compareSsmStates(
  currentState: SsmStateData,
  futureState: SsmStateData
): SsmComparisonMetrics {
  const current = calculateSsmMetrics(currentState);
  const future = calculateSsmMetrics(futureState);

  const leadTimeMinReduction = current.totalLeadTimeMin - future.totalLeadTimeMin;
  const leadTimeReductionPct =
    current.totalLeadTimeMin > 0
      ? (leadTimeMinReduction / current.totalLeadTimeMin) * 100
      : 0;

  const workingDaysPerMonth = Math.max(1, currentState.profile.workingDaysPerWeek || 5) * 4.333;
  const dailyMinFreed = current.totalDailyWorkloadMin - future.totalDailyWorkloadMin;
  const fteHoursFreedPerMonth = (dailyMinFreed / 60) * workingDaysPerMonth;

  const monthlyCostSavings = current.monthlyLaborCost - future.monthlyLaborCost;
  const annualCostSavings = monthlyCostSavings * 12;

  return {
    current,
    future,
    deltas: {
      leadTimeMinReduction: roundSsm(leadTimeMinReduction, 1),
      leadTimeReductionPct: roundSsm(leadTimeReductionPct, 1),
      touchTimeMinReduction: roundSsm(current.totalTouchMin - future.totalTouchMin, 1),
      pceGainPts: roundSsm(future.pcePct - current.pcePct, 2),
      rolledCaGainPts: roundSsm(future.rolledCaPct - current.rolledCaPct, 1),
      handoffsEliminated: current.totalHandoffs - future.totalHandoffs,
      systemSwitchesEliminated: current.systemSwitches - future.systemSwitches,
      fteHoursFreedPerMonth: roundSsm(fteHoursFreedPerMonth, 1),
      monthlyCostSavings: roundSsm(monthlyCostSavings, 0),
      annualCostSavings: roundSsm(annualCostSavings, 0),
      slaTransition: `${current.slaStatus} → ${future.slaStatus}`,
    },
  };
}
