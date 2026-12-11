import React, { useState, useMemo } from 'react';
import {
  FolderArchive,
  Search,
  Plus,
  Trash2,
  Download,
  Upload,
  LayoutGrid,
  GitBranch,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  ArrowUpDown,
  FileSpreadsheet,
  Presentation,
  X,
  Hash,
  CopyPlus,
  Workflow,
  RefreshCw,
  History,
  Sparkles,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import {
  calculateVsmMetrics,
  findStrictFutureForCurrent,
} from '../utils/vsmMath';
import { MultiLineNetwork } from '../types/multiLine';
import { evaluateMultiLineNetwork } from '../utils/multiLineMath';
import { downloadMultiLineExcel } from '../services/multiLineExcel';
import { SsmProject } from '../types/ssm';
import { calculateSsmMetrics, formatMinutesSmart } from '../modules/ssm/calculations';
import { downloadSsmExcelTemplate, downloadSsmProjectExcel } from '../modules/ssm/excelService';
import { WorkspaceMode } from './WorkspaceSelectorScreen';

interface ArchiveLibraryProps {
  workspaceMode: WorkspaceMode;
  maps: ValueStreamMap[];
  activeMapId: string;
  onSelectMap: (id: string) => void;
  onOpenWizardForMap?: (id: string) => void;
  onCompareMap?: (id: string) => void;
  onOpenPresentationForMap?: (id: string) => void;
  onCloneToFuture: (sourceMap: ValueStreamMap) => void;
  onUploadFutureStateForProject: (
    sourceMap: ValueStreamMap,
    file: File
  ) => Promise<{ success: boolean; error?: string }>;
  onDeleteMap: (id: string) => void;
  onNewMap: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onOpenExcelDb: () => void;
  onExportExcel: () => void;
  onImportExcel: (file: File) => void;
  onDownloadExcelTemplate?: () => void;
  onCreateNewProjectFromExcel?: (file: File) => void;
  linkedExcelName?: string | null;
  multiLineNetworks?: MultiLineNetwork[];
  activeProjectKind?: 'single' | 'multiline' | 'service_ssm';
  activeMultiLineNetworkId?: string;
  onSelectMultiLineDiagram?: (id: string, stateView?: 'current' | 'future') => void;
  onOpenMultiLineDataInput?: (id: string) => void;
  onCreateMultiLineFuture?: (id: string) => void;
  onDeleteMultiLineNetwork?: (id: string) => void;
  ssmProjects?: SsmProject[];
  activeSsmProjectId?: string;
  onOpenSsmProject?: (id: string, step?: number) => void;
  onDeleteSsmProject?: (id: string) => void;
  onUploadSsmExcel?: (file: File) => void;
  onOpenReviewModal: (
    kind: 'single' | 'multiline' | 'service_ssm',
    projectId: string,
    tab: 'promote' | 'history'
  ) => void;
}

type SortField = 'tracking' | 'title' | 'leadTime' | 'taktTime' | 'pce' | 'demand';

interface UnifiedProductRow {
  kind: 'single' | 'multiline';
  id: string;
  trackingNumber: string;
  title: string;
  facility: string;
  scopeSummary: string;
  revisionNumber: number;
  historyCount: number;
  dailyDemand: number;
  taktTimeSec: number;
  leadTimeDays: number;
  futureLeadTimeDays: number | null;
  vaSec: number;
  pcePct: number;
  hasFuture: boolean;
  isActive: boolean;
  singleMap?: ValueStreamMap;
  singleFutureMap?: ValueStreamMap | null;
  multiNetwork?: MultiLineNetwork;
}

export const ArchiveLibrary: React.FC<ArchiveLibraryProps> = ({
  workspaceMode,
  maps,
  activeMapId,
  onSelectMap,
  onOpenWizardForMap,
  onOpenPresentationForMap,
  onCloneToFuture,
  onUploadFutureStateForProject,
  onDeleteMap,
  onNewMap,
  onExportExcel,
  onDownloadExcelTemplate,
  multiLineNetworks = [],
  activeProjectKind = 'single',
  activeMultiLineNetworkId = '',
  onSelectMultiLineDiagram,
  onOpenMultiLineDataInput,
  onCreateMultiLineFuture,
  onDeleteMultiLineNetwork,
  ssmProjects = [],
  activeSsmProjectId = '',
  onOpenSsmProject,
  onDeleteSsmProject,
  onUploadSsmExcel,
  onOpenReviewModal,
}) => {
  const isProductWorkspace = workspaceMode === 'product_vsm';

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [futureFilter, setFutureFilter] = useState<'all' | 'built' | 'pending'>('all');
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  // Modal state for strictly creating or uploading a Future State for a Single-Line Product VSM
  const [futureModalProject, setFutureModalProject] = useState<ValueStreamMap | null>(null);
  const [futureUploadError, setFutureUploadError] = useState<string | null>(null);
  const [isUploadingFuture, setIsUploadingFuture] = useState<boolean>(false);
  const [missingFutureNotice, setMissingFutureNotice] = useState<string | null>(null);

  // ============================================================================
  // UNIFIED PRODUCT VSM ROWS (Single-Line + Multi-Line merged into ONE view!)
  // ============================================================================
  const unifiedProductRows = useMemo<UnifiedProductRow[]>(() => {
    const currentSingleMaps = maps.filter((m) => m.stateType === 'current');

    const singleRows: UnifiedProductRow[] = currentSingleMaps.map((m) => {
      const futureMap = findStrictFutureForCurrent(m, maps);
      const metrics = calculateVsmMetrics(m);
      const futureMetrics = futureMap ? calculateVsmMetrics(futureMap) : null;
      const isActive =
        activeProjectKind === 'single' &&
        (m.id === activeMapId || (Boolean(futureMap) && futureMap?.id === activeMapId));

      return {
        kind: 'single',
        id: m.id,
        trackingNumber: m.trackingNumber || '---',
        title: m.title,
        facility: m.organization || 'Plant',
        scopeSummary: `Single-Line · ${m.processes.length} Stations · ${m.productFamily}`,
        revisionNumber: m.revisionNumber || 1,
        historyCount: m.reviewHistory?.length || 0,
        dailyDemand: m.demand.dailyDemandUnits,
        taktTimeSec: metrics.taktTimeSeconds,
        leadTimeDays: metrics.leadTimeDays,
        futureLeadTimeDays: futureMetrics ? futureMetrics.leadTimeDays : null,
        vaSec: metrics.totalProcessTimeSeconds,
        pcePct: metrics.flowEfficiencyPercent,
        hasFuture: Boolean(futureMap),
        isActive,
        singleMap: m,
        singleFutureMap: futureMap,
      };
    });

    const multiRows: UnifiedProductRow[] = multiLineNetworks.map((net) => {
      const evalRes = evaluateMultiLineNetwork(net);
      const futureEval = net.futureNetwork ? evaluateMultiLineNetwork(net.futureNetwork) : null;
      const isActive = activeProjectKind === 'multiline' && activeMultiLineNetworkId === net.id;

      return {
        kind: 'multiline',
        id: net.id,
        trackingNumber: net.trackingNumber || 'MLN',
        title: net.name,
        facility: net.facility || 'Plant Network',
        scopeSummary: `Multi-Line · ${net.lines.length} Lines · ${net.stationInputs.length} Stations`,
        revisionNumber: net.revisionNumber || 1,
        historyCount: net.reviewHistory?.length || 0,
        dailyDemand: Math.round(evalRes.summary.customerDailyDemand),
        taktTimeSec: Number(evalRes.summary.customerTaktSec.toFixed(1)),
        leadTimeDays: Number(evalRes.summary.combinedLeadTimeDays.toFixed(2)),
        futureLeadTimeDays: futureEval
          ? Number(futureEval.summary.combinedLeadTimeDays.toFixed(2))
          : null,
        vaSec: Math.round(evalRes.summary.combinedVaSec),
        pcePct: Number(evalRes.summary.valueAddedRatioPct.toFixed(2)),
        hasFuture: Boolean(net.futureNetwork),
        isActive,
        multiNetwork: net,
      };
    });

    return [...singleRows, ...multiRows];
  }, [maps, multiLineNetworks, activeMapId, activeProjectKind, activeMultiLineNetworkId]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const filteredProductRows = useMemo(() => {
    return unifiedProductRows
      .filter((row) => {
        if (futureFilter === 'built' && !row.hasFuture) return false;
        if (futureFilter === 'pending' && row.hasFuture) return false;
        const q = searchQuery.trim().toLowerCase();
        if (!q) return true;
        return (
          row.trackingNumber.toLowerCase().includes(q) ||
          row.title.toLowerCase().includes(q) ||
          row.facility.toLowerCase().includes(q) ||
          row.scopeSummary.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'tracking') cmp = a.trackingNumber.localeCompare(b.trackingNumber);
        else if (sortField === 'title') cmp = a.title.localeCompare(b.title);
        else if (sortField === 'demand') cmp = a.dailyDemand - b.dailyDemand;
        else if (sortField === 'taktTime') cmp = a.taktTimeSec - b.taktTimeSec;
        else if (sortField === 'leadTime') cmp = a.leadTimeDays - b.leadTimeDays;
        else if (sortField === 'pce') cmp = a.pcePct - b.pcePct;
        return sortAsc ? cmp : -cmp;
      });
  }, [unifiedProductRows, futureFilter, searchQuery, sortField, sortAsc]);

  const filteredSsmProjects = useMemo(() => {
    return ssmProjects.filter((p) => {
      if (futureFilter === 'built' && !p.futureState) return false;
      if (futureFilter === 'pending' && p.futureState) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        (p.trackingNumber || '').toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.organization.toLowerCase().includes(q) ||
        p.serviceFamily.toLowerCase().includes(q) ||
        p.currentState.profile.workUnitName.toLowerCase().includes(q)
      );
    });
  }, [ssmProjects, futureFilter, searchQuery]);

  const totalCount = isProductWorkspace ? unifiedProductRows.length : ssmProjects.length;
  const builtFutureCount = isProductWorkspace
    ? unifiedProductRows.filter((r) => r.hasFuture).length
    : ssmProjects.filter((p) => Boolean(p.futureState)).length;
  const pendingFutureCount = totalCount - builtFutureCount;
  const totalReviewCycles = isProductWorkspace
    ? unifiedProductRows.reduce((acc, r) => acc + r.historyCount, 0)
    : ssmProjects.reduce((acc, p) => acc + (p.reviewHistory?.length || 0), 0);

  const handleFutureExcelSelected = async (file: File) => {
    if (!futureModalProject) return;
    setFutureUploadError(null);
    setIsUploadingFuture(true);
    try {
      const result = await onUploadFutureStateForProject(futureModalProject, file);
      if (result.success) {
        setFutureModalProject(null);
        setFutureUploadError(null);
      } else {
        setFutureUploadError(
          result.error || 'Could not import Future State from the selected Excel file.'
        );
      }
    } finally {
      setIsUploadingFuture(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 overflow-auto p-6 space-y-4">
      {/* Top Executive Directory Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl px-5 py-4 shadow-xs shrink-0">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
              isProductWorkspace
                ? 'bg-blue-50 border-blue-200 text-blue-600'
                : 'bg-teal-50 border-teal-200 text-teal-700'
            }`}
          >
            {isProductWorkspace ? (
              <FolderArchive className="w-5 h-5" />
            ) : (
              <Workflow className="w-5 h-5" />
            )}
          </div>
          <div>
            <h1 className="text-base font-extrabold text-slate-900 tracking-tight">
              {isProductWorkspace
                ? 'Product VSM Register (Unified View)'
                : 'Service VSM Register'}
            </h1>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {totalCount} Active Projects · {builtFutureCount} Future Built · {totalReviewCycles}{' '}
              Review Cycles Archived
            </p>
          </div>
        </div>

        {/* Strictly Scoped Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          {isProductWorkspace ? (
            <>
              {onDownloadExcelTemplate && (
                <button
                  type="button"
                  onClick={onDownloadExcelTemplate}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>VSM Template (.xlsx)</span>
                </button>
              )}

              <button
                type="button"
                onClick={onExportExcel}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>Export .xlsx</span>
              </button>

              <button
                type="button"
                onClick={onNewMap}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>New Product VSM</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => downloadSsmExcelTemplate('sample')}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                <span>SSM Template (.xlsx)</span>
              </button>

              {onUploadSsmExcel && (
                <label className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-teal-700" />
                  <span>Upload Excel</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) {
                        onUploadSsmExcel(e.target.files[0]);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              )}

              <button
                type="button"
                onClick={onNewMap}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>New Service VSM</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Notice */}
      {missingFutureNotice && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-semibold">{missingFutureNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setMissingFutureNotice(null)}
            className="p-1 rounded hover:bg-amber-100 text-amber-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Future Stage Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-xs shrink-0">
        <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder={
              isProductWorkspace
                ? 'Search by Tracking #, project title, plant/facility, or line scope...'
                : 'Search by Tracking #, service title, department, or work unit...'
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full text-xs font-medium bg-transparent border-none focus:outline-none text-slate-900 placeholder:text-slate-400"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/70 text-xs">
          <button
            type="button"
            onClick={() => setFutureFilter('all')}
            className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
              futureFilter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All ({totalCount})
          </button>
          <button
            type="button"
            onClick={() => setFutureFilter('built')}
            className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
              futureFilter === 'built'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Future Built ({builtFutureCount})
          </button>
          <button
            type="button"
            onClick={() => setFutureFilter('pending')}
            className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
              futureFilter === 'pending'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Future Pending ({pendingFutureCount})
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* ONE UNIFIED PRODUCT VSM TABLE (Single-Line & Multi-Line Combined)    */}
      {/* ==================================================================== */}
      {isProductWorkspace && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden flex flex-col shrink-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-900 text-slate-200 text-[11px] font-bold uppercase tracking-wider border-b border-slate-800">
                  <th className="py-3 px-3 text-center w-24 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('tracking')}
                      className="inline-flex items-center gap-1 hover:text-blue-300 transition-colors uppercase"
                    >
                      <span>Tracking #</span>
                      <ArrowUpDown className="w-3 h-3 opacity-75" />
                    </button>
                  </th>
                  <th className="py-3 px-3 min-w-[230px]">
                    <button
                      type="button"
                      onClick={() => handleSort('title')}
                      className="inline-flex items-center gap-1 hover:text-blue-300 transition-colors uppercase"
                    >
                      <span>Value Stream &amp; Facility</span>
                      <ArrowUpDown className="w-3 h-3 opacity-75" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">Cycle &amp; Stage</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('demand')}
                      className="inline-flex items-center justify-end gap-1 hover:text-blue-300 transition-colors uppercase ml-auto"
                    >
                      <span>Demand &amp; Takt</span>
                      <ArrowUpDown className="w-3 h-3 opacity-75" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('leadTime')}
                      className="inline-flex items-center justify-end gap-1 hover:text-blue-300 transition-colors uppercase ml-auto"
                    >
                      <span>Lead Time</span>
                      <ArrowUpDown className="w-3 h-3 opacity-75" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('pce')}
                      className="inline-flex items-center justify-end gap-1 hover:text-blue-300 transition-colors uppercase ml-auto"
                    >
                      <span>VA / PCE %</span>
                      <ArrowUpDown className="w-3 h-3 opacity-75" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredProductRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-6 text-center text-slate-500">
                      <div className="max-w-md mx-auto space-y-3">
                        <p className="text-xs font-semibold text-slate-700">
                          {unifiedProductRows.length === 0
                            ? 'No Product Value Streams yet. Launch the Guided Tour to create a Single-Line or Multi-Line VSM.'
                            : 'No Product Value Streams match your current search or filter.'}
                        </p>
                        <button
                          type="button"
                          onClick={onNewMap}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Product VSM</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredProductRows.map((row) => {
                    const openCurrent = () => {
                      if (row.kind === 'single') onSelectMap(row.id);
                      else onSelectMultiLineDiagram?.(row.id, 'current');
                    };
                    const openFuture = () => {
                      if (row.kind === 'single' && row.singleFutureMap) {
                        onSelectMap(row.singleFutureMap.id);
                      } else if (row.kind === 'multiline' && row.hasFuture) {
                        onSelectMultiLineDiagram?.(row.id, 'future');
                      } else {
                        setMissingFutureNotice(
                          `Future state is not yet built for #${row.trackingNumber} (${row.title}). Click "Create Future" in Actions to build it.`
                        );
                      }
                    };

                    return (
                      <tr
                        key={`${row.kind}-${row.id}`}
                        onClick={openCurrent}
                        className={`transition-colors cursor-pointer group ${
                          row.isActive
                            ? 'bg-blue-50/70 hover:bg-blue-50'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        {/* Tracking # */}
                        <td className="py-3.5 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 text-white font-mono font-extrabold text-xs tracking-widest">
                            <Hash className="w-3 h-3 text-cyan-400" />
                            <span>{row.trackingNumber}</span>
                          </span>
                        </td>

                        {/* Title, Facility & Common Scope Line */}
                        <td className="py-3.5 px-3">
                          <div className="font-extrabold text-slate-900 group-hover:text-blue-600 transition-colors text-sm leading-snug flex items-center gap-1.5">
                            <span>{row.title}</span>
                            {row.isActive && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            <span className="font-semibold text-slate-700">{row.facility}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span>{row.scopeSummary}</span>
                          </div>
                        </td>

                        {/* Cycle / Revision + Current / Future */}
                        <td
                          className="py-3.5 px-3 text-center whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-col items-center gap-1.5">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={openCurrent}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold text-[11px]"
                              >
                                <LayoutGrid className="w-3 h-3" />
                                <span>Current</span>
                              </button>
                              {row.hasFuture ? (
                                <button
                                  type="button"
                                  onClick={openFuture}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px]"
                                >
                                  <GitBranch className="w-3 h-3" />
                                  <span>Future</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={openFuture}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:text-amber-700 hover:border-amber-300 font-semibold text-[11px]"
                                >
                                  <GitBranch className="w-3 h-3" />
                                  <span>Not Built</span>
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5">
                              <span>Rev {row.revisionNumber}</span>
                              {row.historyCount > 0 && (
                                <>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() => onOpenReviewModal(row.kind, row.id, 'history')}
                                    className="text-blue-700 hover:underline font-sans font-semibold inline-flex items-center gap-0.5"
                                  >
                                    <History className="w-3 h-3" />
                                    <span>{row.historyCount} Archived</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Demand & Takt */}
                        <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-bold text-slate-900">
                            {row.dailyDemand.toLocaleString()}/d
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {row.taktTimeSec}s Takt
                          </div>
                        </td>

                        {/* Lead Time */}
                        <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-extrabold text-slate-900 text-sm">
                            {row.leadTimeDays}d
                            {row.futureLeadTimeDays !== null && (
                              <span className="text-emerald-700 text-xs font-bold ml-1">
                                &rarr; {row.futureLeadTimeDays}d
                              </span>
                            )}
                          </div>
                        </td>

                        {/* VA / PCE % */}
                        <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-extrabold text-blue-700">{row.pcePct}% PCE</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">VA: {row.vaSec}s</div>
                        </td>

                        {/* Unified Row Actions */}
                        <td
                          className="py-3.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {/* Review / Promote Cycle Button */}
                            <button
                              type="button"
                              onClick={() =>
                                onOpenReviewModal(
                                  row.kind,
                                  row.id,
                                  row.hasFuture ? 'promote' : 'history'
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                row.hasFuture
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              }`}
                              title={
                                row.hasFuture
                                  ? 'Conduct Review: Archive Current & Promote Future to Current'
                                  : 'View Revision History & Review Cycles'
                              }
                            >
                              {row.hasFuture ? (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Review</span>
                                </>
                              ) : (
                                <>
                                  <History className="w-3.5 h-3.5" />
                                  <span>History</span>
                                </>
                              )}
                            </button>

                            {/* Create / Update Future State */}
                            {!row.hasFuture && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (row.kind === 'single' && row.singleMap) {
                                    setFutureUploadError(null);
                                    setFutureModalProject(row.singleMap);
                                  } else if (row.kind === 'multiline') {
                                    onCreateMultiLineFuture?.(row.id);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                              >
                                <GitBranch className="w-3.5 h-3.5" />
                                <span>Create Future</span>
                              </button>
                            )}

                            {/* Data Input */}
                            <button
                              type="button"
                              onClick={() => {
                                if (row.kind === 'single') onOpenWizardForMap?.(row.id);
                                else onOpenMultiLineDataInput?.(row.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                              title="Edit Data Input"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span>Data</span>
                            </button>

                            {/* Deck (Single) or .xlsx (Multi) */}
                            {row.kind === 'single' && onOpenPresentationForMap && (
                              <button
                                type="button"
                                onClick={() => onOpenPresentationForMap(row.id)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 font-semibold text-[#004677] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors"
                                title="Open Executive Presentation"
                              >
                                <Presentation className="w-3.5 h-3.5" />
                                <span>Deck</span>
                              </button>
                            )}

                            {row.kind === 'multiline' && row.multiNetwork && (
                              <button
                                type="button"
                                onClick={() => downloadMultiLineExcel(row.multiNetwork!)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                                title="Export Multi-Line VSM (.xlsx)"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>.xlsx</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                if (row.kind === 'single') onDeleteMap(row.id);
                                else onDeleteMultiLineNetwork?.(row.id);
                              }}
                              disabled={row.kind === 'multiline' && multiLineNetworks.length <= 1}
                              className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded-lg hover:bg-slate-100 transition-colors"
                              title={`Delete "${row.title}"`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SERVICE VSM REGISTER TABLE (Strictly Scoped to Service Workspace)    */}
      {/* ==================================================================== */}
      {!isProductWorkspace && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden shrink-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-teal-950 text-teal-50 text-[11px] font-bold uppercase tracking-wider border-b border-teal-900">
                  <th className="py-3 px-3 text-center w-24 whitespace-nowrap">Tracking #</th>
                  <th className="py-3 px-4 min-w-[230px]">Service Stream &amp; Department</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">Cycle &amp; Stage</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Demand &amp; Takt</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Lead Time &amp; SLA</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">PCE % / %C&amp;A</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSsmProjects.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-6 text-center text-slate-500">
                      <div className="max-w-md mx-auto space-y-3">
                        <p className="text-xs font-semibold text-slate-700">
                          {ssmProjects.length === 0
                            ? 'No Service VSM projects yet. Start the Guided Tour to pick a blueprint or upload an Excel template.'
                            : 'No Service VSM projects match your current filter.'}
                        </p>
                        <button
                          type="button"
                          onClick={onNewMap}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Service VSM</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredSsmProjects.map((proj) => {
                    const metrics = calculateSsmMetrics(proj.currentState);
                    const futureMetrics = proj.futureState
                      ? calculateSsmMetrics(proj.futureState)
                      : null;
                    const isSelected =
                      activeProjectKind === 'service_ssm' && activeSsmProjectId === proj.id;
                    const historyCount = proj.reviewHistory?.length || 0;
                    const revNum = proj.revisionNumber || 1;

                    return (
                      <tr
                        key={proj.id}
                        onClick={() => onOpenSsmProject?.(proj.id, 6)}
                        className={`cursor-pointer transition-colors group ${
                          isSelected ? 'bg-teal-50/70' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3.5 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-teal-900 text-white font-mono font-extrabold text-xs tracking-widest">
                            <Hash className="w-3 h-3 text-teal-300" />
                            <span>{proj.trackingNumber || 'SSM'}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-extrabold text-slate-900 group-hover:text-teal-700 text-sm leading-snug flex items-center gap-1.5">
                            <span>{proj.title}</span>
                            {isSelected && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            <span className="font-semibold text-slate-700">{proj.organization}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span>{proj.serviceFamily}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span>
                              {proj.currentState.roles.length} Swimlanes ·{' '}
                              {proj.currentState.steps.length} Steps
                            </span>
                          </div>
                        </td>
                        <td
                          className="py-3.5 px-3 text-center whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-col items-center gap-1.5">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onOpenSsmProject?.(proj.id, 6)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 font-bold text-[11px]"
                              >
                                <LayoutGrid className="w-3 h-3" />
                                <span>Current</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenSsmProject?.(proj.id, 7)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-bold text-[11px] ${
                                  proj.futureState
                                    ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                                    : 'border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:text-teal-800 hover:border-teal-300'
                                }`}
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>{proj.futureState ? 'Future' : 'Build Future'}</span>
                              </button>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5">
                              <span>Rev {revNum}</span>
                              {historyCount > 0 && (
                                <>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenReviewModal('service_ssm', proj.id, 'history')
                                    }
                                    className="text-teal-700 hover:underline font-sans font-semibold inline-flex items-center gap-0.5"
                                  >
                                    <History className="w-3 h-3" />
                                    <span>{historyCount} Archived</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-bold text-slate-900">
                            {proj.currentState.profile.demandVolume}/
                            {proj.currentState.profile.demandPeriod}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Takt: {formatMinutesSmart(metrics.taktTimeMin)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-extrabold text-slate-900 text-sm">
                            {metrics.totalLeadTimeHrs}h
                            {futureMetrics && (
                              <span className="text-emerald-700 text-xs font-bold ml-1">
                                &rarr; {futureMetrics.totalLeadTimeHrs}h
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[11px] font-sans font-semibold mt-0.5 ${
                              metrics.slaStatus === 'On Track'
                                ? 'text-emerald-700'
                                : metrics.slaStatus === 'At Risk'
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            SLA: {metrics.slaStatus}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-extrabold text-teal-700">{metrics.pcePct}% PCE</div>
                          <div className="text-[11px] text-slate-500">
                            %C&amp;A: {metrics.rolledCaPct}%
                          </div>
                        </td>
                        <td
                          className="py-3.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenReviewModal(
                                  'service_ssm',
                                  proj.id,
                                  proj.futureState ? 'promote' : 'history'
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                proj.futureState
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                              }`}
                            >
                              {proj.futureState ? (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Review</span>
                                </>
                              ) : (
                                <>
                                  <History className="w-3.5 h-3.5" />
                                  <span>History</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenSsmProject?.(proj.id, 1)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span>Wizard</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => downloadSsmProjectExcel(proj, 'current')}
                              className="inline-flex items-center gap-1 px-2 py-1.5 font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors"
                              title="Export 8-Sheet Service VSM (.xlsx)"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>.xlsx</span>
                            </button>

                            {onDeleteSsmProject && (
                              <button
                                type="button"
                                onClick={() => onDeleteSsmProject(proj.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-slate-100 transition-colors"
                                title={`Delete Service VSM "${proj.title}"`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Strictly Linked Create / Upload Future State Modal (Single-Line Product VSM) */}
      {futureModalProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-mono font-extrabold text-[11px] tracking-widest">
                    #{futureModalProject.trackingNumber || '---'}
                  </span>
                  <h3 className="text-sm font-extrabold truncate">Create Future State VSM</h3>
                </div>
                <p className="text-[11px] text-slate-300 mt-1 truncate">
                  Strictly linked to Current State: <strong>{futureModalProject.title}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFutureModalProject(null);
                  setFutureUploadError(null);
                }}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <CopyPlus className="w-4 h-4 text-emerald-600" />
                  <span>Option 1: Clone from Current State &amp; Optimize</span>
                </div>
                <p className="text-slate-600">
                  Copies all processes, demand, and vendors from{' '}
                  <strong>{futureModalProject.title}</strong> and applies lean pull/WIP targets as a
                  starting Future State.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const target = futureModalProject;
                    setFutureModalProject(null);
                    setFutureUploadError(null);
                    onCloneToFuture(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs transition-colors"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Clone &amp; Open Future State</span>
                </button>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                    <span>Option 2: Upload Future State Excel (.xlsx)</span>
                  </div>
                  {onDownloadExcelTemplate && (
                    <button
                      type="button"
                      onClick={onDownloadExcelTemplate}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:underline"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download Template</span>
                    </button>
                  )}
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer transition-colors shadow-xs">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {isUploadingFuture
                      ? 'Uploading & Linking...'
                      : 'Select Future State Excel (.xlsx)'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    disabled={isUploadingFuture}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) {
                        handleFutureExcelSelected(e.target.files[0]);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>

                {futureUploadError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 font-semibold flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{futureUploadError}</span>
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFutureModalProject(null);
                    setFutureUploadError(null);
                  }}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
