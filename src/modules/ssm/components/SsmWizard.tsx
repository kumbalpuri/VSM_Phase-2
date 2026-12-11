import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Download,
  Upload,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  FileSpreadsheet,
  Sliders,
} from 'lucide-react';
import {
  SsmCustomerType,
  SsmDemandPeriod,
  SsmExecutionMode,
  SsmFlowType,
  SsmHandoff,
  SsmHandoffChannel,
  SsmInformationSystem,
  SsmIntegrationLevel,
  SsmPresetId,
  SsmProject,
  SsmRole,
  SsmStep,
  SsmStepType,
  SsmTimeUnit,
  SsmValueClass,
} from '../../../types/ssm';
import {
  calculateSsmMetrics,
  convertFromMinutes,
  convertToMinutes,
  generateDefaultSequentialHandoffs,
  roundSsm,
  validateSsmState,
} from '../calculations';
import { SSM_INDUSTRY_PRESETS, createBlankSsmState } from '../presets';
import { downloadSsmExcelTemplate } from '../excelService';
import { SsmCanvas } from './SsmCanvas';
import { SsmFutureSimulator } from './SsmFutureSimulator';

interface SsmWizardProps {
  project: SsmProject;
  initialStep?: number;
  onUpdateProject: (updated: SsmProject) => void;
  onUploadExcelFile: (file: File) => void;
  onStepChange?: (step: number) => void;
}

const STEPS_META = [
  { num: 1, short: 'Start & Charter' },
  { num: 2, short: 'Demand & SLA' },
  { num: 3, short: 'Roles & Systems' },
  { num: 4, short: 'Service Steps' },
  { num: 5, short: 'Handoffs & Loops' },
  { num: 6, short: 'Swimlane Canvas' },
  { num: 7, short: 'Future & Export' },
] as const;

const CHANNELS: SsmHandoffChannel[] = [
  'ERP',
  'Email',
  'Ticket_System',
  'Spreadsheet',
  'Phone',
  'Paper',
  'API',
];

