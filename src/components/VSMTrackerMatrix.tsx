import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Search,
  Download,
  Plus,
  Edit3,
  ExternalLink,
  X,
  Check,
  CalendarClock,
  Sliders,
} from 'lucide-react';
import {
  TRACKER_CFT_DEPARTMENTS,
  ValueStreamMap,
  VsmGovernanceTracking,
  VsmStageStatus,
} from '../types/vsm';
import {
  addMonthsToIsoDate,
  compareVsmStates,
  DEFAULT_REVIEW_INTERVAL_MONTHS,
  DerivedProjectStages,
  deriveProjectStageStatuses,
  findStrictFutureForCurrent,
  getNormalizedProjectCharter,
  getNormalizedTracking,
  inferCftInvolvementFromCharter,
  REVIEW_REMINDER_WINDOW_DAYS,
} from '../utils/vsmMath';
import { SsmProject } from '../types/ssm';
import { compareSsmStates, formatMinutesSmart } from '../modules/ssm/calculations';

interface VSMTrackerMatrixProps {
  maps: ValueStreamMap[];
  onUpdateMap: (updated: ValueStreamMap) => void;
  onSelectMap: (id: string) => void;
  onOpenWizardForMap: (id: string) => void;
  onNewMap: () => void;
  ssmProjects?: SsmProject[];
  onUpdateSsmProject?: (updated: SsmProject) => void;
  onSelectSsmProject?: (id: string, step?: number) => void;
}

interface TrackerRowModel {
  key: string;
  rowKind: 'product_vsm' | 'service_ssm';
  primaryMap: ValueStreamMap | null;
  ssmProject: SsmProject | null;
  currentMap: ValueStreamMap | null;
  futureMap: ValueStreamMap | null;
  trackingNumber?: string;
  title: string;
  familyLabel: string;
  tracking: VsmGovernanceTracking;
  stages: DerivedProjectStages;
  autoStages: DerivedProjectStages;
  autoCalculatedSavings: string;
  reviewAlert: 'overdue' | 'due_soon' | 'ok';
  nextReviewAlert: 'overdue' | 'due_soon' | 'ok';
}

function formatStageLabel(status: VsmStageStatus): string {
  if (status === 'done') return 'Done';
  if (status === 'in_progress') return 'In Progress';
  return 'Pending';
}

function getStageBadgeClass(status: VsmStageStatus): string {
  if (status === 'done') {
    return 'bg-[#65B741] text-slate-950 hover:bg-[#52a130]';
  }
  if (status === 'in_progress') {
    return 'bg-[#FACC15] text-slate-950 hover:bg-[#EAB308]';
  }
  return 'bg-slate-200 text-slate-600 hover:bg-slate-300';
}

function getNextCycledStage(status: VsmStageStatus): VsmStageStatus {
  if (status === 'pending') return 'in_progress';
  if (status === 'in_progress') return 'done';
  return 'pending';
}

function parseDateSafe(val?: string): Date | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  // Support YYYY-MM-DD or DD-MM-YYYY
  if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
    const [dd, mm, yyyy] = trimmed.split('-').map(Number);
    const d = new Date(yyyy, mm - 1, dd);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDisplayDate(val?: string): string {
  const d = parseDateSafe(val);
  if (!d) return val || '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function getDateAlertStatus(dateStr?: string): 'overdue' | 'due_soon' | 'ok' {
  const d = parseDateSafe(dateStr);
  if (!d) return 'ok';
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((targetMidnight - todayMidnight) / 86400000);
  if (diffDays < 0) return 'overdue';
  if (diffDays <= REVIEW_REMINDER_WINDOW_DAYS) return 'due_soon';
  return 'ok';
}

