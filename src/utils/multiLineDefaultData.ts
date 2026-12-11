import { MultiLineNetwork } from '../types/multiLine';

/**
 * Deterministic seed datasets showcasing:
 * 1) Converging Merge Multi-Line Network: Actuator Line + EMEGR Line -> Module Line 2 (with 3 mixed-model products, skipped stations, shared 0.5 operators, and a realistic feeder synchronization alert)
 * 2) Parallel Load-Sharing + Sequential Network: SMT Line A (60%) || SMT Line B (40%) -> Final Assembly -> EOL Test
 */
export function createDefaultMultiLineNetworks(): MultiLineNetwork[] {
  const now = '2026-12-10T08:00:00.000Z';

  const egrModuleNetwork: MultiLineNetwork = {
    id: 'ml-egr-module-plant',
    name: 'EGR Module Plant — Converging Sub-Assemblies',
    description:
      'Actuator Line and EMEGR Line operate as mixed-model sub-assembly feeders converging into Module Line 2 final assembly via pull supermarkets.',
    facility: 'Powertrain Plant 2',
    updatedAt: now,
    options: {
      vaRollUpMode: 'sum_all',
      parallelLeadTimeMode: 'critical_path',
      yieldAdjustedDemand: false,
    },
    lines: [
      {
        lineId: 'L1_ACT',
        lineName: 'Actuator Line',
        lineType: 'feeder_subassembly',
        shiftsPerDay: 3.0,
        netAvailableSecPerDay: 81000, // 3 shifts x 7.5 hrs x 3600
      },
      {
        lineId: 'L2_EMEGR',
        lineName: 'EMEGR Line',
        lineType: 'feeder_subassembly',
        shiftsPerDay: 2.5,
        netAvailableSecPerDay: 67500, // 2.5 shifts x 7.5 hrs x 3600
      },
      {
        lineId: 'L3_MOD2',
        lineName: 'Module Line 2',
        lineType: 'main_assembly',
        shiftsPerDay: 3.0,
        netAvailableSecPerDay: 81000, // 3 shifts x 7.5 hrs x 3600
      },
    ],
    connections: [
      {
        id: 'conn-sup-act',
        fromLineId: 'SUPPLIER',
        toLineId: 'L1_ACT',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 1800,
        interLineFlowMode: 'push',
        transferLeadTimeSec: 3600,
      },
      {
        id: 'conn-sup-emegr',
        fromLineId: 'SUPPLIER',
        toLineId: 'L2_EMEGR',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 1500,
        interLineFlowMode: 'push',
        transferLeadTimeSec: 3600,
      },
      {
        id: 'conn-act-mod2',
        fromLineId: 'L1_ACT',
        toLineId: 'L3_MOD2',
        connectionType: 'converging_merge',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 1200,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1800,
      },
      {
        id: 'conn-emegr-mod2',
        fromLineId: 'L2_EMEGR',
        toLineId: 'L3_MOD2',
        connectionType: 'converging_merge',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 900,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1200,
      },
      {
        id: 'conn-mod2-cust',
        fromLineId: 'L3_MOD2',
        toLineId: 'CUSTOMER',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 1000,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 7200,
      },
    ],
    productMix: [
      // L1_ACT (1,000/day total, 50% / 30% / 20%)
      { lineId: 'L1_ACT', productId: 'P1', productName: 'Std Actuator 12V', dailyDemandUnits: 500 },
      { lineId: 'L1_ACT', productId: 'P2', productName: 'HD Actuator 24V', dailyDemandUnits: 300 },
      { lineId: 'L1_ACT', productId: 'P3', productName: 'Hybrid Smart Act', dailyDemandUnits: 200 },
      // L2_EMEGR (1,000/day total, 50% / 30% / 20%)
      { lineId: 'L2_EMEGR', productId: 'P1', productName: 'Std Valve Core', dailyDemandUnits: 500 },
      { lineId: 'L2_EMEGR', productId: 'P2', productName: 'HD Cooled Valve', dailyDemandUnits: 300 },
      { lineId: 'L2_EMEGR', productId: 'P3', productName: 'Hybrid Dual-Port', dailyDemandUnits: 200 },
      // L3_MOD2 (1,000/day total, 50% / 30% / 20%)
      { lineId: 'L3_MOD2', productId: 'P1', productName: 'EGR Module Gen-4', dailyDemandUnits: 500 },
      { lineId: 'L3_MOD2', productId: 'P2', productName: 'EGR Module HD-Pro', dailyDemandUnits: 300 },
      { lineId: 'L3_MOD2', productId: 'P3', productName: 'EGR Module HEV', dailyDemandUnits: 200 },
    ],
    stationInputs: [
      // === L1_ACT: Actuator Line (Takt = 81.0s) ===
      {
        id: 'st-act-10',
        lineId: 'L1_ACT',
        stepOrder: 10,
        processName: 'OP-10 Stator Press & Housing',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 46, changeoverSec: 300, uptimePct: 95, qualityPct: 99.2, operators: 1.0, wipAfterStepUnits: 45 },
          P2: { cycleTimeSec: 54, changeoverSec: 420, uptimePct: 93, qualityPct: 98.8, operators: 1.0, wipAfterStepUnits: 60 },
          P3: { cycleTimeSec: 58, changeoverSec: 480, uptimePct: 92, qualityPct: 98.5, operators: 1.0, wipAfterStepUnits: 50 },
        },
      },
      {
        id: 'st-act-20',
        lineId: 'L1_ACT',
        stepOrder: 20,
        processName: 'OP-20 Gear Train & Hall Sensor',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 52, changeoverSec: 240, uptimePct: 94, qualityPct: 99.0, operators: 1.0, wipAfterStepUnits: 60 },
          P2: { cycleTimeSec: 60, changeoverSec: 360, uptimePct: 92, qualityPct: 98.5, operators: 1.0, wipAfterStepUnits: 75 },
          P3: { cycleTimeSec: 64, changeoverSec: 360, uptimePct: 91, qualityPct: 98.2, operators: 1.0, wipAfterStepUnits: 70 },
        },
      },
      {
        id: 'st-act-30',
        lineId: 'L1_ACT',
        stepOrder: 30,
        processName: 'OP-30 Thermal Calibration (HD/HEV Only)',
        flowMode: 'pull',
        productMetrics: {
          // Skipped by P1 (Std Actuator) — CT = 0, Operators = 0, WIP = 0
          P1: { cycleTimeSec: 0, changeoverSec: 0, uptimePct: 0, qualityPct: 0, operators: 0, wipAfterStepUnits: 0 },
          P2: { cycleTimeSec: 68, changeoverSec: 540, uptimePct: 91, qualityPct: 98.4, operators: 1.0, wipAfterStepUnits: 80 },
          P3: { cycleTimeSec: 74, changeoverSec: 600, uptimePct: 90, qualityPct: 98.0, operators: 1.0, wipAfterStepUnits: 90 },
        },
      },
      {
        id: 'st-act-40',
        lineId: 'L1_ACT',
        stepOrder: 40,
        processName: 'OP-40 Laser Weld & Torque Check',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 44, changeoverSec: 180, uptimePct: 96, qualityPct: 99.5, operators: 0.5, wipAfterStepUnits: 35 },
          P2: { cycleTimeSec: 50, changeoverSec: 240, uptimePct: 95, qualityPct: 99.2, operators: 0.5, wipAfterStepUnits: 45 },
          P3: { cycleTimeSec: 56, changeoverSec: 300, uptimePct: 94, qualityPct: 99.0, operators: 1.0, wipAfterStepUnits: 55 },
        },
      },
      {
        id: 'st-act-50',
        lineId: 'L1_ACT',
        stepOrder: 50,
        processName: 'OP-50 Actuator EOL Functional Test',
        flowMode: 'pull',
        productMetrics: {
          P1: { cycleTimeSec: 58, changeoverSec: 120, uptimePct: 94, qualityPct: 98.8, operators: 0.5, wipAfterStepUnits: 120 },
          P2: { cycleTimeSec: 64, changeoverSec: 180, uptimePct: 93, qualityPct: 98.5, operators: 0.5, wipAfterStepUnits: 140 },
          P3: { cycleTimeSec: 70, changeoverSec: 240, uptimePct: 92, qualityPct: 98.1, operators: 1.0, wipAfterStepUnits: 160 },
        },
      },

      // === L2_EMEGR: EMEGR Line (2.5 shifts = 67,500s -> Takt = 67.5s; OP-30 bottleneck = 70.6s -> Starvation Alert!) ===
      {
        id: 'st-emegr-10',
        lineId: 'L2_EMEGR',
        stepOrder: 10,
        processName: 'OP-10 Valve Body CNC Finishing',
        flowMode: 'push',
        productMetrics: {
          P1: { cycleTimeSec: 52, changeoverSec: 600, uptimePct: 91, qualityPct: 98.9, operators: 1.0, wipAfterStepUnits: 160 },
          P2: { cycleTimeSec: 58, changeoverSec: 720, uptimePct: 89, qualityPct: 98.4, operators: 1.0, wipAfterStepUnits: 190 },
          P3: { cycleTimeSec: 60, changeoverSec: 780, uptimePct: 88, qualityPct: 98.0, operators: 1.0, wipAfterStepUnits: 210 },
        },
      },
      {
        id: 'st-emegr-20',
        lineId: 'L2_EMEGR',
        stepOrder: 20,
        processName: 'OP-20 Shaft & Poppet Assembly',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 56, changeoverSec: 300, uptimePct: 93, qualityPct: 99.1, operators: 1.0, wipAfterStepUnits: 95 },
          P2: { cycleTimeSec: 62, changeoverSec: 360, uptimePct: 92, qualityPct: 98.7, operators: 1.0, wipAfterStepUnits: 120 },
          P3: { cycleTimeSec: 64, changeoverSec: 420, uptimePct: 91, qualityPct: 98.3, operators: 1.0, wipAfterStepUnits: 130 },
        },
      },
      {
        id: 'st-emegr-30',
        lineId: 'L2_EMEGR',
        stepOrder: 30,
        processName: 'OP-30 Helium Leak & Flow Bench',
        flowMode: 'push',
        productMetrics: {
          P1: { cycleTimeSec: 68, changeoverSec: 240, uptimePct: 89, qualityPct: 97.6, operators: 1.0, wipAfterStepUnits: 210 },
          P2: { cycleTimeSec: 72, changeoverSec: 300, uptimePct: 88, qualityPct: 97.2, operators: 1.0, wipAfterStepUnits: 240 },
          P3: { cycleTimeSec: 75, changeoverSec: 360, uptimePct: 87, qualityPct: 96.8, operators: 1.0, wipAfterStepUnits: 260 },
        },
      },
      {
        id: 'st-emegr-40',
        lineId: 'L2_EMEGR',
        stepOrder: 40,
        processName: 'OP-40 Ultrasonic Wash & Pack (HEV Skip)',
        flowMode: 'pull',
        productMetrics: {
          P1: { cycleTimeSec: 38, changeoverSec: 180, uptimePct: 96, qualityPct: 99.6, operators: 0.5, wipAfterStepUnits: 80 },
          P2: { cycleTimeSec: 42, changeoverSec: 180, uptimePct: 95, qualityPct: 99.4, operators: 0.5, wipAfterStepUnits: 90 },
          // P3 uses dry-clean bypass
          P3: { cycleTimeSec: 0, changeoverSec: 0, uptimePct: 0, qualityPct: 0, operators: 0, wipAfterStepUnits: 0 },
        },
      },

      // === L3_MOD2: Module Line 2 Main Assembly (3 shifts = 81,000s -> Takt = 81.0s) ===
      {
        id: 'st-mod-10',
        lineId: 'L3_MOD2',
        stepOrder: 10,
        processName: 'OP-10 Sub-Assembly Marriage (Act + EMEGR)',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 58, changeoverSec: 240, uptimePct: 95, qualityPct: 99.2, operators: 1.0, wipAfterStepUnits: 40 },
          P2: { cycleTimeSec: 66, changeoverSec: 360, uptimePct: 93, qualityPct: 98.8, operators: 1.5, wipAfterStepUnits: 55 },
          P3: { cycleTimeSec: 72, changeoverSec: 420, uptimePct: 92, qualityPct: 98.5, operators: 1.5, wipAfterStepUnits: 60 },
        },
      },
      {
        id: 'st-mod-20',
        lineId: 'L3_MOD2',
        stepOrder: 20,
        processName: 'OP-20 Cooler Stack & Brazed Flange',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 64, changeoverSec: 300, uptimePct: 94, qualityPct: 99.0, operators: 1.0, wipAfterStepUnits: 50 },
          P2: { cycleTimeSec: 72, changeoverSec: 420, uptimePct: 92, qualityPct: 98.5, operators: 1.0, wipAfterStepUnits: 65 },
          P3: { cycleTimeSec: 74, changeoverSec: 480, uptimePct: 91, qualityPct: 98.2, operators: 1.0, wipAfterStepUnits: 70 },
        },
      },
      {
        id: 'st-mod-30',
        lineId: 'L3_MOD2',
        stepOrder: 30,
        processName: 'OP-30 High-Voltage Harness (HEV Only)',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 0, changeoverSec: 0, uptimePct: 0, qualityPct: 0, operators: 0, wipAfterStepUnits: 0 },
          P2: { cycleTimeSec: 0, changeoverSec: 0, uptimePct: 0, qualityPct: 0, operators: 0, wipAfterStepUnits: 0 },
          P3: { cycleTimeSec: 66, changeoverSec: 300, uptimePct: 95, qualityPct: 99.1, operators: 1.0, wipAfterStepUnits: 30 },
        },
      },
      {
        id: 'st-mod-40',
        lineId: 'L3_MOD2',
        stepOrder: 40,
        processName: 'OP-40 Module Pressure & ECU Flash',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 66, changeoverSec: 180, uptimePct: 93, qualityPct: 98.6, operators: 1.0, wipAfterStepUnits: 45 },
          P2: { cycleTimeSec: 74, changeoverSec: 240, uptimePct: 92, qualityPct: 98.2, operators: 1.0, wipAfterStepUnits: 55 },
          P3: { cycleTimeSec: 78, changeoverSec: 300, uptimePct: 91, qualityPct: 97.9, operators: 1.0, wipAfterStepUnits: 65 },
        },
      },
      {
        id: 'st-mod-50',
        lineId: 'L3_MOD2',
        stepOrder: 50,
        processName: 'OP-50 Vision Inspection & OEM Packout',
        flowMode: 'pull',
        productMetrics: {
          P1: { cycleTimeSec: 48, changeoverSec: 120, uptimePct: 97, qualityPct: 99.7, operators: 0.5, wipAfterStepUnits: 90 },
          P2: { cycleTimeSec: 54, changeoverSec: 150, uptimePct: 96, qualityPct: 99.5, operators: 0.5, wipAfterStepUnits: 110 },
          P3: { cycleTimeSec: 58, changeoverSec: 180, uptimePct: 96, qualityPct: 99.4, operators: 1.0, wipAfterStepUnits: 120 },
        },
      },
    ],
  };

  const evInverterNetwork: MultiLineNetwork = {
    id: 'ml-ev-inverter-parallel',
    name: 'EV Inverter Powerhouse — Parallel & Sequential Flow',
    description:
      'Parallel sister SMT lines (60% / 40% demand split) feeding sequential Mechanical Assembly and High-Voltage End-of-Line Test.',
    facility: 'Electrification Campus West',
    updatedAt: now,
    options: {
      vaRollUpMode: 'sum_all',
      parallelLeadTimeMode: 'critical_path',
      yieldAdjustedDemand: false,
    },
    lines: [
      {
        lineId: 'L1_SMT_A',
        lineName: 'SMT PCBA Line A (High-Speed)',
        lineType: 'parallel_sister',
        shiftsPerDay: 3.0,
        netAvailableSecPerDay: 81000,
      },
      {
        lineId: 'L2_SMT_B',
        lineName: 'SMT PCBA Line B (Flex)',
        lineType: 'parallel_sister',
        shiftsPerDay: 3.0,
        netAvailableSecPerDay: 81000,
      },
      {
        lineId: 'L3_FINAL',
        lineName: 'Inverter Box Assembly',
        lineType: 'main_assembly',
        shiftsPerDay: 3.0,
        netAvailableSecPerDay: 81000,
      },
      {
        lineId: 'L4_EOL',
        lineName: 'HV Burn-In & EOL Test',
        lineType: 'main_assembly',
        shiftsPerDay: 3.0,
        netAvailableSecPerDay: 81000,
      },
    ],
    connections: [
      {
        id: 'conn-ev-sup-a',
        fromLineId: 'SUPPLIER',
        toLineId: 'L1_SMT_A',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 1200,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1800,
      },
      {
        id: 'conn-ev-sup-b',
        fromLineId: 'SUPPLIER',
        toLineId: 'L2_SMT_B',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 800,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 1800,
      },
      {
        id: 'conn-ev-smta-final',
        fromLineId: 'L1_SMT_A',
        toLineId: 'L3_FINAL',
        connectionType: 'parallel_split',
        splitRatioOrBomQty: 0.6,
        interLineWipUnits: 480,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 900,
      },
      {
        id: 'conn-ev-smtb-final',
        fromLineId: 'L2_SMT_B',
        toLineId: 'L3_FINAL',
        connectionType: 'parallel_split',
        splitRatioOrBomQty: 0.4,
        interLineWipUnits: 360,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 900,
      },
      {
        id: 'conn-ev-final-eol',
        fromLineId: 'L3_FINAL',
        toLineId: 'L4_EOL',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 240,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 600,
      },
      {
        id: 'conn-ev-eol-cust',
        fromLineId: 'L4_EOL',
        toLineId: 'CUSTOMER',
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 600,
        interLineFlowMode: 'fifo',
        transferLeadTimeSec: 3600,
      },
    ],
    productMix: [
      { lineId: 'L1_SMT_A', productId: 'P1', productName: '400V Si-IGBT Board', dailyDemandUnits: 720 },
      { lineId: 'L1_SMT_A', productId: 'P2', productName: '800V SiC Board', dailyDemandUnits: 480 },
      { lineId: 'L2_SMT_B', productId: 'P1', productName: '400V Si-IGBT Board', dailyDemandUnits: 480 },
      { lineId: 'L2_SMT_B', productId: 'P2', productName: '800V SiC Board', dailyDemandUnits: 320 },
      { lineId: 'L3_FINAL', productId: 'P1', productName: '400V Inverter Unit', dailyDemandUnits: 1200 },
      { lineId: 'L3_FINAL', productId: 'P2', productName: '800V SiC Inverter', dailyDemandUnits: 800 },
      { lineId: 'L4_EOL', productId: 'P1', productName: '400V Inverter Unit', dailyDemandUnits: 1200 },
      { lineId: 'L4_EOL', productId: 'P2', productName: '800V SiC Inverter', dailyDemandUnits: 800 },
    ],
    stationInputs: [
      // L1_SMT_A (60% of 2,000 = 1,200/day -> Takt = 67.5s)
      {
        id: 'st-smta-1',
        lineId: 'L1_SMT_A',
        stepOrder: 10,
        processName: 'Solder Paste & SPI',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 42, changeoverSec: 600, uptimePct: 95, qualityPct: 99.4, operators: 0.5, wipAfterStepUnits: 30 },
          P2: { cycleTimeSec: 48, changeoverSec: 720, uptimePct: 94, qualityPct: 99.1, operators: 0.5, wipAfterStepUnits: 40 },
        },
      },
      {
        id: 'st-smta-2',
        lineId: 'L1_SMT_A',
        stepOrder: 20,
        processName: 'High-Speed Pick & Place + Reflow',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 54, changeoverSec: 900, uptimePct: 93, qualityPct: 99.0, operators: 1.0, wipAfterStepUnits: 60 },
          P2: { cycleTimeSec: 62, changeoverSec: 1200, uptimePct: 92, qualityPct: 98.6, operators: 1.0, wipAfterStepUnits: 75 },
        },
      },
      {
        id: 'st-smta-3',
        lineId: 'L1_SMT_A',
        stepOrder: 30,
        processName: 'AOI & Conformal Coat (800V Only)',
        flowMode: 'pull',
        productMetrics: {
          P1: { cycleTimeSec: 0, changeoverSec: 0, uptimePct: 0, qualityPct: 0, operators: 0, wipAfterStepUnits: 0 },
          P2: { cycleTimeSec: 52, changeoverSec: 300, uptimePct: 95, qualityPct: 99.2, operators: 1.0, wipAfterStepUnits: 50 },
        },
      },

      // L2_SMT_B (40% of 2,000 = 800/day -> Takt = 101.25s)
      {
        id: 'st-smtb-1',
        lineId: 'L2_SMT_B',
        stepOrder: 10,
        processName: 'Solder Paste & SPI (Flex)',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 68, changeoverSec: 600, uptimePct: 93, qualityPct: 99.2, operators: 0.5, wipAfterStepUnits: 35 },
          P2: { cycleTimeSec: 76, changeoverSec: 720, uptimePct: 92, qualityPct: 98.9, operators: 0.5, wipAfterStepUnits: 45 },
        },
      },
      {
        id: 'st-smtb-2',
        lineId: 'L2_SMT_B',
        stepOrder: 20,
        processName: 'Modular Pick & Place + Reflow',
        flowMode: 'pull',
        productMetrics: {
          P1: { cycleTimeSec: 84, changeoverSec: 900, uptimePct: 92, qualityPct: 98.8, operators: 1.0, wipAfterStepUnits: 55 },
          P2: { cycleTimeSec: 92, changeoverSec: 1200, uptimePct: 91, qualityPct: 98.5, operators: 1.0, wipAfterStepUnits: 65 },
        },
      },

      // L3_FINAL (2,000/day -> Takt = 40.5s)
      {
        id: 'st-fin-1',
        lineId: 'L3_FINAL',
        stepOrder: 10,
        processName: 'Power Module TIM & Busbar Weld',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 33, changeoverSec: 180, uptimePct: 95, qualityPct: 99.3, operators: 1.0, wipAfterStepUnits: 40 },
          P2: { cycleTimeSec: 37, changeoverSec: 240, uptimePct: 94, qualityPct: 99.0, operators: 1.5, wipAfterStepUnits: 50 },
        },
      },
      {
        id: 'st-fin-2',
        lineId: 'L3_FINAL',
        stepOrder: 20,
        processName: 'PCBA Mate & Coolant Lid Seal',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 34, changeoverSec: 180, uptimePct: 96, qualityPct: 99.4, operators: 1.0, wipAfterStepUnits: 45 },
          P2: { cycleTimeSec: 38, changeoverSec: 240, uptimePct: 95, qualityPct: 99.1, operators: 1.0, wipAfterStepUnits: 55 },
        },
      },

      // L4_EOL (2,000/day -> Takt = 40.5s)
      {
        id: 'st-eol-1',
        lineId: 'L4_EOL',
        stepOrder: 10,
        processName: 'Hi-Pot Isolation & Thermal Test',
        flowMode: 'fifo',
        productMetrics: {
          P1: { cycleTimeSec: 35, changeoverSec: 120, uptimePct: 95, qualityPct: 99.1, operators: 1.0, wipAfterStepUnits: 35 },
          P2: { cycleTimeSec: 39, changeoverSec: 180, uptimePct: 94, qualityPct: 98.8, operators: 1.0, wipAfterStepUnits: 45 },
        },
      },
      {
        id: 'st-eol-2',
        lineId: 'L4_EOL',
        stepOrder: 20,
        processName: 'Firmware Flash & Automated Pack',
        flowMode: 'pull',
        productMetrics: {
          P1: { cycleTimeSec: 28, changeoverSec: 60, uptimePct: 97, qualityPct: 99.8, operators: 0.5, wipAfterStepUnits: 60 },
          P2: { cycleTimeSec: 32, changeoverSec: 90, uptimePct: 97, qualityPct: 99.7, operators: 0.5, wipAfterStepUnits: 70 },
        },
      },
    ],
  };

  return [egrModuleNetwork, evInverterNetwork];
}