export const SsmWizard: React.FC<SsmWizardProps> = ({
  project,
  initialStep = 1,
  onUpdateProject,
  onUploadExcelFile,
  onStepChange,
}) => {
  const [step, setStep] = useState<number>(initialStep);
  const [kpiStripCollapsed, setKpiStripCollapsed] = useState<boolean>(false);
  const [expertMode, setExpertMode] = useState<boolean>(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    setStep(initialStep);
  }, [initialStep, project.id]);

  const goStep = (n: number) => {
    const clamped = Math.min(7, Math.max(1, n));
    setStep(clamped);
    onStepChange?.(clamped);
  };

  const state = project.currentState;
  const profile = state.profile;
  const workUnit = profile.workUnitName || 'Cases';

  const metrics = useMemo(() => calculateSsmMetrics(state), [state]);
  const validationIssues = useMemo(() => validateSsmState(state), [state]);

  const updateCurrentState = (patch: Partial<typeof state>) => {
    const nextCurrent = { ...state, ...patch };
    onUpdateProject({
      ...project,
      title: nextCurrent.profile.ssmTitle || project.title,
      organization: nextCurrent.profile.organization || project.organization,
      serviceFamily: nextCurrent.profile.serviceFamily || project.serviceFamily,
      currentState: nextCurrent,
    });
  };

  const updateProfile = (patch: Partial<typeof profile>) => {
    updateCurrentState({ profile: { ...profile, ...patch } });
  };

  const handleLoadPreset = (presetId: SsmPresetId | 'blank') => {
    const preset = presetId === 'blank' ? null : SSM_INDUSTRY_PRESETS.find((p) => p.id === presetId);
    const nextState = preset
      ? preset.buildState()
      : createBlankSsmState(profile.ssmTitle, profile.organization);
    onUpdateProject({
      ...project,
      presetId,
      title: nextState.profile.ssmTitle,
      organization: nextState.profile.organization,
      serviceFamily: nextState.profile.serviceFamily,
      currentState: nextState,
      futureState: null,
      projectCharter: {
        ...project.projectCharter,
        workshopTitle: `Service SSM Workshop: ${nextState.profile.ssmTitle}`,
        disclaimerOrg: nextState.profile.organization,
      },
    });
  };

  // Step 3 Role & System CRUD
  const handleAddRole = () => {
    const nextIdx = state.roles.length + 1;
    const newRole: SsmRole = {
      roleId: `R${nextIdx}`,
      roleName: `Functional Role ${nextIdx}`,
      department: 'Operations',
      totalHeadcountFte: 2,
      pctTimeOnThisService: 80,
      hourlyCostRate: 50,
    };
    updateCurrentState({ roles: [...state.roles, newRole] });
  };

  const handleUpdateRole = (roleId: string, patch: Partial<SsmRole>) => {
    updateCurrentState({
      roles: state.roles.map((r) => (r.roleId === roleId ? { ...r, ...patch } : r)),
    });
  };

  const handleDeleteRole = (roleId: string) => {
    if (state.roles.length <= 1) return;
    const remaining = state.roles.filter((r) => r.roleId !== roleId);
    const fallbackRole = remaining[0].roleId;
    updateCurrentState({
      roles: remaining,
      steps: state.steps.map((s) => (s.roleId === roleId ? { ...s, roleId: fallbackRole } : s)),
    });
  };

  const handleAddSystem = () => {
    const nextIdx = state.systems.length + 1;
    const newSys: SsmInformationSystem = {
      systemId: `SYS${nextIdx}`,
      systemName: `Application ${nextIdx}`,
      integrationLevel: 'manual_copy_paste',
      systemUptimePct: 99.5,
    };
    updateCurrentState({ systems: [...state.systems, newSys] });
  };

  const handleUpdateSystem = (systemId: string, patch: Partial<SsmInformationSystem>) => {
    updateCurrentState({
      systems: state.systems.map((s) => (s.systemId === systemId ? { ...s, ...patch } : s)),
    });
  };

  const handleDeleteSystem = (systemId: string) => {
    updateCurrentState({
      systems: state.systems.filter((s) => s.systemId !== systemId),
    });
  };

  // Step 4 Service Steps CRUD & Reordering
  const sortedSteps = useMemo(
    () => [...state.steps].sort((a, b) => a.stepOrder - b.stepOrder),
    [state.steps]
  );

  const handleAddStep = () => {
    const nextNum = state.steps.length + 1;
    const stepId = `S${String(nextNum).padStart(2, '0')}`;
    const newStep: SsmStep = {
      stepId,
      stepOrder: nextNum,
      stepName: `Service Step ${nextNum}`,
      roleId: state.roles[0]?.roleId || 'R1',
      stepType: 'task',
      valueClass: 'VA',
      processTimeMin: 15,
      waitTimeMin: 60,
      backlogQueueUnits: 10,
      pctCompleteAccurate: 95,
      reworkEffortMin: 10,
      batchSize: 1,
      assignedFte: 1,
      primarySystemId: state.systems[0]?.systemId || '',
      executionMode: 'manual',
      ptDisplayUnit: 'min',
      wtDisplayUnit: 'min',
    };
    const nextSteps = [...sortedSteps, newStep];
    updateCurrentState({
      steps: nextSteps,
      handoffs: generateDefaultSequentialHandoffs(nextSteps, state.handoffs),
    });
  };

  const handleUpdateStep = (stepId: string, patch: Partial<SsmStep>) => {
    updateCurrentState({
      steps: state.steps.map((s) => (s.stepId === stepId ? { ...s, ...patch } : s)),
    });
  };

  const handleDeleteStep = (stepId: string) => {
    if (state.steps.length <= 1) return;
    const remaining = sortedSteps
      .filter((s) => s.stepId !== stepId)
      .map((s, idx) => ({ ...s, stepOrder: idx + 1 }));
    updateCurrentState({
      steps: remaining,
      handoffs: state.handoffs.filter((h) => h.fromStepId !== stepId && h.toStepId !== stepId),
      kaizenLog: state.kaizenLog.filter((k) => k.linkedStepId !== stepId),
    });
  };

  const handleMoveStep = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= sortedSteps.length || fromIdx === toIdx) return;
    const reordered = [...sortedSteps];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    const normalized = reordered.map((s, i) => ({ ...s, stepOrder: i + 1 }));
    updateCurrentState({ steps: normalized });
  };

  // Step 5 Handoffs CRUD
  const handleAutoWireSequential = () => {
    updateCurrentState({
      handoffs: generateDefaultSequentialHandoffs(sortedSteps, state.handoffs),
    });
  };

  const handleAddHandoff = (flowType: SsmFlowType = 'sequential') => {
    const first = sortedSteps[0]?.stepId || 'S01';
    const second = sortedSteps[1]?.stepId || first;
    const newEdge: SsmHandoff = {
      id: `hf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fromStepId: flowType === 'rework' ? second : first,
      toStepId: flowType === 'rework' ? first : second,
      flowType,
      trafficSplitPct: flowType === 'conditional' ? 50 : flowType === 'rework' ? 15 : 100,
      handoffChannel: 'Email',
      transferDelayMin: flowType === 'rework' ? 45 : 15,
    };
    updateCurrentState({ handoffs: [...state.handoffs, newEdge] });
  };

  const handleUpdateHandoff = (id: string, patch: Partial<SsmHandoff>) => {
    updateCurrentState({
      handoffs: state.handoffs.map((h) => (h.id === id ? { ...h, ...patch } : h)),
    });
  };

  const handleDeleteHandoff = (id: string) => {
    updateCurrentState({
      handoffs: state.handoffs.filter((h) => h.id !== id),
    });
  };

  const slaBadgeClass =
    metrics.slaStatus === 'On Track'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : metrics.slaStatus === 'At Risk'
      ? 'text-amber-800 bg-amber-50 border-amber-200'
      : 'text-red-700 bg-red-50 border-red-200';

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Persistent 7-Step Horizontal Progress Stepper */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 shrink-0 no-print">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
            {STEPS_META.map((item) => {
              const active = step === item.num;
              const completed = step > item.num;
              return (
                <button
                  key={item.num}
                  type="button"
                  onClick={() => goStep(item.num)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-700 text-white shadow-2xs'
                      : completed
                      ? 'bg-teal-50 text-teal-800 hover:bg-teal-100'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md font-mono text-[11px] flex items-center justify-center font-extrabold ${
                      active
                        ? 'bg-white/20 text-white'
                        : completed
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {item.num}
                  </span>
                  <span>{item.short}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden xl:flex items-center gap-2 text-xs shrink-0">
            <span className="font-mono font-bold text-teal-800">#{project.trackingNumber}</span>
            <span className="text-slate-300">·</span>
            <span className="font-semibold text-slate-700 max-w-[220px] truncate">{project.title}</span>
          </div>
        </div>
      </div>

      {/* Collapsible Live KPI Summary Strip (Visible from Step 2 onward) */}
      {step >= 2 && (
        <div className="bg-slate-900 text-white border-b border-slate-800 px-4 py-1.5 shrink-0 no-print">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
            {!kpiStripCollapsed ? (
              <div className="flex flex-wrap items-center gap-4 text-[11.5px] font-mono tabular-nums">
                <span>
                  <span className="text-slate-400 font-sans">Takt:</span>{' '}
                  <strong className="text-teal-300">{metrics.taktTimeMin}m</strong>/{workUnit.slice(0, 12)}
                </span>
                <span className="text-slate-700">|</span>
                <span>
                  <span className="text-slate-400 font-sans">Lead Time:</span>{' '}
                  <strong className="text-white">{metrics.totalLeadTimeHrs}h</strong>
                </span>
                <span className="text-slate-700">|</span>
                <span>
                  <span className="text-slate-400 font-sans">Touch Time:</span>{' '}
                  <strong className="text-emerald-300">{roundSsm(metrics.totalTouchMin, 1)}m</strong>{' '}
                  <span className="text-slate-400">(VA {roundSsm(metrics.vaMin, 1)}m)</span>
                </span>
                <span className="text-slate-700">|</span>
                <span>
                  <span className="text-slate-400 font-sans">PCE:</span>{' '}
                  <strong className="text-cyan-300">{metrics.pcePct}%</strong>
                </span>
                <span className="text-slate-700">|</span>
                <span>
                  <span className="text-slate-400 font-sans">Rolled %C&amp;A:</span>{' '}
                  <strong className={metrics.rolledCaPct < 75 ? 'text-amber-300' : 'text-emerald-300'}>
                    {metrics.rolledCaPct}%
                  </strong>
                </span>
                <span className="text-slate-700">|</span>
                <span className={`px-2 py-0.5 rounded border text-[10.5px] font-sans font-extrabold ${slaBadgeClass}`}>
                  SLA: {metrics.slaStatus} ({metrics.totalLeadTimeHrs}h / {metrics.targetSlaHrs}h)
                </span>
              </div>
            ) : (
              <span className="text-[11px] font-mono text-slate-300">
                Live SSM KPIs · LT {metrics.totalLeadTimeHrs}h · PCE {metrics.pcePct}% · SLA {metrics.slaStatus}
              </span>
            )}
            <button
              type="button"
              onClick={() => setKpiStripCollapsed((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white shrink-0"
              aria-label={kpiStripCollapsed ? 'Expand Live KPI Strip' : 'Collapse Live KPI Strip'}
            >
              {kpiStripCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{kpiStripCollapsed ? 'Show KPIs' : 'Hide'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Step Body */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className={step === 6 || step === 7 ? 'max-w-[1440px] mx-auto' : 'max-w-6xl mx-auto space-y-5'}>
          {/* ================================================================ */}
          {/* STEP 1: START MODE, INDUSTRY PRESETS & PROJECT CHARTER           */}
          {/* ================================================================ */}
          {step === 1 && (
            <div className="space-y-5">
              {/* Start Mode & Excel Actions */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Step 1: Start Mode, Industry Preset &amp; Project Charter
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Start from a blank universal template, load a ready-to-edit industry scenario, or upload a filled 8-sheet Service SSM Excel workbook.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadSsmExcelTemplate('sample')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-bold"
                    >
                      <Download className="w-3.5 h-3.5 text-teal-700" />
                      <span>Download SSM Excel Template</span>
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Filled SSM Excel</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) {
                            onUploadExcelFile(e.target.files[0]);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleLoadPreset('blank')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Start Blank</span>
                    </button>
                  </div>
                </div>

                {/* 6 One-Click Industry Starter Presets */}
                <div>
                  <div className="text-xs font-bold text-slate-700 mb-2">
                    One-Click Industry Starter Presets (Universal 8-Sheet Schema)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {SSM_INDUSTRY_PRESETS.map((preset) => {
                      const active = project.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleLoadPreset(preset.id)}
                          className={`text-left p-3.5 rounded-xl border transition-all ${
                            active
                              ? 'border-teal-600 bg-teal-50/70'
                              : 'border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900">
                              {preset.name}
                            </span>
                            {active && <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />}
                          </div>
                          <div className="text-[11px] text-teal-800 font-semibold mt-0.5">
                            {preset.domain} · Unit: {preset.workUnit}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                            {preset.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Project Charter & Governance */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Unified Project Charter &amp; Portfolio Governance
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <label className="block">
                    <span className="font-bold text-slate-700">Workshop Title</span>
                    <input
                      type="text"
                      value={project.projectCharter.workshopTitle || ''}
                      onChange={(e) =>
                        onUpdateProject({
                          ...project,
                          projectCharter: { ...project.projectCharter, workshopTitle: e.target.value },
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Process Owner</span>
                    <input
                      type="text"
                      value={project.projectCharter.processOwner || ''}
                      onChange={(e) =>
                        onUpdateProject({
                          ...project,
                          projectCharter: { ...project.projectCharter, processOwner: e.target.value },
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Department</span>
                    <input
                      type="text"
                      value={project.tracking.department || ''}
                      onChange={(e) =>
                        onUpdateProject({
                          ...project,
                          tracking: { ...project.tracking, department: e.target.value },
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block md:col-span-3">
                    <span className="font-bold text-slate-700">Problem Statement</span>
                    <textarea
                      rows={2}
                      value={project.projectCharter.problemStatement || ''}
                      onChange={(e) =>
                        onUpdateProject({
                          ...project,
                          projectCharter: { ...project.projectCharter, problemStatement: e.target.value },
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block md:col-span-3">
                    <span className="font-bold text-slate-700">Expected Business Results</span>
                    <textarea
                      rows={2}
                      value={project.projectCharter.expectedBusinessResults || ''}
                      onChange={(e) =>
                        onUpdateProject({
                          ...project,
                          projectCharter: {
                            ...project.projectCharter,
                            expectedBusinessResults: e.target.value,
                          },
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                </div>

                {/* CFT Team Table */}
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-slate-900">
                      Cross-Functional Team (CFT_Team)
                    </h4>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject({
                          ...project,
                          projectCharter: {
                            ...project.projectCharter,
                            cftTeam: [
                              ...(project.projectCharter.cftTeam || []),
                              {
                                id: `cft-${Date.now()}`,
                                department: 'Operations',
                                memberNames: '',
                                role: 'Core Member',
                              },
                            ],
                          },
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Member</span>
                    </button>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                          <th className="py-2 px-3">Department</th>
                          <th className="py-2 px-3">Member Name(s)</th>
                          <th className="py-2 px-3">Role</th>
                          <th className="py-2 px-2 w-10" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(project.projectCharter.cftTeam || []).map((m) => (
                          <tr key={m.id}>
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={m.department}
                                onChange={(e) =>
                                  onUpdateProject({
                                    ...project,
                                    projectCharter: {
                                      ...project.projectCharter,
                                      cftTeam: project.projectCharter.cftTeam.map((x) =>
                                        x.id === m.id ? { ...x, department: e.target.value } : x
                                      ),
                                    },
                                  })
                                }
                                className="w-full px-2 py-1 rounded border border-slate-200"
                              />
                            </td>
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={m.memberNames}
                                onChange={(e) =>
                                  onUpdateProject({
                                    ...project,
                                    projectCharter: {
                                      ...project.projectCharter,
                                      cftTeam: project.projectCharter.cftTeam.map((x) =>
                                        x.id === m.id ? { ...x, memberNames: e.target.value } : x
                                      ),
                                    },
                                  })
                                }
                                className="w-full px-2 py-1 rounded border border-slate-200"
                              />
                            </td>
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={m.role || ''}
                                onChange={(e) =>
                                  onUpdateProject({
                                    ...project,
                                    projectCharter: {
                                      ...project.projectCharter,
                                      cftTeam: project.projectCharter.cftTeam.map((x) =>
                                        x.id === m.id ? { ...x, role: e.target.value } : x
                                      ),
                                    },
                                  })
                                }
                                className="w-full px-2 py-1 rounded border border-slate-200"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <button
                                type="button"
                                aria-label="Remove CFT member"
                                onClick={() =>
                                  onUpdateProject({
                                    ...project,
                                    projectCharter: {
                                      ...project.projectCharter,
                                      cftTeam: project.projectCharter.cftTeam.filter(
                                        (x) => x.id !== m.id
                                      ),
                                    },
                                  })
                                }
                                className="p-1 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 2: SERVICE SCOPE, DEMAND & SLA                              */}
          {/* ================================================================ */}
          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Step 2: Service Scope, Demand &amp; Target SLA
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Define the customer, trigger, end event, and custom Work Unit Name (dynamically updates all metric labels).
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                  <label className="block">
                    <span className="font-bold text-slate-700">Service Stream Title</span>
                    <input
                      type="text"
                      value={profile.ssmTitle}
                      onChange={(e) => updateProfile({ ssmTitle: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Organization / Business Unit</span>
                    <input
                      type="text"
                      value={profile.organization}
                      onChange={(e) => updateProfile({ organization: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Service Family</span>
                    <input
                      type="text"
                      value={profile.serviceFamily}
                      onChange={(e) => updateProfile({ serviceFamily: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Work Unit Name (e.g., Tickets, POs, Invoices)</span>
                    <input
                      type="text"
                      value={profile.workUnitName}
                      onChange={(e) => updateProfile({ workUnitName: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-teal-400 bg-teal-50/40 font-semibold"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Customer Type</span>
                    <select
                      value={profile.customerType}
                      onChange={(e) => updateProfile({ customerType: e.target.value as SsmCustomerType })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="internal">Internal Customer</option>
                      <option value="external">External Customer</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Customer Name</span>
                    <input
                      type="text"
                      value={profile.customerName}
                      onChange={(e) => updateProfile({ customerName: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Service Start Trigger</span>
                    <input
                      type="text"
                      value={profile.serviceTrigger}
                      onChange={(e) => updateProfile({ serviceTrigger: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Service End Event</span>
                    <input
                      type="text"
                      value={profile.serviceEndEvent}
                      onChange={(e) => updateProfile({ serviceEndEvent: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </label>
                </div>

                <div className="pt-3 border-t border-slate-200 grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                  <label className="block">
                    <span className="font-bold text-slate-700">Demand Volume</span>
                    <input
                      type="number"
                      min={1}
                      value={profile.demandVolume}
                      onChange={(e) =>
                        updateProfile({ demandVolume: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Period</span>
                    <select
                      value={profile.demandPeriod}
                      onChange={(e) => updateProfile({ demandPeriod: e.target.value as SsmDemandPeriod })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="day">Per Day</option>
                      <option value="week">Per Week</option>
                      <option value="month">Per Month</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Work Days / Wk</span>
                    <input
                      type="number"
                      min={1}
                      max={7}
                      value={profile.workingDaysPerWeek}
                      onChange={(e) =>
                        updateProfile({
                          workingDaysPerWeek: Math.min(7, Math.max(1, Number(e.target.value) || 5)),
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Net Hrs / Day</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      step="0.5"
                      value={profile.netOperatingHrsPerDay}
                      onChange={(e) =>
                        updateProfile({
                          netOperatingHrsPerDay: Math.min(24, Math.max(1, Number(e.target.value) || 8)),
                        })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Target SLA (Hrs)</span>
                    <input
                      type="number"
                      min={0.5}
                      step="0.5"
                      value={profile.targetSlaHrs}
                      onChange={(e) =>
                        updateProfile({ targetSlaHrs: Math.max(0.5, Number(e.target.value) || 8) })
                      }
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                    />
                  </label>
                </div>
              </div>

              {/* Live Calculated Service Takt Card */}
              <div className="lg:col-span-4 bg-slate-900 text-white rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="text-xs font-extrabold text-teal-300">
                    Live Service Demand &amp; Takt Pace
                  </div>
                  <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[11px] text-slate-400">Service Takt Time</div>
                    <div className="text-2xl font-mono font-extrabold text-white mt-0.5 tabular-nums">
                      {metrics.taktTimeMin} min / {workUnit.replace(/s$/i, '')}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Must complete 1 {workUnit.replace(/s$/i, '').toLowerCase()} every {metrics.taktTimeMin} minutes to keep pace with demand.
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
                    <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                      <div className="text-[10.5px] font-sans text-slate-400">Daily Normalized Demand</div>
                      <div className="text-base font-extrabold text-teal-300 mt-0.5">
                        {metrics.dailyDemand} / day
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                      <div className="text-[10.5px] font-sans text-slate-400">Net Operating Time</div>
                      <div className="text-base font-extrabold text-white mt-0.5">
                        {metrics.netAvailableMinPerDay} min/d
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-300 pt-3 border-t border-white/10">
                  Target SLA: <strong className="font-mono text-white">{profile.targetSlaHrs} hrs</strong> ·
                  Current Projected Lead Time:{' '}
                  <strong className="font-mono text-amber-300">{metrics.totalLeadTimeHrs} hrs</strong> ({metrics.slaStatus})
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 3: ROLES (SWIMLANES) & INFORMATION SYSTEMS                  */}
          {/* ================================================================ */}
          {step === 3 && (
            <div className="space-y-5">
              {/* Roles / Swimlanes Table */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Step 3: Functional Roles (Swimlanes) &amp; Information Systems
                    </h2>
                    <p className="text-xs text-slate-500">
                      Each role becomes a horizontal swimlane on the SSM map with live FTE utilization calculation.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddRole}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Role Swimlane</span>
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                        <th className="py-2.5 px-3 w-20">Role ID</th>
                        <th className="py-2.5 px-3">Role Name</th>
                        <th className="py-2.5 px-3">Department</th>
                        <th className="py-2.5 px-3 w-28">Headcount FTE</th>
                        <th className="py-2.5 px-3 w-32">% Time on Service</th>
                        <th className="py-2.5 px-3 w-32">Hourly Cost (Opt)</th>
                        <th className="py-2.5 px-3 w-28 text-right">Live Util %</th>
                        <th className="py-2.5 px-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {state.roles.map((r) => {
                        const util = metrics.roleUtilizations.find((u) => u.roleId === r.roleId);
                        return (
                          <tr key={r.roleId}>
                            <td className="py-2 px-3 font-mono font-bold text-teal-800">{r.roleId}</td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={r.roleName}
                                onChange={(e) => handleUpdateRole(r.roleId, { roleName: e.target.value })}
                                className="w-full px-2 py-1 rounded border border-slate-300"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={r.department}
                                onChange={(e) => handleUpdateRole(r.roleId, { department: e.target.value })}
                                className="w-full px-2 py-1 rounded border border-slate-300"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="number"
                                min={0.1}
                                step="0.1"
                                value={r.totalHeadcountFte}
                                onChange={(e) =>
                                  handleUpdateRole(r.roleId, {
                                    totalHeadcountFte: Math.max(0.1, Number(e.target.value) || 0.1),
                                  })
                                }
                                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={r.pctTimeOnThisService}
                                onChange={(e) =>
                                  handleUpdateRole(r.roleId, {
                                    pctTimeOnThisService: Math.min(
                                      100,
                                      Math.max(1, Number(e.target.value) || 1)
                                    ),
                                  })
                                }
                                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="number"
                                min={0}
                                value={r.hourlyCostRate ?? ''}
                                placeholder="e.g. 55"
                                onChange={(e) =>
                                  handleUpdateRole(r.roleId, {
                                    hourlyCostRate:
                                      e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                                  })
                                }
                                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold tabular-nums">
                              <span
                                className={
                                  (util?.roleUtilizationPct ?? 0) >= 85
                                    ? 'text-red-600'
                                    : (util?.roleUtilizationPct ?? 0) >= 75
                                    ? 'text-amber-600'
                                    : 'text-emerald-700'
                                }
                              >
                                {util?.roleUtilizationPct ?? 0}%
                              </span>
                            </td>
                            <td className="py-2 px-2 text-right">
                              <button
                                type="button"
                                aria-label={`Delete role ${r.roleName}`}
                                disabled={state.roles.length <= 1}
                                onClick={() => handleDeleteRole(r.roleId)}
                                className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Information Systems Table */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Information Systems &amp; Channels (Information_Systems)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Mark manual copy-paste or standalone tools so the map flags digital friction automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSystem}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add System</span>
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                        <th className="py-2.5 px-3 w-24">System ID</th>
                        <th className="py-2.5 px-3">System / Tool Name</th>
                        <th className="py-2.5 px-3 w-52">Integration Level</th>
                        <th className="py-2.5 px-3 w-32">Uptime (%)</th>
                        <th className="py-2.5 px-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {state.systems.map((sys) => (
                        <tr key={sys.systemId}>
                          <td className="py-2 px-3 font-mono font-bold text-slate-700">{sys.systemId}</td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={sys.systemName}
                              onChange={(e) => handleUpdateSystem(sys.systemId, { systemName: e.target.value })}
                              className="w-full px-2 py-1 rounded border border-slate-300"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <select
                              value={sys.integrationLevel}
                              onChange={(e) =>
                                handleUpdateSystem(sys.systemId, {
                                  integrationLevel: e.target.value as SsmIntegrationLevel,
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                            >
                              <option value="api_integrated">API Integrated</option>
                              <option value="manual_copy_paste">Manual Copy-Paste</option>
                              <option value="standalone">Standalone / Siloed</option>
                            </select>
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min={50}
                              max={100}
                              step="0.1"
                              value={sys.systemUptimePct}
                              onChange={(e) =>
                                handleUpdateSystem(sys.systemId, {
                                  systemUptimePct: Math.min(100, Math.max(0, Number(e.target.value) || 99)),
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              aria-label={`Delete system ${sys.systemName}`}
                              onClick={() => handleDeleteSystem(sys.systemId)}
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 4: SERVICE PROCESS STEPS (QUICK VS EXPERT + SMART UNITS)    */}
          {/* ================================================================ */}
          {step === 4 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Step 4: Service Process Steps ({sortedSteps.length} Steps)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Enter Touch Time and Wait Time in seconds, minutes, hours, or days — automatically normalized to minutes internally. Drag rows or use arrows to reorder.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs">
                    <button
                      type="button"
                      onClick={() => setExpertMode(false)}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                        !expertMode ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      Quick Mode
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpertMode(true)}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors inline-flex items-center gap-1 ${
                        expertMode ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      <Sliders className="w-3 h-3" />
                      <span>Expert Mode</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddStep}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Step</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                      <th className="py-2.5 px-2 w-16 text-center">Order</th>
                      <th className="py-2.5 px-2.5 min-w-[175px]">Step Name</th>
                      <th className="py-2.5 px-2 w-36">Role</th>
                      <th className="py-2.5 px-2 w-28">Type</th>
                      <th
                        className="py-2.5 px-2 w-24"
                        title="VA = Value-Added for customer; BNVA = Business/Regulatory Necessary; NVA = Pure Waste"
                      >
                        <span className="inline-flex items-center gap-1">
                          Value <HelpCircle className="w-3 h-3 text-slate-400" />
                        </span>
                      </th>
                      <th
                        className="py-2.5 px-2 min-w-[138px]"
                        title="Hands-on active work time to process one unit"
                      >
                        <span className="inline-flex items-center gap-1">
                          Touch Time <HelpCircle className="w-3 h-3 text-slate-400" />
                        </span>
                      </th>
                      <th
                        className="py-2.5 px-2 min-w-[138px]"
                        title="Average queue/inbox waiting time before this step starts"
                      >
                        <span className="inline-flex items-center gap-1">
                          Wait Time <HelpCircle className="w-3 h-3 text-slate-400" />
                        </span>
                      </th>
                      <th
                        className="py-2.5 px-2 w-24"
                        title={`Number of pending ${workUnit} sitting in queue before this step`}
                      >
                        Queue ({workUnit.slice(0, 6)})
                      </th>
                      <th
                        className="py-2.5 px-2 w-20"
                        title="%C&A = % of work arriving complete & accurate without needing clarification or rework"
                      >
                        <span className="inline-flex items-center gap-1">
                          %C&amp;A <HelpCircle className="w-3 h-3 text-slate-400" />
                        </span>
                      </th>
                      <th className="py-2.5 px-2 w-32">Primary System</th>
                      {expertMode && (
                        <>
                          <th
                            className="py-2.5 px-2 w-24"
                            title="Minutes spent reworking each defective item"
                          >
                            Rework (m)
                          </th>
                          <th className="py-2.5 px-2 w-20">Batch</th>
                          <th className="py-2.5 px-2 w-20">FTE</th>
                          <th className="py-2.5 px-2 w-28">Exec Mode</th>
                        </>
                      )}
                      <th className="py-2.5 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedSteps.map((s, idx) => {
                      const ptUnit: SsmTimeUnit = s.ptDisplayUnit || 'min';
                      const wtUnit: SsmTimeUnit = s.wtDisplayUnit || (s.waitTimeMin >= 120 ? 'hrs' : 'min');
                      const ptShown = convertFromMinutes(
                        s.processTimeMin,
                        ptUnit,
                        profile.netOperatingHrsPerDay
                      );
                      const wtShown = convertFromMinutes(
                        s.waitTimeMin,
                        wtUnit,
                        profile.netOperatingHrsPerDay
                      );

                      return (
                        <tr
                          key={s.stepId}
                          draggable
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragIndex !== null) handleMoveStep(dragIndex, idx);
                            setDragIndex(null);
                          }}
                          className="hover:bg-slate-50/70"
                        >
                          <td className="py-2 px-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <span className="font-mono font-bold text-teal-800 mr-1">{s.stepId}</span>
                              <button
                                type="button"
                                aria-label={`Move ${s.stepId} up`}
                                disabled={idx === 0}
                                onClick={() => handleMoveStep(idx, idx - 1)}
                                className="p-0.5 text-slate-400 hover:text-slate-800 disabled:opacity-25"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${s.stepId} down`}
                                disabled={idx === sortedSteps.length - 1}
                                onClick={() => handleMoveStep(idx, idx + 1)}
                                className="p-0.5 text-slate-400 hover:text-slate-800 disabled:opacity-25"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2 px-2.5">
                            <input
                              type="text"
                              value={s.stepName}
                              onChange={(e) => handleUpdateStep(s.stepId, { stepName: e.target.value })}
                              className="w-full px-2 py-1 rounded border border-slate-300 font-medium"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={s.roleId}
                              onChange={(e) => handleUpdateStep(s.stepId, { roleId: e.target.value })}
                              className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white"
                            >
                              {state.roles.map((r) => (
                                <option key={r.roleId} value={r.roleId}>
                                  {r.roleId} · {r.roleName}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={s.stepType}
                              onChange={(e) =>
                                handleUpdateStep(s.stepId, { stepType: e.target.value as SsmStepType })
                              }
                              className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white"
                            >
                              <option value="task">Task</option>
                              <option value="approval">Approval</option>
                              <option value="decision">Decision</option>
                              <option value="automated">Automated</option>
                              <option value="external_wait">External Wait</option>
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={s.valueClass}
                              onChange={(e) =>
                                handleUpdateStep(s.stepId, { valueClass: e.target.value as SsmValueClass })
                              }
                              className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white font-bold"
                            >
                              <option value="VA">VA</option>
                              <option value="BNVA">BNVA</option>
                              <option value="NVA">NVA</option>
                            </select>
                          </td>

                          {/* Touch Time + Smart Unit Selector */}
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                step="0.5"
                                value={ptShown}
                                onChange={(e) =>
                                  handleUpdateStep(s.stepId, {
                                    processTimeMin: roundSsm(
                                      convertToMinutes(
                                        Number(e.target.value) || 0,
                                        ptUnit,
                                        profile.netOperatingHrsPerDay
                                      ),
                                      2
                                    ),
                                  })
                                }
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 font-mono"
                              />
                              <select
                                aria-label={`Touch time unit for ${s.stepId}`}
                                value={ptUnit}
                                onChange={(e) =>
                                  handleUpdateStep(s.stepId, {
                                    ptDisplayUnit: e.target.value as SsmTimeUnit,
                                  })
                                }
                                className="px-1 py-1 rounded border border-slate-200 bg-slate-50 font-mono text-[11px]"
                              >
                                <option value="sec">sec</option>
                                <option value="min">min</option>
                                <option value="hrs">hrs</option>
                                <option value="days">days</option>
                              </select>
                            </div>
                          </td>

                          {/* Wait Time + Smart Unit Selector */}
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                step="0.5"
                                value={wtShown}
                                onChange={(e) =>
                                  handleUpdateStep(s.stepId, {
                                    waitTimeMin: roundSsm(
                                      convertToMinutes(
                                        Number(e.target.value) || 0,
                                        wtUnit,
                                        profile.netOperatingHrsPerDay
                                      ),
                                      2
                                    ),
                                  })
                                }
                                className="w-16 px-1.5 py-1 rounded border border-slate-300 font-mono"
                              />
                              <select
                                aria-label={`Wait time unit for ${s.stepId}`}
                                value={wtUnit}
                                onChange={(e) =>
                                  handleUpdateStep(s.stepId, {
                                    wtDisplayUnit: e.target.value as SsmTimeUnit,
                                  })
                                }
                                className="px-1 py-1 rounded border border-slate-200 bg-slate-50 font-mono text-[11px]"
                              >
                                <option value="sec">sec</option>
                                <option value="min">min</option>
                                <option value="hrs">hrs</option>
                                <option value="days">days</option>
                              </select>
                            </div>
                          </td>

                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              value={s.backlogQueueUnits}
                              onChange={(e) =>
                                handleUpdateStep(s.stepId, {
                                  backlogQueueUnits: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={s.pctCompleteAccurate}
                              onChange={(e) =>
                                handleUpdateStep(s.stepId, {
                                  pctCompleteAccurate: Math.min(
                                    100,
                                    Math.max(0, Number(e.target.value) || 0)
                                  ),
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={s.primarySystemId}
                              onChange={(e) =>
                                handleUpdateStep(s.stepId, { primarySystemId: e.target.value })
                              }
                              className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white"
                            >
                              <option value="">— Manual —</option>
                              {state.systems.map((sys) => (
                                <option key={sys.systemId} value={sys.systemId}>
                                  {sys.systemName}
                                </option>
                              ))}
                            </select>
                          </td>

                          {expertMode && (
                            <>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={0}
                                  value={s.reworkEffortMin}
                                  onChange={(e) =>
                                    handleUpdateStep(s.stepId, {
                                      reworkEffortMin: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={1}
                                  value={s.batchSize}
                                  onChange={(e) =>
                                    handleUpdateStep(s.stepId, {
                                      batchSize: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.1"
                                  value={s.assignedFte}
                                  onChange={(e) =>
                                    handleUpdateStep(s.stepId, {
                                      assignedFte: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <select
                                  value={s.executionMode}
                                  onChange={(e) =>
                                    handleUpdateStep(s.stepId, {
                                      executionMode: e.target.value as SsmExecutionMode,
                                    })
                                  }
                                  className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white"
                                >
                                  <option value="manual">Manual</option>
                                  <option value="semi_auto">Semi-Auto</option>
                                  <option value="automated">Automated</option>
                                </select>
                              </td>
                            </>
                          )}

                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              aria-label={`Delete step ${s.stepId}`}
                              disabled={sortedSteps.length <= 1}
                              onClick={() => handleDeleteStep(s.stepId)}
                              className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-25"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 5: HANDOFFS, BRANCHES & REWORK LOOPS                        */}
          {/* ================================================================ */}
          {step === 5 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Step 5: Handoffs, Parallel/Conditional Branches &amp; Rework Loops
                  </h2>
                  <p className="text-xs text-slate-500">
                    Connect sequential flow, concurrent parallel work, conditional percentage splits, and backward rework loops.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoWireSequential}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                    <span>Auto-Generate Sequential Flow</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddHandoff('sequential')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Handoff</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddHandoff('rework')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Rework Loop</span>
                  </button>
                </div>
              </div>

              {/* Smart Validation Warnings */}
              {validationIssues.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5 text-xs text-amber-900">
                  <div className="font-extrabold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>Routing &amp; Quality Validation Notices ({validationIssues.length})</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11.5px]">
                    {validationIssues.map((iss, idx) => (
                      <li key={idx}>{iss.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                      <th className="py-2.5 px-3">From Step</th>
                      <th className="py-2.5 px-3">To Step</th>
                      <th className="py-2.5 px-3 w-36">Flow Type</th>
                      <th className="py-2.5 px-3 w-28">Split %</th>
                      <th className="py-2.5 px-3 w-36">Handoff Channel</th>
                      <th className="py-2.5 px-3 w-32">Transfer Delay (m)</th>
                      <th className="py-2.5 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.handoffs.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 px-3">
                          <select
                            value={h.fromStepId}
                            onChange={(e) => handleUpdateHandoff(h.id, { fromStepId: e.target.value })}
                            className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                          >
                            {sortedSteps.map((s) => (
                              <option key={s.stepId} value={s.stepId}>
                                {s.stepId} · {s.stepName}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={h.toStepId}
                            onChange={(e) => handleUpdateHandoff(h.id, { toStepId: e.target.value })}
                            className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                          >
                            {sortedSteps.map((s) => (
                              <option key={s.stepId} value={s.stepId}>
                                {s.stepId} · {s.stepName}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={h.flowType}
                            onChange={(e) =>
                              handleUpdateHandoff(h.id, { flowType: e.target.value as SsmFlowType })
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 bg-white font-semibold"
                          >
                            <option value="sequential">Sequential</option>
                            <option value="parallel">Parallel</option>
                            <option value="conditional">Conditional</option>
                            <option value="rework">Rework Loop</option>
                          </select>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={h.trafficSplitPct}
                            onChange={(e) =>
                              handleUpdateHandoff(h.id, {
                                trafficSplitPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={h.handoffChannel}
                            onChange={(e) =>
                              handleUpdateHandoff(h.id, {
                                handoffChannel: e.target.value as SsmHandoffChannel,
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                          >
                            {CHANNELS.map((ch) => (
                              <option key={ch} value={ch}>
                                {ch.replace('_', ' ')}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            value={h.transferDelayMin}
                            onChange={(e) =>
                              handleUpdateHandoff(h.id, {
                                transferDelayMin: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="py-2 px-2 text-right">
                          <button
                            type="button"
                            aria-label="Delete handoff"
                            onClick={() => handleDeleteHandoff(h.id)}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* STEP 6: INTERACTIVE CURRENT STATE SWIMLANE SSM CANVAS & KAIZEN   */}
          {/* ================================================================ */}
          {step === 6 && (
            <SsmCanvas
              state={state}
              onUpdateState={(next) => updateCurrentState(next)}
              canvasSvgId="ssm-current-swimlane-svg"
            />
          )}

          {/* ================================================================ */}
          {/* STEP 7: FUTURE STATE SIMULATOR, COMPARISON & EXPORT CENTER       */}
          {/* ================================================================ */}
          {step === 7 && (
            <SsmFutureSimulator project={project} onUpdateProject={onUpdateProject} />
          )}
        </div>
      </div>

      {/* Persistent Bottom Navigation Bar (Back / Save & Next) */}
      <div className="bg-white border-t border-slate-200 px-5 py-2.5 shrink-0 no-print">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={step <= 1}
            onClick={() => goStep(step - 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-slate-700"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <span className="text-xs text-slate-500 font-mono">
            Step {step} of 7 · {STEPS_META[step - 1].short}
          </span>

          {step < 7 ? (
            <button
              type="button"
              onClick={() => {
                // Mark Current Stage done when arriving at Step 6/7
                if (step === 5 && project.tracking.currentStage !== 'done') {
                  onUpdateProject({
                    ...project,
                    tracking: { ...project.tracking, currentStage: 'done' },
                  });
                }
                goStep(step + 1);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold shadow-xs"
            >
              <span>Save &amp; Next: {STEPS_META[step].short}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => goStep(6)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              <span>View Current State Map</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