export const VSMTrackerMatrix: React.FC<VSMTrackerMatrixProps> = ({
  maps,
  onUpdateMap,
  onSelectMap,
  onOpenWizardForMap,
  onNewMap,
  ssmProjects = [],
  onUpdateSsmProject,
  onSelectSsmProject,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'due_or_overdue'>('all');
  const [groupingMode, setGroupingMode] = useState<'paired' | 'individual'>('paired');

  const [editingRowKind, setEditingRowKind] = useState<'product_vsm' | 'service_ssm'>('product_vsm');
  const [editingMapId, setEditingMapId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<VsmGovernanceTracking | null>(null);
  const [editTitleDraft, setEditTitleDraft] = useState<string>('');
  const [editFamilyDraft, setEditFamilyDraft] = useState<string>('');

  const trackerRows = useMemo<TrackerRowModel[]>(() => {
    const buildRow = (
      primaryMap: ValueStreamMap,
      currentMap: ValueStreamMap | null,
      futureMap: ValueStreamMap | null
    ): TrackerRowModel => {
      const tracking = getNormalizedTracking(primaryMap);
      const stages = deriveProjectStageStatuses(currentMap, futureMap, tracking);
      const autoStages = deriveProjectStageStatuses(currentMap, futureMap, {
        ...tracking,
        currentStage: undefined,
        futureStage: undefined,
        analysisStage: undefined,
      });

      let autoCalculatedSavings = '';
      if (currentMap && futureMap) {
        const cmp = compareVsmStates(currentMap, futureMap);
        const parts: string[] = [];
        if (cmp.deltas.leadTimeDaysReduction !== 0) {
          parts.push(
            `LT ${cmp.deltas.leadTimeDaysReduction > 0 ? '-' : '+'}${Math.abs(
              cmp.deltas.leadTimeDaysReduction
            )}d (${cmp.deltas.leadTimeReductionPercent}%)`
          );
        }
        if (cmp.deltas.wipUnitsReduction !== 0) {
          parts.push(`WIP -${cmp.deltas.wipReductionPercent}%`);
        }
        if (cmp.deltas.flowEfficiencyGainPercent !== 0) {
          parts.push(
            `PCE ${cmp.deltas.flowEfficiencyGainPercent > 0 ? '+' : ''}${
              cmp.deltas.flowEfficiencyGainPercent
            }%`
          );
        }
        autoCalculatedSavings = parts.join(' · ');
      }

      const nextReviewAlert = getDateAlertStatus(tracking.nextReviewDate);
      const reviewAlert =
        tracking.processChange === 'Yes' &&
        parseDateSafe(tracking.reviewDate) &&
        getDateAlertStatus(tracking.reviewDate) === 'overdue'
          ? 'due_soon'
          : 'ok';

      return {
        key: primaryMap.id,
        rowKind: 'product_vsm',
        primaryMap,
        ssmProject: null,
        currentMap,
        futureMap,
        trackingNumber:
          primaryMap.stateType === 'current' ? primaryMap.trackingNumber : undefined,
        title: primaryMap.title,
        familyLabel: primaryMap.productFamily,
        tracking,
        stages,
        autoStages,
        autoCalculatedSavings,
        reviewAlert,
        nextReviewAlert,
      };
    };

    const buildSsmRow = (proj: SsmProject): TrackerRowModel => {
      const todayIso = new Date().toISOString().split('T')[0];
      const baseTracking = proj.tracking || {
        vsmType: 'Service SSM',
        department: proj.serviceFamily || 'Service Operations',
        projectLeader: proj.projectCharter?.processOwner || '',
        champion: '',
        processChange: 'New' as const,
        reviewDate: todayIso,
        nextReviewDate: addMonthsToIsoDate(todayIso, DEFAULT_REVIEW_INTERVAL_MONTHS),
        savingsEuro: 0,
        lessonsLearned: '',
        jiraTicket: '',
        comments: '',
        cftInvolvement: inferCftInvolvementFromCharter(proj.projectCharter),
      };
      const tracking: VsmGovernanceTracking = {
        ...baseTracking,
        vsmType: baseTracking.vsmType || 'Service SSM',
        cftInvolvement:
          baseTracking.cftInvolvement && Object.keys(baseTracking.cftInvolvement).length > 0
            ? baseTracking.cftInvolvement
            : inferCftInvolvementFromCharter(proj.projectCharter),
      };

      const hasSteps = proj.currentState.steps.length > 0;
      const hasFuture = Boolean(proj.futureState);
      const hasKaizen = proj.currentState.kaizenLog.length > 0;

      const autoCurrent: VsmStageStatus = hasSteps ? 'done' : 'in_progress';
      const autoFuture: VsmStageStatus = hasFuture ? 'done' : 'pending';
      const autoAnalysis: VsmStageStatus =
        hasFuture && hasKaizen ? 'done' : hasKaizen ? 'in_progress' : 'pending';

      const autoStages: DerivedProjectStages = {
        current: { status: autoCurrent, isManual: false },
        future: { status: autoFuture, isManual: false },
        analysis: { status: autoAnalysis, isManual: false },
      };

      const stages: DerivedProjectStages = {
        current: {
          status: tracking.currentStage || autoCurrent,
          isManual: Boolean(tracking.currentStage),
        },
        future: {
          status: tracking.futureStage || autoFuture,
          isManual: Boolean(tracking.futureStage),
        },
        analysis: {
          status: tracking.analysisStage || autoAnalysis,
          isManual: Boolean(tracking.analysisStage),
        },
      };

      let autoCalculatedSavings = '';
      if (proj.futureState) {
        const cmp = compareSsmStates(proj.currentState, proj.futureState);
        const parts: string[] = [];
        if (cmp.deltas.leadTimeMinReduction !== 0) {
          parts.push(
            `LT -${formatMinutesSmart(Math.abs(cmp.deltas.leadTimeMinReduction))} (${cmp.deltas.leadTimeReductionPct}%)`
          );
        }
        if (cmp.deltas.pceGainPts !== 0) {
          parts.push(`PCE ${cmp.deltas.pceGainPts > 0 ? '+' : ''}${cmp.deltas.pceGainPts} pts`);
        }
        if (cmp.deltas.rolledCaGainPts !== 0) {
          parts.push(`%C&A ${cmp.deltas.rolledCaGainPts > 0 ? '+' : ''}${cmp.deltas.rolledCaGainPts} pts`);
        }
        autoCalculatedSavings = parts.join(' · ');
      }

      const nextReviewAlert = getDateAlertStatus(tracking.nextReviewDate);
      const reviewAlert =
        tracking.processChange === 'Yes' &&
        parseDateSafe(tracking.reviewDate) &&
        getDateAlertStatus(tracking.reviewDate) === 'overdue'
          ? 'due_soon'
          : 'ok';

      return {
        key: `ssm:${proj.id}`,
        rowKind: 'service_ssm',
        primaryMap: null,
        ssmProject: proj,
        currentMap: null,
        futureMap: null,
        trackingNumber: proj.trackingNumber,
        title: proj.title,
        familyLabel: `${proj.serviceFamily} · ${proj.currentState.profile.workUnitName}`,
        tracking,
        stages,
        autoStages,
        autoCalculatedSavings,
        reviewAlert,
        nextReviewAlert,
      };
    };

    let productRows: TrackerRowModel[];
    if (groupingMode === 'individual') {
      productRows = maps.map((m) =>
        buildRow(
          m,
          m.stateType === 'current' ? m : null,
          m.stateType === 'future' ? m : null
        )
      );
    } else {
      const currentMaps = maps.filter((m) => m.stateType === 'current');
      const pairedFutureIds = new Set<string>();
      const rows: TrackerRowModel[] = [];

      currentMaps.forEach((curr) => {
        const matchedFuture = findStrictFutureForCurrent(curr, maps);
        if (matchedFuture) {
          pairedFutureIds.add(matchedFuture.id);
        }
        rows.push(buildRow(curr, curr, matchedFuture));
      });

      maps
        .filter((m) => m.stateType === 'future' && !pairedFutureIds.has(m.id))
        .forEach((fut) => {
          rows.push(buildRow(fut, null, fut));
        });

      productRows = rows;
    }

    const ssmRows = ssmProjects.map(buildSsmRow);
    return [...productRows, ...ssmRows];
  }, [maps, ssmProjects, groupingMode]);

  const distinctTypes = useMemo(() => {
    const s = new Set(trackerRows.map((r) => r.tracking.vsmType).filter(Boolean));
    return Array.from(s).sort();
  }, [trackerRows]);

  const distinctDepts = useMemo(() => {
    const s = new Set(trackerRows.map((r) => r.tracking.department).filter(Boolean));
    return Array.from(s).sort();
  }, [trackerRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return trackerRows.filter((row) => {
      if (typeFilter !== 'all' && row.tracking.vsmType !== typeFilter) return false;
      if (deptFilter !== 'all' && row.tracking.department !== deptFilter) return false;
      if (
        reviewFilter === 'due_or_overdue' &&
        row.nextReviewAlert === 'ok'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (row.trackingNumber || '').toLowerCase().includes(q) ||
        row.title.toLowerCase().includes(q) ||
        row.familyLabel.toLowerCase().includes(q) ||
        row.tracking.vsmType.toLowerCase().includes(q) ||
        row.tracking.department.toLowerCase().includes(q) ||
        row.tracking.projectLeader.toLowerCase().includes(q) ||
        row.tracking.champion.toLowerCase().includes(q) ||
        row.tracking.jiraTicket.toLowerCase().includes(q) ||
        row.tracking.comments.toLowerCase().includes(q) ||
        row.tracking.lessonsLearned.toLowerCase().includes(q)
      );
    });
  }, [trackerRows, searchQuery, typeFilter, deptFilter, reviewFilter]);

  const summaryStats = useMemo(() => {
    const total = trackerRows.length;
    const withFuture = trackerRows.filter((r) => r.stages.future.status === 'done').length;
    const analysisDone = trackerRows.filter((r) => r.stages.analysis.status === 'done').length;
    const reviewsDue = trackerRows.filter((r) => r.nextReviewAlert !== 'ok').length;
    const totalEuro = trackerRows.reduce((sum, r) => sum + (r.tracking.savingsEuro || 0), 0);
    return { total, withFuture, analysisDone, reviewsDue, totalEuro };
  }, [trackerRows]);

  const handleCycleStage = (
    row: TrackerRowModel,
    stageField: 'currentStage' | 'futureStage' | 'analysisStage',
    currentEffectiveStatus: VsmStageStatus
  ) => {
    const nextStatus = getNextCycledStage(currentEffectiveStatus);
    if (row.rowKind === 'service_ssm' && row.ssmProject && onUpdateSsmProject) {
      onUpdateSsmProject({
        ...row.ssmProject,
        tracking: {
          ...row.tracking,
          [stageField]: nextStatus,
        },
      });
      return;
    }
    if (!row.primaryMap) return;
    const target = row.primaryMap;
    const current = getNormalizedTracking(target);
    onUpdateMap({
      ...target,
      tracking: {
        ...current,
        [stageField]: nextStatus,
      },
    });
  };

  const handleToggleDepartmentFlag = (row: TrackerRowModel, deptKey: string) => {
    if (row.rowKind === 'service_ssm' && row.ssmProject && onUpdateSsmProject) {
      onUpdateSsmProject({
        ...row.ssmProject,
        tracking: {
          ...row.tracking,
          cftInvolvement: {
            ...row.tracking.cftInvolvement,
            [deptKey]: !row.tracking.cftInvolvement[deptKey],
          },
        },
      });
      return;
    }
    if (!row.primaryMap) return;
    const target = row.primaryMap;
    const current = getNormalizedTracking(target);
    const updated: ValueStreamMap = {
      ...target,
      tracking: {
        ...current,
        cftInvolvement: {
          ...current.cftInvolvement,
          [deptKey]: !current.cftInvolvement[deptKey],
        },
      },
    };
    onUpdateMap(updated);
  };

  const openEditModal = (row: TrackerRowModel) => {
    setEditingRowKind(row.rowKind);
    setEditingMapId(
      row.rowKind === 'service_ssm' ? row.ssmProject?.id || null : row.primaryMap?.id || null
    );
    setEditDraft(JSON.parse(JSON.stringify(row.tracking)));
    setEditTitleDraft(row.title);
    setEditFamilyDraft(
      row.rowKind === 'service_ssm'
        ? row.ssmProject?.serviceFamily || ''
        : row.primaryMap?.productFamily || ''
    );
  };

  const handleSaveEditModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMapId || !editDraft) return;
    if (editingRowKind === 'service_ssm' && onUpdateSsmProject) {
      const target = ssmProjects.find((p) => p.id === editingMapId);
      if (!target) return;
      onUpdateSsmProject({
        ...target,
        title: editTitleDraft.trim() || target.title,
        serviceFamily: editFamilyDraft.trim() || target.serviceFamily,
        projectCharter: {
          ...target.projectCharter,
          processOwner: editDraft.projectLeader || target.projectCharter.processOwner,
        },
        tracking: editDraft,
      });
      setEditingMapId(null);
      setEditDraft(null);
      return;
    }

    const target = maps.find((m) => m.id === editingMapId);
    if (!target) return;

    const charter = getNormalizedProjectCharter(target);
    onUpdateMap({
      ...target,
      title: editTitleDraft.trim() || target.title,
      productFamily: editFamilyDraft.trim() || target.productFamily,
      projectCharter: {
        ...charter,
        processOwner: editDraft.projectLeader || charter.processOwner,
      },
      tracking: editDraft,
    });
    setEditingMapId(null);
    setEditDraft(null);
  };

  const handleExportTrackerExcel = () => {
    const headers = [
      'Tracking #',
      'Type',
      'Line or Process',
      'Department',
      'Project Leader',
      'Champion',
      'Current Stage (C)',
      'Future Stage (F)',
      'Analysis Stage (A)',
      'Process Change',
      'Creation / Review Date',
      'Calculated Savings (if Appl.)',
      'Savings in Euro',
      'Lessons Learned or Best Practice',
      'Jira',
      'Next Review Date',
      ...TRACKER_CFT_DEPARTMENTS.map((d) => d.label),
      'Comments',
    ];

    const sheetRows = filteredRows.map((row) => {
      const record: Record<string, unknown> = {
        'Tracking #': row.trackingNumber || '',
        Type: row.tracking.vsmType,
        'Line or Process': row.title,
        Department: row.tracking.department,
        'Project Leader': row.tracking.projectLeader,
        Champion: row.tracking.champion,
        'Current Stage (C)': formatStageLabel(row.stages.current.status),
        'Future Stage (F)': formatStageLabel(row.stages.future.status),
        'Analysis Stage (A)': formatStageLabel(row.stages.analysis.status),
        'Process Change': row.tracking.processChange,
        'Creation / Review Date': formatDisplayDate(row.tracking.reviewDate),
        'Calculated Savings (if Appl.)':
          row.tracking.calculatedSavingsText || row.autoCalculatedSavings || '',
        'Savings in Euro': row.tracking.savingsEuro,
        'Lessons Learned or Best Practice': row.tracking.lessonsLearned,
        Jira: row.tracking.jiraTicket,
        'Next Review Date': formatDisplayDate(row.tracking.nextReviewDate),
      };
      TRACKER_CFT_DEPARTMENTS.forEach((d) => {
        record[d.label] = row.tracking.cftInvolvement[d.key] ? 1 : '';
      });
      record['Comments'] = row.tracking.comments;
      return record;
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sheetRows, { header: headers });
    ws['!cols'] = headers.map((h) => ({
      wch:
        h === 'Line or Process' || h === 'Lessons Learned or Best Practice' || h === 'Comments'
          ? 34
          : h.length > 14
          ? 20
          : 12,
    }));
    XLSX.utils.book_append_sheet(wb, ws, 'VSM_Master_Tracker');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const blob = new Blob([new Uint8Array(out)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VSM_Master_Tracker_${new Date().toISOString().split('T')[0]}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Top Workspace Header & Summary Metrics */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 space-y-4 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              Master VSM Tracker
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-0.5">
              <p className="text-xs text-slate-500">
                Central governance matrix tracking Current (C), Future (F) &amp; Analysis (A) stages, review schedules, Euro savings, and CFT involvement across all Value Streams.
              </p>
              <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#65B741] border border-slate-400" />
                  Done
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#FACC15] border border-slate-400" />
                  In Progress
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-xs bg-slate-200 border border-slate-400" />
                  Pending
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportTrackerExcel}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Tracker (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={onNewMap}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New VSM</span>
            </button>
          </div>
        </div>

        {/* 4-Metric Strip + Filters Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          {/* Compact 4-Stat Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Tracked Value Streams</div>
              <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                {summaryStats.total}
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Future / Analysis Done</div>
              <div className="text-base font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                {summaryStats.withFuture} / {summaryStats.analysisDone}
                <span className="text-xs font-normal text-slate-500 ml-1">
                  of {summaryStats.total}
                </span>
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Reviews Due / Overdue</div>
              <div
                className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                  summaryStats.reviewsDue > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {summaryStats.reviewsDue}
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Total Euro Savings</div>
              <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                €{summaryStats.totalEuro.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search line, leader, champion, Jira..."
                className="pl-8 pr-3 py-1.5 w-56 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="Filter by VSM Type"
            >
              <option value="all">All Types</option>
              {distinctTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="Filter by Department"
            >
              <option value="all">All Departments</option>
              {distinctDepts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                setReviewFilter((prev) =>
                  prev === 'all' ? 'due_or_overdue' : 'all'
                )
              }
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition-colors whitespace-nowrap ${
                reviewFilter === 'due_or_overdue'
                  ? 'bg-amber-50 border-amber-400 text-amber-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Due / Overdue</span>
            </button>

            <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setGroupingMode('paired')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  groupingMode === 'paired'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Value Stream
              </button>
              <button
                type="button"
                onClick={() => setGroupingMode('individual')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  groupingMode === 'individual'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Maps
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main High-Density Tracking Matrix Table */}
      <div className="flex-1 overflow-auto p-4">
        {filteredRows.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <div className="max-w-md text-center bg-white border border-slate-200 rounded-xl p-8 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                No Matching Value Stream Records
              </h3>
              <p className="text-xs text-slate-500">
                Adjust your search or filters, or create a new Value Stream Map to start tracking governance, review dates, and savings.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setTypeFilter('all');
                  setDeptFilter('all');
                  setReviewFilter('all');
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
              >
                Reset Filters
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-300 rounded-lg overflow-auto max-h-full">
            <table className="w-full border-collapse text-xs text-slate-800">
              <thead className="sticky top-0 z-20 bg-slate-200 text-slate-800 border-b border-slate-300">
                <tr>
                  <th className="sticky left-0 z-30 bg-slate-200 border-r border-slate-300 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap min-w-[105px]">
                    Type
                  </th>
                  <th className="sticky left-[105px] z-30 bg-slate-200 border-r border-slate-300 px-3 py-2.5 text-left font-semibold min-w-[230px]">
                    Line or Process
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap">
                    Department
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap">
                    Project Leader
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap">
                    Champion
                  </th>
                  <th
                    className="border-r border-slate-300 px-2 py-2.5 text-center font-semibold whitespace-nowrap"
                    title="C = Current Stage · F = Future Stage · A = Analysis Stage (Auto-maintained by project status; click any badge to override)"
                  >
                    Stage (C / F / A)
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Process Change
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Creation / Review Date
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-left font-semibold min-w-[140px]">
                    Calculated Savings (if Appl.)
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-right font-semibold whitespace-nowrap">
                    Savings in Euro
                  </th>
                  <th className="border-r border-slate-300 px-3 py-2.5 text-left font-semibold min-w-[210px]">
                    Lessons Learned or Best Practice
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap">
                    Jira
                  </th>
                  <th className="border-r border-slate-300 px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Next Review Date
                  </th>
                  {TRACKER_CFT_DEPARTMENTS.map((dept) => (
                    <th
                      key={dept.key}
                      className="border-r border-slate-300 px-2 py-2.5 text-center font-semibold whitespace-nowrap min-w-[54px]"
                      title={`Click cells in this column to toggle ${dept.label} CFT participation`}
                    >
                      {dept.label}
                    </th>
                  ))}
                  <th className="border-r border-slate-300 px-3 py-2.5 text-left font-semibold min-w-[200px]">
                    Comments
                  </th>
                  <th className="sticky right-0 z-30 bg-slate-200 px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                    Manage
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {filteredRows.map((row) => {
                  const { primaryMap, ssmProject, tracking } = row;
                  const calcSavingsDisplay =
                    tracking.calculatedSavingsText?.trim() || row.autoCalculatedSavings;
                  const isSsm = row.rowKind === 'service_ssm';

                  return (
                    <tr
                      key={row.key}
                      className="hover:bg-blue-50/40 transition-colors bg-white"
                    >
                      {/* Type (Navy/Blue for Product VSM, Teal/Emerald for Service SSM) */}
                      <td
                        className={`sticky left-0 z-10 border-r border-slate-200 px-2.5 py-2 font-semibold whitespace-nowrap text-white ${
                          isSsm ? 'bg-teal-700' : 'bg-[#0B63B6]'
                        }`}
                      >
                        {tracking.vsmType}
                      </td>

                      {/* Line or Process */}
                      <td className="sticky left-[105px] z-10 bg-white border-r border-slate-200 px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          {row.trackingNumber && (
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-white font-mono text-[10px] font-extrabold tracking-wider shrink-0 ${
                                isSsm ? 'bg-teal-900' : 'bg-slate-900'
                              }`}
                            >
                              #{row.trackingNumber}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isSsm && ssmProject) {
                                onSelectSsmProject?.(ssmProject.id, 6);
                              } else if (primaryMap) {
                                onSelectMap(primaryMap.id);
                              }
                            }}
                            className={`text-left font-semibold text-slate-900 hover:underline leading-snug ${
                              isSsm ? 'hover:text-teal-700' : 'hover:text-blue-700'
                            }`}
                            title={isSsm ? 'Open Service SSM Swimlane Map' : 'Open Value Stream Diagram'}
                          >
                            {row.title}
                          </button>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[220px]">
                          {row.familyLabel}
                        </div>
                      </td>

                      {/* Department */}
                      <td className="border-r border-slate-200 px-2.5 py-2 whitespace-nowrap text-slate-700">
                        {tracking.department}
                      </td>

                      {/* Project Leader */}
                      <td className="border-r border-slate-200 px-2.5 py-2 whitespace-nowrap text-slate-800">
                        {tracking.projectLeader || '—'}
                      </td>

                      {/* Champion */}
                      <td className="border-r border-slate-200 px-2.5 py-2 whitespace-nowrap text-slate-800">
                        {tracking.champion || '—'}
                      </td>

                      {/* Stage (C = Current | F = Future | A = Analysis) */}
                      <td className="border-r border-slate-200 px-1.5 py-1.5 text-center whitespace-nowrap">
                        <div className="inline-flex border border-slate-300 rounded overflow-hidden font-mono font-bold text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              handleCycleStage(
                                row,
                                'currentStage',
                                row.stages.current.status
                              )
                            }
                            className={`w-6 h-6 flex items-center justify-center border-r border-slate-300 transition-colors ${getStageBadgeClass(
                              row.stages.current.status
                            )}`}
                            title={`Current Stage (C): ${formatStageLabel(
                              row.stages.current.status
                            )} (${
                              row.stages.current.isManual ? 'Manual' : 'Auto from project'
                            }) — Click to cycle`}
                          >
                            C
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleCycleStage(
                                row,
                                'futureStage',
                                row.stages.future.status
                              )
                            }
                            className={`w-6 h-6 flex items-center justify-center border-r border-slate-300 transition-colors ${getStageBadgeClass(
                              row.stages.future.status
                            )}`}
                            title={`Future Stage (F): ${formatStageLabel(
                              row.stages.future.status
                            )} (${
                              row.stages.future.isManual ? 'Manual' : 'Auto from project'
                            }) — Click to cycle`}
                          >
                            F
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleCycleStage(
                                row,
                                'analysisStage',
                                row.stages.analysis.status
                              )
                            }
                            className={`w-6 h-6 flex items-center justify-center transition-colors ${getStageBadgeClass(
                              row.stages.analysis.status
                            )}`}
                            title={`Analysis Stage (A): ${formatStageLabel(
                              row.stages.analysis.status
                            )} (${
                              row.stages.analysis.isManual ? 'Manual' : 'Auto from project'
                            }) — Click to cycle`}
                          >
                            A
                          </button>
                        </div>
                      </td>

                      {/* Process Change */}
                      <td
                        className={`border-r border-slate-200 px-2.5 py-2 text-center whitespace-nowrap ${
                          tracking.processChange === 'Yes'
                            ? 'font-bold text-slate-900'
                            : tracking.processChange === 'New'
                            ? 'font-semibold text-blue-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {tracking.processChange}
                      </td>

                      {/* Creation / Review Date */}
                      <td
                        className={`border-r border-slate-200 px-2.5 py-2 text-center font-mono tabular-nums whitespace-nowrap ${
                          row.reviewAlert !== 'ok' || tracking.processChange === 'Yes'
                            ? 'bg-[#FEF08A] font-bold text-slate-900'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatDisplayDate(tracking.reviewDate)}
                      </td>

                      {/* Calculated Savings */}
                      <td className="border-r border-slate-200 px-2.5 py-2 text-slate-700 font-mono tabular-nums">
                        {calcSavingsDisplay || '—'}
                      </td>

                      {/* Savings in Euro */}
                      <td className="border-r border-slate-200 px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        €{(tracking.savingsEuro || 0).toLocaleString()}
                      </td>

                      {/* Lessons Learned */}
                      <td className="border-r border-slate-200 px-3 py-2 text-slate-700 max-w-[260px]">
                        <div className="line-clamp-2" title={tracking.lessonsLearned}>
                          {tracking.lessonsLearned || '—'}
                        </div>
                      </td>

                      {/* Jira */}
                      <td className="border-r border-slate-200 px-2.5 py-2 whitespace-nowrap font-mono">
                        {tracking.jiraTicket ? (
                          tracking.jiraTicket.startsWith('http') ? (
                            <a
                              href={tracking.jiraTicket}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              <span>Jira</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-blue-700 font-medium">
                              {tracking.jiraTicket}
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      {/* Next Review Date */}
                      <td
                        className={`border-r border-slate-200 px-2.5 py-2 text-center font-mono tabular-nums whitespace-nowrap ${
                          row.nextReviewAlert === 'overdue'
                            ? 'bg-red-100 text-red-900 font-bold'
                            : row.nextReviewAlert === 'due_soon'
                            ? 'bg-[#FEF08A] text-slate-900 font-bold'
                            : 'text-slate-700'
                        }`}
                        title={
                          row.nextReviewAlert === 'overdue'
                            ? 'Review overdue — email Process Owner'
                            : row.nextReviewAlert === 'due_soon'
                            ? 'Review due within 10 days — email Process Owner'
                            : 'Scheduled review date (default +1.5 years)'
                        }
                      >
                        {formatDisplayDate(tracking.nextReviewDate)}
                      </td>

                      {/* 12 Department Participation Flags (Click to toggle 1 / blank) */}
                      {TRACKER_CFT_DEPARTMENTS.map((dept) => {
                        const involved = Boolean(tracking.cftInvolvement[dept.key]);
                        return (
                          <td
                            key={dept.key}
                            className="border-r border-slate-200 p-0 text-center font-mono tabular-nums"
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleDepartmentFlag(row, dept.key)}
                              className={`w-full h-9 flex items-center justify-center transition-colors ${
                                involved
                                  ? 'font-bold text-slate-900 hover:bg-emerald-50'
                                  : 'text-slate-300 hover:bg-slate-100 hover:text-slate-500'
                              }`}
                              title={`Toggle ${dept.label} involvement for ${row.title}`}
                            >
                              {involved ? '1' : ''}
                            </button>
                          </td>
                        );
                      })}

                      {/* Comments */}
                      <td className="border-r border-slate-200 px-3 py-2 text-slate-700 max-w-[240px]">
                        <div className="line-clamp-2" title={tracking.comments}>
                          {tracking.comments || '—'}
                        </div>
                      </td>

                      {/* Manage Row Actions */}
                      <td className="sticky right-0 z-10 bg-white px-2.5 py-1.5 whitespace-nowrap text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 transition-colors"
                            title="Edit Tracker Fields"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isSsm && ssmProject) {
                                onSelectSsmProject?.(ssmProject.id, 1);
                              } else if (primaryMap) {
                                onOpenWizardForMap(primaryMap.id);
                              }
                            }}
                            className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
                            title={isSsm ? 'Open 7-Step Service SSM Wizard' : 'Open Full Data Input Wizard'}
                          >
                            <Sliders className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inline Governance Edit Modal */}
      {editingMapId && editDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Update VSM Tracker Entry
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Changes sync directly with Data Input Step 1 and VSM_Database.xlsx.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingMapId(null);
                  setEditDraft(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditModal} className="p-5 overflow-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Line or Process (Title)
                  </label>
                  <input
                    type="text"
                    required
                    value={editTitleDraft}
                    onChange={(e) => setEditTitleDraft(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Product Family
                  </label>
                  <input
                    type="text"
                    value={editFamilyDraft}
                    onChange={(e) => setEditFamilyDraft(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Type</label>
                  <select
                    value={editDraft.vsmType}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, vsmType: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Product VSM">Product VSM</option>
                    <option value="Service SSM">Service SSM</option>
                    <option value="Supplier VSM">Supplier VSM</option>
                    <option value="Process VSM">Process VSM</option>
                    <option value="Logistics VSM">Logistics VSM</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={editDraft.department}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, department: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Project Leader
                  </label>
                  <input
                    type="text"
                    value={editDraft.projectLeader}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, projectLeader: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Champion
                  </label>
                  <input
                    type="text"
                    value={editDraft.champion}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, champion: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Process Change
                  </label>
                  <select
                    value={editDraft.processChange}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        processChange: e.target.value as 'Yes' | 'No' | 'New',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                    <option value="New">New</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jira</label>
                  <input
                    type="text"
                    value={editDraft.jiraTicket}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, jiraTicket: e.target.value })
                    }
                    placeholder="Ticket key or URL"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Process Owner Email
                  </label>
                  <input
                    type="email"
                    value={editDraft.processOwnerEmail || ''}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, processOwnerEmail: e.target.value })
                    }
                    placeholder="owner@company.com (used for 10-day review reminder email)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Creation / Review Date
                  </label>
                  <input
                    type="date"
                    value={editDraft.reviewDate}
                    onChange={(e) => {
                      const newDate = e.target.value;
                      const autoNext = addMonthsToIsoDate(
                        newDate,
                        DEFAULT_REVIEW_INTERVAL_MONTHS
                      );
                      setEditDraft({
                        ...editDraft,
                        reviewDate: newDate,
                        nextReviewDate: autoNext || editDraft.nextReviewDate,
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Next Review Date <span className="font-normal text-slate-500">(Default: +1.5 yrs)</span>
                  </label>
                  <input
                    type="date"
                    value={editDraft.nextReviewDate}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, nextReviewDate: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                  {(() => {
                    const activeRow = trackerRows.find((r) =>
                      editingRowKind === 'service_ssm'
                        ? r.ssmProject?.id === editingMapId
                        : r.primaryMap?.id === editingMapId
                    );
                    const autoC = activeRow?.autoStages.current.status || 'pending';
                    const autoF = activeRow?.autoStages.future.status || 'pending';
                    const autoA = activeRow?.autoStages.analysis.status || 'pending';
                    return (
                      <>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            Current Stage (C)
                          </label>
                          <select
                            value={editDraft.currentStage || ''}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                currentStage: (e.target.value || undefined) as
                                  | VsmStageStatus
                                  | undefined,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">
                              Auto ({formatStageLabel(autoC)})
                            </option>
                            <option value="done">Done</option>
                            <option value="in_progress">In Progress</option>
                            <option value="pending">Pending</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            Future Stage (F)
                          </label>
                          <select
                            value={editDraft.futureStage || ''}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                futureStage: (e.target.value || undefined) as
                                  | VsmStageStatus
                                  | undefined,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">
                              Auto ({formatStageLabel(autoF)})
                            </option>
                            <option value="done">Done</option>
                            <option value="in_progress">In Progress</option>
                            <option value="pending">Pending</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            Analysis Stage (A)
                          </label>
                          <select
                            value={editDraft.analysisStage || ''}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                analysisStage: (e.target.value || undefined) as
                                  | VsmStageStatus
                                  | undefined,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">
                              Auto ({formatStageLabel(autoA)})
                            </option>
                            <option value="done">Done</option>
                            <option value="in_progress">In Progress</option>
                            <option value="pending">Pending</option>
                          </select>
                        </div>
                      </>
                    );
                  })()}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Savings in Euro (€)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={editDraft.savingsEuro}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        savingsEuro: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Calculated Savings (if Appl.)
                  </label>
                  <input
                    type="text"
                    value={editDraft.calculatedSavingsText || ''}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        calculatedSavingsText: e.target.value,
                      })
                    }
                    placeholder="Auto-computed if blank"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Lessons Learned or Best Practice
                  </label>
                  <textarea
                    rows={2}
                    value={editDraft.lessonsLearned}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, lessonsLearned: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Comments
                  </label>
                  <input
                    type="text"
                    value={editDraft.comments}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, comments: e.target.value })
                    }
                    placeholder="e.g., Reviewed. No Change in VSM"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">
                    CFT Department Participation (1 = Involved)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const target = maps.find((m) => m.id === editingMapId);
                      if (!target) return;
                      const inferred = inferCftInvolvementFromCharter(
                        getNormalizedProjectCharter(target)
                      );
                      setEditDraft({ ...editDraft, cftInvolvement: inferred });
                    }}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                  >
                    Sync from Project Charter CFT
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {TRACKER_CFT_DEPARTMENTS.map((d) => {
                    const active = Boolean(editDraft.cftInvolvement[d.key]);
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() =>
                          setEditDraft({
                            ...editDraft,
                            cftInvolvement: {
                              ...editDraft.cftInvolvement,
                              [d.key]: !active,
                            },
                          })
                        }
                        className={`px-2 py-1.5 rounded border text-[11px] font-semibold flex items-center justify-between gap-1 transition-colors ${
                          active
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <span className="truncate">{d.label}</span>
                        <span className="font-mono font-bold">{active ? '1' : '—'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    const id = editingMapId;
                    setEditingMapId(null);
                    setEditDraft(null);
                    onOpenWizardForMap(id);
                  }}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  Open Full Data Input Wizard &rarr;
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMapId(null);
                      setEditDraft(null);
                    }}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
