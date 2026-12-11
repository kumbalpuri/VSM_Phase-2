import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Layers,
  CheckCircle2,
  AlertTriangle,
  GitBranch,
  Columns2,
  Rows2,
  RefreshCw,
  History,
  Sparkles,
} from 'lucide-react';
import {
  compareVsmStates,
  ensureProjectTrackingNumbers,
  findStrictFutureForCurrent,
  getReviewReminderProjects,
  getStrictProjectPair,
} from './utils/vsmMath';
import { ValueStreamMap } from './types/vsm';
import {
  getStoredMaps,
  saveStoredMaps,
  getActiveMapId,
  setActiveMapId as setStoredActiveId,
  saveSingleMap,
  createNewMap,
  cloneToFutureState,
  attachUploadedFutureState,
  deleteMap,
  exportMapsToJson,
  importMapsFromJson,
} from './services/storage';
import { Navbar, ActiveTab } from './components/Navbar';
import { VSMCanvas } from './components/VSMCanvas';
import { VSMWizard } from './components/VSMWizard';
import { ComparisonView } from './components/ComparisonView';
import { KaizenTracker } from './components/KaizenTracker';
import { ArchiveLibrary } from './components/ArchiveLibrary';
import { SymbolLegendModal } from './components/SymbolLegendModal';
import { VSMPresentationView } from './components/VSMPresentationView';
import { VSMTrackerMatrix } from './components/VSMTrackerMatrix';
import { ReviewReminderModal } from './components/ReviewReminderModal';
import {
  ExcelDatabaseModal,
  ServerExcelDbInfo,
} from './components/ExcelDatabaseModal';
import {
  FileSystemFileHandleLike,
  createLocalExcelHandle,
  openLocalExcelHandle,
  writeMapsToExcelHandle,
  readMapsFromExcelFile,
  downloadExcelWorkbook,
  downloadExcelTemplate,
  saveStoredExcelHandle,
  loadStoredExcelHandle,
  verifyHandlePermission,
} from './services/excelDatabase';
import { MultiLineNetwork } from './types/multiLine';
import { evaluateMultiLineNetwork } from './utils/multiLineMath';
import {
  fetchMultiLineNetworksFromServer,
  loadMultiLineNetworksLocal,
  persistMultiLineNetworksToServer,
  saveMultiLineNetworksLocal,
} from './services/multiLineStorage';
import {
  downloadMultiLineExcel,
  readMultiLineExcelFile,
} from './services/multiLineExcel';
import {
  downloadMultiLineTemplateFile,
  downloadSingleLineMixedTemplate,
  enrichSingleLineMapFromMixedExcel,
} from './services/singleLineMixedExcel';
import { MultiLineDiagramCanvas } from './components/multiline/MultiLineDiagramCanvas';
import { MultiLineDataInputView } from './components/multiline/MultiLineDataInputView';
import { ProjectType, SsmProject } from './types/ssm';
import {
  getStoredSsmProjects,
  fetchSsmProjectsFromServer,
  saveStoredSsmProjects,
  upsertSsmProject,
  deleteSsmProject,
} from './modules/ssm/storage';
import { createSsmProjectFromPreset } from './modules/ssm/presets';
import {
  detectWorkbookTypeFromFile,
  downloadSsmExcelTemplate,
  parseSsmExcelFile,
} from './modules/ssm/excelService';
import { SsmWizard } from './modules/ssm/components/SsmWizard';
import {
  WorkbookMismatchModal,
  WorkbookMismatchState,
} from './components/NewProjectModal';
import {
  WorkspaceMode,
  WorkspaceSelectorScreen,
} from './components/WorkspaceSelectorScreen';
import {
  GuidedVsmTourModal,
  SingleLineManualTourParams,
  MultiLineManualTourParams,
  ServiceManualTourParams,
} from './components/GuidedVsmTourModal';
import {
  VsmReviewCycleModal,
  ReviewTarget,
} from './components/VsmReviewCycleModal';
import { KpiEvolutionDashboard } from './components/KpiEvolutionDashboard';
import {
  createMultiLineFutureClone,
  ensureMultiLineTrackingNumbers,
  promoteMultiLineFutureToCurrent,
  promoteSingleLineFutureToCurrent,
  promoteSsmFutureToCurrent,
  ReviewPromotionParams,
} from './utils/vsmEvolution';

export default function App() {
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode | null>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('workspace');
      if (p === 'product') return 'product_vsm';
      if (p === 'service') return 'service_ssm';
    } catch {
      // ignore
    }
    return null;
  });
  const [maps, setMaps] = useState<ValueStreamMap[]>([]);
  const [activeMapId, setActiveMapId] = useState<string>('');
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('archive');
  const [diagramStateView, setDiagramStateView] = useState<'current' | 'future' | 'both'>('current');
  const [multiLineStateView, setMultiLineStateView] = useState<'current' | 'future'>('current');
  const [dualDiagramLayout, setDualDiagramLayout] = useState<'stacked' | 'side-by-side'>('stacked');
  const [canvasState, setCanvasState] = useState<{
    mode: 'edit' | 'simulate' | 'view';
    showGrid: boolean;
    highlightBottlenecks: boolean;
    activeInspector: string | null;
  }>({
    mode: 'edit',
    showGrid: true,
    highlightBottlenecks: true,
    activeInspector: null,
  });
  const [isLegendOpen, setIsLegendOpen] = useState<boolean>(false);
  const [isExcelDbModalOpen, setIsExcelDbModalOpen] = useState<boolean>(false);
  const [isNewModalOpen, setIsNewModalOpen] = useState<boolean>(false);
  const [isReviewReminderOpen, setIsReviewReminderOpen] = useState<boolean>(false);
  const [dismissedReminderKeys, setDismissedReminderKeys] = useState<Record<string, boolean>>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [whatIfBaselines, setWhatIfBaselines] = useState<Record<string, ValueStreamMap>>({});
  const [reviewModalState, setReviewModalState] = useState<{
    target: ReviewTarget;
    initialTab: 'promote' | 'history';
    initialSnapshotId?: string | null;
  } | null>(null);

  // Constant Local Excel Folder Database (Excel/VSM_Database.xlsx via local server)
  const [serverExcelDb, setServerExcelDb] = useState<ServerExcelDbInfo>({
    available: false,
    relativePath: 'Excel/VSM_Database.xlsx',
    filePath: '',
    lastModified: null,
    fileSizeBytes: 0,
  });
  const serverExcelDbRef = useRef<ServerExcelDbInfo>(serverExcelDb);
  const isInitialLoadCompleteRef = useRef<boolean>(false);

  // Fallback Browser File System Access API State (for standalone single-file HTML mode)
  const [excelHandle, setExcelHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [rememberedHandle, setRememberedHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [autoSyncExcel, setAutoSyncExcel] = useState<boolean>(true);
  const [lastExcelSyncedAt, setLastExcelSyncedAt] = useState<string | null>(null);
  const [excelSyncError, setExcelSyncError] = useState<string | null>(null);
  const [isExcelSyncing, setIsExcelSyncing] = useState<boolean>(false);
  const skipNextExcelAutoSyncRef = useRef<boolean>(false);

  // Multi-Line & Mixed-Model VSM + Service SSM State + Unified Active Project Mode
  const [activeProjectKind, setActiveProjectKind] = useState<'single' | 'multiline' | 'service_ssm'>('single');
  const [multiLineNetworks, setMultiLineNetworks] = useState<MultiLineNetwork[]>(() =>
    ensureMultiLineTrackingNumbers(loadMultiLineNetworksLocal())
  );
  const [activeMultiLineNetworkId, setActiveMultiLineNetworkId] = useState<string>(
    () => loadMultiLineNetworksLocal()[0]?.id || ''
  );

  // Universal Service Stream Mapping (Service SSM) State
  const [ssmProjects, setSsmProjects] = useState<SsmProject[]>(() => getStoredSsmProjects());
  const [activeSsmProjectId, setActiveSsmProjectId] = useState<string>(
    () => getStoredSsmProjects()[0]?.id || ''
  );
  const [ssmWizardStep, setSsmWizardStep] = useState<number>(1);
  const [workbookMismatch, setWorkbookMismatch] = useState<WorkbookMismatchState | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMultiLineNetworksFromServer().then((serverNets) => {
      if (cancelled || !serverNets || serverNets.length === 0) return;
      const normalized = ensureMultiLineTrackingNumbers(serverNets);
      setMultiLineNetworks(normalized);
      saveMultiLineNetworksLocal(normalized);
      setActiveMultiLineNetworkId((prev) =>
        normalized.some((n) => n.id === prev) ? prev : normalized[0].id
      );
    });
    fetchSsmProjectsFromServer().then((serverSsm) => {
      if (cancelled || !serverSsm || serverSsm.length === 0) return;
      setSsmProjects(serverSsm);
      saveStoredSsmProjects(serverSsm, false);
      setActiveSsmProjectId((prev) =>
        serverSsm.some((p) => p.id === prev) ? prev : serverSsm[0].id
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeMultiLineNetwork = useMemo(
    () =>
      multiLineNetworks.find((n) => n.id === activeMultiLineNetworkId) ||
      multiLineNetworks[0] ||
      null,
    [multiLineNetworks, activeMultiLineNetworkId]
  );

  const displayedMultiLineNetwork = useMemo(() => {
    if (!activeMultiLineNetwork) return null;
    if (multiLineStateView === 'future' && activeMultiLineNetwork.futureNetwork) {
      return activeMultiLineNetwork.futureNetwork;
    }
    return activeMultiLineNetwork;
  }, [activeMultiLineNetwork, multiLineStateView]);

  const activeMultiLineEval = useMemo(
    () => (displayedMultiLineNetwork ? evaluateMultiLineNetwork(displayedMultiLineNetwork) : null),
    [displayedMultiLineNetwork]
  );

  const handleUpdateMultiLineNetwork = (updated: MultiLineNetwork) => {
    setMultiLineNetworks((prev) => {
      const next = prev.map((n) => {
        if (n.id === updated.id) return updated;
        if (n.futureNetwork && n.futureNetwork.id === updated.id) {
          return {
            ...n,
            updatedAt: new Date().toISOString(),
            futureNetwork: updated,
          };
        }
        return n;
      });
      saveMultiLineNetworksLocal(next);
      persistMultiLineNetworksToServer(next);
      return next;
    });
  };

  const handleCreateMultiLineFuture = (networkId: string) => {
    const target = multiLineNetworks.find((n) => n.id === networkId);
    if (!target) return;
    const futureClone = createMultiLineFutureClone(target);
    const updated: MultiLineNetwork = {
      ...target,
      updatedAt: new Date().toISOString(),
      futureNetwork: futureClone,
    };
    handleUpdateMultiLineNetwork(updated);
    setActiveMultiLineNetworkId(target.id);
    setActiveProjectKind('multiline');
    setMultiLineStateView('future');
    setActiveTab('canvas');
    showToast(`Created Future State for Multi-Line VSM "${target.name}"`);
  };

  const handleDeleteMultiLineNetwork = (id: string) => {
    setMultiLineNetworks((prev) => {
      const next = prev.filter((n) => n.id !== id);
      saveMultiLineNetworksLocal(next);
      persistMultiLineNetworksToServer(next);
      if (activeMultiLineNetworkId === id) {
        setActiveMultiLineNetworkId(next[0]?.id || '');
        if (next.length === 0 && mapsRef.current.length > 0) {
          setActiveProjectKind('single');
        }
      }
      return next;
    });
    showToast('Removed multi-line VSM project');
  };

  const handleSelectMultiLineNetwork = (
    id: string,
    targetTab?: ActiveTab,
    stateView: 'current' | 'future' = 'current'
  ) => {
    setWorkspaceMode('product_vsm');
    setActiveMultiLineNetworkId(id);
    setActiveProjectKind('multiline');
    setMultiLineStateView(stateView);
    if (targetTab) {
      setActiveTab(targetTab);
    } else if (activeTab !== 'wizard') {
      setActiveTab('canvas');
    }
  };

  // Service SSM Handlers
  const activeSsmProject = useMemo(
    () => ssmProjects.find((p) => p.id === activeSsmProjectId) || ssmProjects[0] || null,
    [ssmProjects, activeSsmProjectId]
  );

  const handleSelectSsmProject = (id: string, step?: number) => {
    setWorkspaceMode('service_ssm');
    setActiveSsmProjectId(id);
    setActiveProjectKind('service_ssm');
    const targetStep = step ?? 6;
    setSsmWizardStep(targetStep);
    if (targetStep === 6) {
      setActiveTab('canvas');
    } else if (targetStep === 7) {
      setActiveTab('presentation');
    } else {
      setActiveTab('wizard');
    }
  };

  const handleUpdateSsmProject = (updated: SsmProject) => {
    const nextList = upsertSsmProject(updated);
    setSsmProjects(nextList);
  };

  const handleDeleteSsmProject = (id: string) => {
    const nextList = deleteSsmProject(id);
    setSsmProjects(nextList);
    setActiveSsmProjectId(nextList[0]?.id || '');
    if (activeProjectKind === 'service_ssm' && nextList.length === 0) {
      setActiveTab('archive');
    }
    showToast('Service VSM project removed from archive');
  };

  const handleCreateServiceManualTour = (params: ServiceManualTourParams) => {
    const existingTracking = ssmProjects.map((p) => p.trackingNumber);
    const created = createSsmProjectFromPreset(
      params.presetId,
      existingTracking,
      params.title.trim() || undefined,
      params.organization.trim() || undefined
    );
    if (params.title.trim()) {
      created.title = params.title.trim();
    }
    if (params.organization.trim()) {
      created.organization = params.organization.trim();
    }
    if (params.serviceFamily.trim()) {
      created.serviceFamily = params.serviceFamily.trim();
      created.currentState.profile.serviceFamily = params.serviceFamily.trim();
      created.tracking.department = params.serviceFamily.trim();
    }
    if (params.presetId === 'blank') {
      if (params.workUnitName.trim()) {
        created.currentState.profile.workUnitName = params.workUnitName.trim();
      }
      if (params.demandVolume > 0) {
        created.currentState.profile.demandVolume = params.demandVolume;
      }
      created.currentState.profile.demandPeriod = params.demandPeriod;
      if (params.targetSlaHrs > 0) {
        created.currentState.profile.targetSlaHrs = params.targetSlaHrs;
      }
    }
    const nextList = upsertSsmProject(created);
    setSsmProjects(nextList);
    setWorkspaceMode('service_ssm');
    setActiveSsmProjectId(created.id);
    setActiveProjectKind('service_ssm');
    setSsmWizardStep(1);
    setIsNewModalOpen(false);
    setNewModalExcelError(null);
    setActiveTab('wizard');
    showToast(`Created Service VSM #${created.trackingNumber || 'SSM'} "${created.title}"`);
  };

  const importSsmExcelDirect = async (file: File, replaceActive: boolean = false) => {
    setNewModalExcelError(null);
    const parsed = await parseSsmExcelFile(file);
    if (!parsed.success || !parsed.project) {
      const errMsg = parsed.error || 'Could not parse Service VSM Excel file.';
      setNewModalExcelError(errMsg);
      showToast(`Service VSM Excel error: ${errMsg}`);
      return;
    }

    let finalProject = parsed.project;
    if (replaceActive && activeSsmProject) {
      finalProject = {
        ...parsed.project,
        id: activeSsmProject.id,
        trackingNumber: activeSsmProject.trackingNumber || parsed.project.trackingNumber,
        revisionNumber: activeSsmProject.revisionNumber || 1,
        reviewHistory: activeSsmProject.reviewHistory || [],
      };
    }

    const nextList = upsertSsmProject(finalProject);
    setSsmProjects(nextList);
    setWorkspaceMode('service_ssm');
    setActiveSsmProjectId(finalProject.id);
    setActiveProjectKind('service_ssm');
    setSsmWizardStep(6);
    setIsNewModalOpen(false);
    setNewModalExcelError(null);
    setActiveTab('canvas');
    showToast(
      `Imported Service VSM "${finalProject.title}" (${finalProject.currentState.steps.length} steps, ${finalProject.currentState.roles.length} swimlanes)`
    );
  };

  const handleUploadSsmExcelGuarded = async (file: File, replaceActive: boolean = false) => {
    setNewModalExcelError(null);
    const detection = await detectWorkbookTypeFromFile(file);
    if (detection.detectedType === 'product_vsm' || detection.detectedType === 'multiline_vsm') {
      setWorkbookMismatch({
        file,
        expectedType: 'service_ssm',
        detectedType: detection.detectedType,
        sheetNames: detection.sheetNames,
      });
      return;
    }
    await importSsmExcelDirect(file, replaceActive);
  };

  // Excel Error state for Guided Tour Modal
  const [newModalExcelError, setNewModalExcelError] = useState<string | null>(null);

  const mapsRef = useRef<ValueStreamMap[]>(maps);
  const activeMapIdRef = useRef<string>(activeMapId);

  useEffect(() => {
    mapsRef.current = maps;
  }, [maps]);

  useEffect(() => {
    activeMapIdRef.current = activeMapId;
  }, [activeMapId]);

  useEffect(() => {
    serverExcelDbRef.current = serverExcelDb;
  }, [serverExcelDb]);

  // Initial load: automatically read from constant Excel/VSM_Database.xlsx via local server
  useEffect(() => {
    let cancelled = false;

    const initializeFromConstantExcel = async () => {
      try {
        const res = await fetch('/api/excel-db', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data.success && Array.isArray(data.maps)) {
            const normalizedMaps = ensureProjectTrackingNumbers(data.maps);
            const trackingChanged = normalizedMaps.some(
              (m, idx) => m.trackingNumber !== data.maps[idx]?.trackingNumber
            );
            skipNextExcelAutoSyncRef.current = !trackingChanged;
            saveStoredMaps(normalizedMaps);
            setMaps(normalizedMaps);
            const active = getActiveMapId();
            if (normalizedMaps.some((m: ValueStreamMap) => m.id === active)) {
              setActiveMapId(active);
            } else if (normalizedMaps.length > 0) {
              setActiveMapId(normalizedMaps[0].id);
              setStoredActiveId(normalizedMaps[0].id);
            } else {
              setActiveMapId('');
              setStoredActiveId('');
              setActiveProjectKind('multiline');
            }
            const dbInfo: ServerExcelDbInfo = {
              available: true,
              relativePath: data.relativePath || 'Excel/VSM_Database.xlsx',
              filePath: data.filePath || '',
              lastModified: data.lastModified || null,
              fileSizeBytes: data.fileSizeBytes || 0,
            };
            setServerExcelDb(dbInfo);
            serverExcelDbRef.current = dbInfo;
            setLastExcelSyncedAt(data.lastModified || new Date().toISOString());
            setExcelSyncError(null);
            isInitialLoadCompleteRef.current = true;
            setIsBootstrapping(false);
            return;
          }
        }
      } catch {
        // Running as static standalone HTML without local Node server — fall back seamlessly
      }

      if (cancelled) return;
      const stored = getStoredMaps();
      setMaps(stored);
      const active = getActiveMapId();
      if (stored.some((m) => m.id === active)) {
        setActiveMapId(active);
      } else if (stored.length > 0) {
        setActiveMapId(stored[0].id);
      } else {
        setActiveMapId('');
      }
      isInitialLoadCompleteRef.current = true;
      setIsBootstrapping(false);

      // Check IndexedDB for a previously linked local .xlsx workbook handle (static HTML fallback)
      loadStoredExcelHandle().then((handle) => {
        if (!cancelled && handle) {
          setRememberedHandle(handle);
        }
      });
    };

    initializeFromConstantExcel();

    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically save every change directly into constant Excel/VSM_Database.xlsx (zero user setup)
  useEffect(() => {
    if (!isInitialLoadCompleteRef.current) return;

    if (skipNextExcelAutoSyncRef.current) {
      skipNextExcelAutoSyncRef.current = false;
      return;
    }

    // Mode 1: Constant Excel/VSM_Database.xlsx on disk via local server
    if (serverExcelDb.available) {
      const timer = window.setTimeout(async () => {
        try {
          setIsExcelSyncing(true);
          const res = await fetch('/api/excel-db', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ maps }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            setExcelSyncError(
              data.error ||
                'Could not save to Excel/VSM_Database.xlsx. Close it in Microsoft Excel if open.'
            );
            return;
          }
          setLastExcelSyncedAt(data.lastModified || new Date().toISOString());
          setServerExcelDb((prev) => ({
            ...prev,
            lastModified: data.lastModified || prev.lastModified,
            fileSizeBytes: data.fileSizeBytes ?? prev.fileSizeBytes,
          }));
          setExcelSyncError(null);
        } catch (err: unknown) {
          setExcelSyncError(
            `Auto-save to Excel/VSM_Database.xlsx failed: ${(err as Error)?.message || 'Network error'}`
          );
        } finally {
          setIsExcelSyncing(false);
        }
      }, 250);

      return () => window.clearTimeout(timer);
    }

    // Mode 2: Standalone static HTML fallback with File System Access handle
    if (!excelHandle || !autoSyncExcel) return;

    const timer = window.setTimeout(async () => {
      try {
        setIsExcelSyncing(true);
        await writeMapsToExcelHandle(excelHandle, maps);
        setLastExcelSyncedAt(new Date().toISOString());
        setExcelSyncError(null);
      } catch (err: unknown) {
        const msg = (err as Error)?.message || 'Unable to write to Excel file.';
        setExcelSyncError(
          `Could not auto-save to "${excelHandle.name}". Make sure the file is not currently open/locked in Microsoft Excel. (${msg})`
        );
      } finally {
        setIsExcelSyncing(false);
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [maps, serverExcelDb.available, excelHandle, autoSyncExcel]);

  // Auto-Save Interval + Tab Hide / Unload Flush to LocalStorage & Constant Excel/VSM_Database.xlsx
  useEffect(() => {
    const persistCurrentVsmState = () => {
      if (!isInitialLoadCompleteRef.current) return;
      saveStoredMaps(mapsRef.current);
      if (serverExcelDbRef.current.available) {
        fetch('/api/excel-db', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ maps: mapsRef.current }),
          keepalive: true,
        }).catch(() => {});
      }
      if (activeMapIdRef.current) {
        setStoredActiveId(activeMapIdRef.current);
      }
    };

    const autoSaveInterval = window.setInterval(() => {
      if (mapsRef.current && mapsRef.current.length > 0) {
        saveStoredMaps(mapsRef.current);
      }
      if (activeMapIdRef.current) {
        setStoredActiveId(activeMapIdRef.current);
      }
    }, 30000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentVsmState();
      }
    };

    window.addEventListener('beforeunload', persistCurrentVsmState);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(autoSaveInterval);
      window.removeEventListener('beforeunload', persistCurrentVsmState);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  // Detect Value Streams within 10 days of their scheduled Next Review Date (or overdue)
  const reviewReminders = useMemo(() => getReviewReminderProjects(maps, 10), [maps]);

  useEffect(() => {
    if (reviewReminders.length === 0) {
      setIsReviewReminderOpen(false);
      return;
    }
    const hasUnseenReminder = reviewReminders.some(
      (r) => !dismissedReminderKeys[`${r.map.id}::${r.nextReviewDate}`]
    );
    if (hasUnseenReminder) {
      setIsReviewReminderOpen(true);
    }
  }, [reviewReminders, dismissedReminderKeys]);

  const handleCloseReviewReminders = () => {
    setIsReviewReminderOpen(false);
    setDismissedReminderKeys((prev) => {
      const next = { ...prev };
      reviewReminders.forEach((r) => {
        next[`${r.map.id}::${r.nextReviewDate}`] = true;
      });
      return next;
    });
  };

  const activeMap = maps.find((m) => m.id === activeMapId) || maps[0];

  // Snapshot baseline for active map when entering What-If Simulation mode (or initialize on first load)
  useEffect(() => {
    if (!activeMap) return;
    setWhatIfBaselines((prev) => {
      if (prev[activeMap.id]) return prev;
      return {
        ...prev,
        [activeMap.id]: JSON.parse(JSON.stringify(activeMap)),
      };
    });
  }, [activeMap, canvasState.mode]);

  const activeBaselineMap = activeMap ? whatIfBaselines[activeMap.id] || null : null;

  const handleResetWhatIfBaseline = () => {
    if (!activeMap || !activeBaselineMap) return;
    const restored: ValueStreamMap = JSON.parse(JSON.stringify(activeBaselineMap));
    handleUpdateMap(restored);
    showToast('Reset What-If Simulation to baseline');
  };

  const handleCommitWhatIfBaseline = () => {
    if (!activeMap) return;
    setWhatIfBaselines((prev) => ({
      ...prev,
      [activeMap.id]: JSON.parse(JSON.stringify(activeMap)),
    }));
    showToast('Updated What-If baseline to current values');
  };

  const handleSelectMap = (id: string) => {
    setActiveProjectKind('single');
    setActiveMapId(id);
    setStoredActiveId(id);
    const chosen = mapsRef.current.find((m) => m.id === id);
    if (chosen) {
      setDiagramStateView(chosen.stateType === 'future' ? 'future' : 'current');
    }
    if (activeTab !== 'wizard') {
      setActiveTab('canvas');
    }
  };

  const handleOpenWizardForMap = (id: string) => {
    setActiveProjectKind('single');
    setActiveMapId(id);
    setStoredActiveId(id);
    setActiveTab('wizard');
  };

  const handleCompareMap = (id: string) => {
    setActiveProjectKind('single');
    setActiveMapId(id);
    setStoredActiveId(id);
    setActiveTab('compare');
  };

  const handleOpenPresentationForMap = (id: string) => {
    setActiveProjectKind('single');
    setActiveMapId(id);
    setStoredActiveId(id);
    setActiveTab('presentation');
  };

  const handleUpdateMap = (updated: ValueStreamMap) => {
    const updatedMaps = saveSingleMap(updated);
    setMaps(updatedMaps);
  };

  const handleCloneToFuture = (source: ValueStreamMap) => {
    if (source.stateType !== 'current') return;
    const cloned = cloneToFutureState(source);
    setMaps(getStoredMaps());
    setActiveMapId(cloned.id);
    setDiagramStateView('future');
    setActiveTab('canvas');
    showToast(
      `Created Future State for #${source.trackingNumber || '---'} "${source.title}"`
    );
  };

  const handleUploadFutureStateForProject = async (
    sourceMap: ValueStreamMap,
    file: File
  ): Promise<{ success: boolean; error?: string }> => {
    if (sourceMap.stateType !== 'current') {
      return {
        success: false,
        error: 'Future State can only be attached to a Current State VSM project.',
      };
    }

    const parsed = await readMapsFromExcelFile(file, { generateFreshIds: true });
    if (!parsed.success || parsed.maps.length === 0) {
      const errMsg =
        parsed.error ||
        'Could not parse the uploaded Future State Excel file. Please use the VSM Project Input Template.';
      showToast(`Future State upload error: ${errMsg}`);
      return { success: false, error: errMsg };
    }

    const uploadedFuture = attachUploadedFutureState(sourceMap, parsed.maps[0]);
    const refreshed = getStoredMaps();
    setMaps(refreshed);
    setActiveMapId(uploadedFuture.id);
    setStoredActiveId(uploadedFuture.id);
    if (serverExcelDb.available) {
      skipNextExcelAutoSyncRef.current = false;
    }
    setDiagramStateView('future');
    setActiveTab('canvas');
    showToast(
      `Uploaded Future State for #${sourceMap.trackingNumber || '---'} "${sourceMap.title}"`
    );
    return { success: true };
  };

  const handleDeleteMap = (id: string) => {
    const updated = deleteMap(id);
    setMaps(updated);
    const newActive = getActiveMapId();
    setActiveMapId(newActive);
    showToast('Value stream map removed from archive');
  };

  // ============================================================================
  // Workspace Entry & Continuous VSM Review Cycle Handlers
  // ============================================================================

  const handleEnterWorkspace = (
    mode: WorkspaceMode,
    initialAction: 'projects' | 'new' | 'dashboard' = 'projects'
  ) => {
    setWorkspaceMode(mode);
    if (mode === 'service_ssm') {
      setActiveProjectKind('service_ssm');
      if (!activeSsmProjectId && ssmProjects[0]) {
        setActiveSsmProjectId(ssmProjects[0].id);
      }
    } else {
      if (activeProjectKind === 'service_ssm') {
        if (maps.length > 0) setActiveProjectKind('single');
        else if (multiLineNetworks.length > 0) setActiveProjectKind('multiline');
        else setActiveProjectKind('single');
      }
    }
    if (initialAction === 'dashboard') {
      setActiveTab('dashboard');
    } else {
      setActiveTab('archive');
    }
    if (initialAction === 'new') {
      setIsNewModalOpen(true);
    }
  };

  const handleQuickOpenSingleLine = (id: string) => {
    setWorkspaceMode('product_vsm');
    handleSelectMap(id);
  };

  const handleQuickOpenMultiLine = (id: string) => {
    handleSelectMultiLineNetwork(id, 'canvas', 'current');
  };

  const handleQuickOpenSsm = (id: string) => {
    handleSelectSsmProject(id, 6);
  };

  const handleOpenReviewModal = (
    kind: 'single' | 'multiline' | 'service_ssm',
    projectId: string,
    tab: 'promote' | 'history',
    snapshotId?: string
  ) => {
    if (kind === 'single') {
      const currentMap = maps.find((m) => m.id === projectId);
      if (!currentMap) return;
      const futureMap = findStrictFutureForCurrent(currentMap, maps);
      setReviewModalState({
        target: { kind: 'single', currentMap, futureMap },
        initialTab: tab,
        initialSnapshotId: snapshotId || null,
      });
      return;
    }
    if (kind === 'multiline') {
      const network = multiLineNetworks.find((n) => n.id === projectId);
      if (!network) return;
      setReviewModalState({
        target: { kind: 'multiline', network },
        initialTab: tab,
        initialSnapshotId: snapshotId || null,
      });
      return;
    }
    const project = ssmProjects.find((p) => p.id === projectId);
    if (!project) return;
    setReviewModalState({
      target: { kind: 'service_ssm', project },
      initialTab: tab,
      initialSnapshotId: snapshotId || null,
    });
  };

  const handlePromoteSingleLineFuture = (
    currentMap: ValueStreamMap,
    futureMap: ValueStreamMap,
    params: ReviewPromotionParams
  ) => {
    const { nextCurrent, nextFuture } = promoteSingleLineFutureToCurrent(
      currentMap,
      futureMap,
      params
    );
    const filtered = mapsRef.current.filter(
      (m) => m.id !== currentMap.id && m.id !== futureMap.id
    );
    const updatedList = nextFuture
      ? [...filtered, nextCurrent, nextFuture]
      : [...filtered, nextCurrent];
    const normalized = ensureProjectTrackingNumbers(updatedList);
    saveStoredMaps(normalized);
    setMaps(normalized);
    setActiveProjectKind('single');
    setActiveMapId(nextCurrent.id);
    setStoredActiveId(nextCurrent.id);
    setDiagramStateView('current');
    if (serverExcelDb.available) {
      skipNextExcelAutoSyncRef.current = false;
    }
    setReviewModalState(null);
    showToast(
      `Archived Rev ${currentMap.revisionNumber || 1} and promoted Future State to Current (Rev ${nextCurrent.revisionNumber})`
    );
  };

  const handlePromoteMultiLineFuture = (
    network: MultiLineNetwork,
    params: ReviewPromotionParams
  ) => {
    const { nextNetwork } = promoteMultiLineFutureToCurrent(network, params);
    handleUpdateMultiLineNetwork(nextNetwork);
    setActiveMultiLineNetworkId(nextNetwork.id);
    setActiveProjectKind('multiline');
    setMultiLineStateView('current');
    setReviewModalState(null);
    showToast(
      `Archived Rev ${network.revisionNumber || 1} and promoted Multi-Line Future State to Current (Rev ${nextNetwork.revisionNumber})`
    );
  };

  const handlePromoteSsmFuture = (project: SsmProject, params: ReviewPromotionParams) => {
    const { nextProject } = promoteSsmFutureToCurrent(project, params);
    handleUpdateSsmProject(nextProject);
    setActiveSsmProjectId(nextProject.id);
    setActiveProjectKind('service_ssm');
    setReviewModalState(null);
    showToast(
      `Archived Rev ${project.revisionNumber || 1} and promoted Service VSM Future State to Current (Rev ${nextProject.revisionNumber})`
    );
  };

  const handleBuildFutureFirstFromReview = (target: ReviewTarget) => {
    setReviewModalState(null);
    if (target.kind === 'single') {
      handleCloneToFuture(target.currentMap);
    } else if (target.kind === 'multiline') {
      handleCreateMultiLineFuture(target.network.id);
    } else {
      handleSelectSsmProject(target.project.id, 7);
    }
  };

  const handleExportArchiveJson = () => {
    const jsonStr = exportMapsToJson();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vsm_studio_archive_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported VSM Archive backup file');
  };

  const handleImportArchiveJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const res = importMapsFromJson(text);
      if (res.success) {
        setMaps(getStoredMaps());
        showToast(`Imported ${res.count} value stream map(s)`);
      } else {
        showToast(`Import error: ${res.error}`);
      }
    };
    reader.readAsText(file);
  };

  // ============================================================================
  // Local Excel (.xlsx) Database Handlers
  // ============================================================================

  const applyImportedExcelMaps = (
    importedMaps: ValueStreamMap[],
    mode: 'replace' | 'merge',
    sourceLabel: string,
    skipAutoSync: boolean = false
  ) => {
    let nextMaps: ValueStreamMap[];
    if (mode === 'replace') {
      nextMaps = importedMaps;
    } else {
      const merged = [...mapsRef.current];
      importedMaps.forEach((incoming) => {
        const idx = merged.findIndex((m) => m.id === incoming.id);
        if (idx >= 0) {
          merged[idx] = incoming;
        } else {
          merged.push(incoming);
        }
      });
      nextMaps = merged;
    }

    nextMaps = ensureProjectTrackingNumbers(nextMaps);
    skipNextExcelAutoSyncRef.current = skipAutoSync;
    saveStoredMaps(nextMaps);
    setMaps(nextMaps);
    if (nextMaps.length > 0 && !nextMaps.some((m) => m.id === activeMapIdRef.current)) {
      setActiveMapId(nextMaps[0].id);
      setStoredActiveId(nextMaps[0].id);
    } else if (nextMaps.length === 0) {
      setActiveMapId('');
      setStoredActiveId('');
    }
    showToast(`Loaded ${importedMaps.length} map(s) from ${sourceLabel}`);
  };

  const handleCreateNewExcelDb = async () => {
    setExcelSyncError(null);
    const res = await createLocalExcelHandle('VSM_Database.xlsx');
    if (res.status === 'cancelled') return;

    if (res.status === 'fallback') {
      // Fallback: download a fresh .xlsx workbook directly
      downloadExcelWorkbook(mapsRef.current, 'VSM_Database.xlsx');
      setExcelSyncError(
        `${res.reason} Downloaded "VSM_Database.xlsx" instead. Run locally via start-local.bat / standalone HTML in Chrome or Edge for direct in-place saving.`
      );
      showToast('Downloaded VSM_Database.xlsx');
      return;
    }

    try {
      setIsExcelSyncing(true);
      await writeMapsToExcelHandle(res.handle, mapsRef.current);
      setExcelHandle(res.handle);
      setRememberedHandle(res.handle);
      await saveStoredExcelHandle(res.handle);
      setLastExcelSyncedAt(new Date().toISOString());
      setExcelSyncError(null);
      showToast(`Created & linked local Excel DB: ${res.handle.name}`);
    } catch (err: unknown) {
      setExcelSyncError((err as Error)?.message || 'Failed to write new Excel database.');
    } finally {
      setIsExcelSyncing(false);
    }
  };

  const handleConnectExistingExcelDb = async (mode: 'replace' | 'merge') => {
    setExcelSyncError(null);
    const res = await openLocalExcelHandle();
    if (res.status === 'cancelled') return;

    if (res.status === 'fallback') {
      setExcelSyncError(
        `${res.reason} Use the "Import File (.xlsx)" button below to load your workbook.`
      );
      return;
    }

    try {
      setIsExcelSyncing(true);
      const parsed = await readMapsFromExcelFile(res.file);
      if (!parsed.success) {
        setExcelSyncError(parsed.error || 'Could not parse Excel workbook.');
        return;
      }

      const granted = await verifyHandlePermission(res.handle, true);
      applyImportedExcelMaps(parsed.maps, mode, res.handle.name);
      if (granted) {
        setExcelHandle(res.handle);
        setRememberedHandle(res.handle);
        await saveStoredExcelHandle(res.handle);
        setLastExcelSyncedAt(new Date().toISOString());
      } else {
        setExcelSyncError('Read-only access granted. You can still export changes using "Save Copy (.xlsx)".');
      }
    } catch (err: unknown) {
      setExcelSyncError((err as Error)?.message || 'Failed to open Excel workbook.');
    } finally {
      setIsExcelSyncing(false);
    }
  };

  const handleReconnectRememberedDb = async () => {
    if (!rememberedHandle) return;
    setExcelSyncError(null);
    try {
      setIsExcelSyncing(true);
      const granted = await verifyHandlePermission(rememberedHandle, true);
      if (!granted) {
        setExcelSyncError('Permission denied to reconnect the Excel workbook.');
        return;
      }
      const file = await rememberedHandle.getFile();
      const parsed = await readMapsFromExcelFile(file);
      if (!parsed.success) {
        setExcelSyncError(parsed.error || 'Could not read remembered Excel workbook.');
        return;
      }
      applyImportedExcelMaps(parsed.maps, 'replace', rememberedHandle.name);
      setExcelHandle(rememberedHandle);
      setLastExcelSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      setExcelSyncError(
        `Could not reconnect "${rememberedHandle.name}" (it may have been moved or renamed). Use "Open Existing Excel DB" to select it again. (${(err as Error)?.message || ''})`
      );
      setRememberedHandle(null);
      await saveStoredExcelHandle(null);
    } finally {
      setIsExcelSyncing(false);
    }
  };

  const handleSaveToExcelNow = async () => {
    if (serverExcelDb.available) {
      try {
        setIsExcelSyncing(true);
        const res = await fetch('/api/excel-db', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ maps: mapsRef.current }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setExcelSyncError(
            data.error ||
              'Failed to save Excel/VSM_Database.xlsx. Close it in Microsoft Excel if open.'
          );
          return;
        }
        setLastExcelSyncedAt(data.lastModified || new Date().toISOString());
        setServerExcelDb((prev) => ({
          ...prev,
          lastModified: data.lastModified || prev.lastModified,
          fileSizeBytes: data.fileSizeBytes ?? prev.fileSizeBytes,
        }));
        setExcelSyncError(null);
        showToast(`Saved all changes to ${serverExcelDb.relativePath}`);
      } catch (err: unknown) {
        setExcelSyncError(
          `Failed to save to ${serverExcelDb.relativePath}: ${(err as Error)?.message || ''}`
        );
      } finally {
        setIsExcelSyncing(false);
      }
      return;
    }

    if (!excelHandle) {
      downloadExcelWorkbook(mapsRef.current);
      showToast('Saved Excel database (.xlsx)');
      return;
    }
    try {
      setIsExcelSyncing(true);
      await writeMapsToExcelHandle(excelHandle, mapsRef.current);
      setLastExcelSyncedAt(new Date().toISOString());
      setExcelSyncError(null);
      showToast(`Saved all changes to ${excelHandle.name}`);
    } catch (err: unknown) {
      setExcelSyncError(
        `Failed to save to "${excelHandle.name}". Close it in Microsoft Excel first if it is open. (${(err as Error)?.message || ''})`
      );
    } finally {
      setIsExcelSyncing(false);
    }
  };

  const handleReloadFromExcel = async () => {
    if (serverExcelDb.available) {
      try {
        setIsExcelSyncing(true);
        const res = await fetch('/api/excel-db', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.success || !Array.isArray(data.maps)) {
          setExcelSyncError(data.error || 'Failed to read Excel/VSM_Database.xlsx.');
          return;
        }
        applyImportedExcelMaps(data.maps, 'replace', serverExcelDb.relativePath, true);
        setLastExcelSyncedAt(data.lastModified || new Date().toISOString());
        setServerExcelDb((prev) => ({
          ...prev,
          lastModified: data.lastModified || prev.lastModified,
          fileSizeBytes: data.fileSizeBytes ?? prev.fileSizeBytes,
        }));
        setExcelSyncError(null);
      } catch (err: unknown) {
        setExcelSyncError(
          (err as Error)?.message || 'Failed to reload from Excel/VSM_Database.xlsx.'
        );
      } finally {
        setIsExcelSyncing(false);
      }
      return;
    }

    if (!excelHandle) return;
    try {
      setIsExcelSyncing(true);
      const file = await excelHandle.getFile();
      const parsed = await readMapsFromExcelFile(file);
      if (!parsed.success) {
        setExcelSyncError(parsed.error || 'Failed to parse updated Excel file.');
        return;
      }
      applyImportedExcelMaps(parsed.maps, 'replace', excelHandle.name);
      setLastExcelSyncedAt(new Date().toISOString());
      setExcelSyncError(null);
    } catch (err: unknown) {
      setExcelSyncError((err as Error)?.message || 'Failed to reload from Excel file.');
    } finally {
      setIsExcelSyncing(false);
    }
  };

  const handleDisconnectExcelDb = () => {
    setExcelHandle(null);
    setRememberedHandle(null);
    saveStoredExcelHandle(null);
    setExcelSyncError(null);
    showToast('Disconnected local Excel workbook');
  };

  const handleImportExcelFile = async (file: File, mode: 'replace' | 'merge' = 'replace') => {
    setExcelSyncError(null);
    const parsed = await readMapsFromExcelFile(file);
    if (!parsed.success) {
      setExcelSyncError(parsed.error || 'Failed to import Excel workbook.');
      showToast(`Excel import error: ${parsed.error}`);
      return;
    }
    applyImportedExcelMaps(parsed.maps, mode, file.name);
    // When using the constant Excel/VSM_Database.xlsx file, persist the imported maps immediately
    if (serverExcelDb.available) {
      skipNextExcelAutoSyncRef.current = false;
    }
  };

  const handleDownloadExcelWorkbook = () => {
    if (serverExcelDb.available) {
      const a = document.createElement('a');
      a.href = '/api/excel-db/download';
      a.download = 'VSM_Database.xlsx';
      a.click();
      showToast('Downloaded copy of Excel/VSM_Database.xlsx');
      return;
    }
    downloadExcelWorkbook(mapsRef.current);
    showToast('Exported Excel Database (.xlsx)');
  };

  const handleDownloadProductVsmTemplateByKind = (
    kind: 'single' | 'multiline' | 'standard_8sheet',
    prefill?: { title?: string; organization?: string; productFamily?: string }
  ) => {
    if (kind === 'multiline') {
      downloadMultiLineTemplateFile({
        title: prefill?.title,
        organization: prefill?.organization,
      });
      showToast('Downloaded Multi-Line VSM Mixed-Model Excel Template (.xlsx)');
      return;
    }
    if (kind === 'standard_8sheet') {
      downloadExcelTemplate({
        title: prefill?.title,
        organization: prefill?.organization,
        productFamily: prefill?.productFamily,
        stateType: 'current',
      });
      showToast('Downloaded Product_VSM_Template.xlsx (8-Sheet Manufacturing Schema)');
      return;
    }
    downloadSingleLineMixedTemplate({
      title: prefill?.title,
      organization: prefill?.organization,
      productFamily: prefill?.productFamily,
    });
    showToast('Downloaded Single-Line Mixed-Model VSM Template (.xlsx)');
  };

  const handleDownloadExcelTemplate = () => {
    handleDownloadProductVsmTemplateByKind('standard_8sheet');
  };

  const handleCreateSingleLineManualTour = (params: SingleLineManualTourParams) => {
    const created = createNewMap({
      title: params.title,
      organization: params.organization || 'Enterprise Operations',
      productFamily: params.productFamily || 'Custom Product Line',
      author: params.author || 'Value Stream Team',
      stateType: 'current',
    });
    const hoursPerShift = Math.max(1, params.hoursPerShift || 8);
    const shiftsPerDay = Math.max(0.5, params.shiftsPerDay || 2);
    const dailyDemand = Math.max(1, params.dailyDemandUnits || 480);
    const enriched: ValueStreamMap = {
      ...created,
      revisionNumber: 1,
      reviewHistory: [],
      demand: {
        ...created.demand,
        customerName: params.customerName || created.demand.customerName,
        dailyDemandUnits: dailyDemand,
        shiftsPerDay,
        hoursPerShift,
      },
    };
    const updatedMaps = saveSingleMap(enriched);
    setMaps(updatedMaps);
    setWorkspaceMode('product_vsm');
    setActiveProjectKind('single');
    setActiveMapId(enriched.id);
    setStoredActiveId(enriched.id);
    setDiagramStateView('current');
    setIsNewModalOpen(false);
    setActiveTab('wizard');
    showToast(`Created Single-Line VSM #${enriched.trackingNumber || '---'} "${enriched.title}"`);
  };

  const handleCreateMultiLineManualTour = (params: MultiLineManualTourParams) => {
    const nowIso = new Date().toISOString();
    const shifts = Math.max(0.5, params.shiftsPerDay || 2);
    const netAvailableSecPerDay = Math.round(shifts * 7.5 * 3600);
    const dailyTotal = Math.max(10, params.dailyDemandUnits || 1000);
    const p1Demand = Math.round(dailyTotal * 0.7);
    const p2Demand = Math.max(1, dailyTotal - p1Demand);

    const newNet: MultiLineNetwork = {
      id: `ml-${Date.now().toString(36)}`,
      name: params.title,
      facility: params.organization || 'Enterprise Operations',
      description: params.productFamily
        ? `Multi-Line VSM for ${params.productFamily}`
        : 'Multi-Line Mixed-Model Value Stream Network',
      updatedAt: nowIso,
      revisionNumber: 1,
      reviewHistory: [],
      options: {
        vaRollUpMode: 'sum_all',
        parallelLeadTimeMode: 'demand_weighted',
        yieldAdjustedDemand: false,
      },
      lines: [
        {
          lineId: 'L1_SUB',
          lineName: 'Sub-Assembly Feeder Line',
          lineType: 'feeder_subassembly',
          shiftsPerDay: shifts,
          netAvailableSecPerDay,
        },
        {
          lineId: 'L2_MAIN',
          lineName: 'Main Assembly Line',
          lineType: 'main_assembly',
          shiftsPerDay: shifts,
          netAvailableSecPerDay,
        },
      ],
      connections: [
        {
          id: `c-${Date.now()}-1`,
          fromLineId: 'SUPPLIER',
          toLineId: 'L1_SUB',
          connectionType: 'sequential',
          splitRatioOrBomQty: 1,
          interLineWipUnits: 1200,
          interLineFlowMode: 'pull_supermarket',
          transferLeadTimeSec: 1800,
        },
        {
          id: `c-${Date.now()}-2`,
          fromLineId: 'L1_SUB',
          toLineId: 'L2_MAIN',
          connectionType: 'converging_merge',
          splitRatioOrBomQty: 1,
          interLineWipUnits: 600,
          interLineFlowMode: 'pull_supermarket',
          transferLeadTimeSec: 900,
        },
        {
          id: `c-${Date.now()}-3`,
          fromLineId: 'L2_MAIN',
          toLineId: 'CUSTOMER',
          connectionType: 'sequential',
          splitRatioOrBomQty: 1,
          interLineWipUnits: 800,
          interLineFlowMode: 'pull_supermarket',
          transferLeadTimeSec: 1800,
        },
      ],
      productMix: [
        {
          lineId: 'L1_SUB',
          productId: 'P1',
          productName: `${params.productFamily || 'Product'} A`,
          dailyDemandUnits: p1Demand,
        },
        {
          lineId: 'L1_SUB',
          productId: 'P2',
          productName: `${params.productFamily || 'Product'} B`,
          dailyDemandUnits: p2Demand,
        },
        {
          lineId: 'L2_MAIN',
          productId: 'P1',
          productName: `${params.productFamily || 'Product'} A`,
          dailyDemandUnits: p1Demand,
        },
        {
          lineId: 'L2_MAIN',
          productId: 'P2',
          productName: `${params.productFamily || 'Product'} B`,
          dailyDemandUnits: p2Demand,
        },
      ],
      stationInputs: [
        {
          id: `st-${Date.now()}-1`,
          lineId: 'L1_SUB',
          stepOrder: 10,
          processName: 'OP-10 Sub-Assy Prep',
          flowMode: 'fifo',
          productMetrics: {
            P1: { cycleTimeSec: 36, changeoverSec: 300, uptimePct: 95, qualityPct: 99, operators: 1, wipAfterStepUnits: 40 },
            P2: { cycleTimeSec: 42, changeoverSec: 360, uptimePct: 94, qualityPct: 98.5, operators: 1, wipAfterStepUnits: 25 },
          },
        },
        {
          id: `st-${Date.now()}-2`,
          lineId: 'L1_SUB',
          stepOrder: 20,
          processName: 'OP-20 Sub-Assy Test',
          flowMode: 'pull',
          productMetrics: {
            P1: { cycleTimeSec: 32, changeoverSec: 180, uptimePct: 96, qualityPct: 99.2, operators: 1, wipAfterStepUnits: 0 },
            P2: { cycleTimeSec: 38, changeoverSec: 240, uptimePct: 95, qualityPct: 99, operators: 1, wipAfterStepUnits: 0 },
          },
        },
        {
          id: `st-${Date.now()}-3`,
          lineId: 'L2_MAIN',
          stepOrder: 10,
          processName: 'OP-10 Main Integration',
          flowMode: 'fifo',
          productMetrics: {
            P1: { cycleTimeSec: 40, changeoverSec: 300, uptimePct: 95, qualityPct: 99, operators: 1, wipAfterStepUnits: 30 },
            P2: { cycleTimeSec: 46, changeoverSec: 300, uptimePct: 94, qualityPct: 98.5, operators: 1, wipAfterStepUnits: 20 },
          },
        },
        {
          id: `st-${Date.now()}-4`,
          lineId: 'L2_MAIN',
          stepOrder: 20,
          processName: 'OP-20 Final EOL & Pack',
          flowMode: 'pull',
          productMetrics: {
            P1: { cycleTimeSec: 38, changeoverSec: 120, uptimePct: 97, qualityPct: 99.5, operators: 1, wipAfterStepUnits: 0 },
            P2: { cycleTimeSec: 42, changeoverSec: 120, uptimePct: 96, qualityPct: 99.2, operators: 1, wipAfterStepUnits: 0 },
          },
        },
      ],
    };

    const reservedCodes = mapsRef.current.map((m) => m.trackingNumber).filter(Boolean) as string[];
    setMultiLineNetworks((prev) => {
      const next = ensureMultiLineTrackingNumbers([...prev, newNet], reservedCodes);
      saveMultiLineNetworksLocal(next);
      persistMultiLineNetworksToServer(next);
      return next;
    });
    setWorkspaceMode('product_vsm');
    setActiveMultiLineNetworkId(newNet.id);
    setActiveProjectKind('multiline');
    setMultiLineStateView('current');
    setIsNewModalOpen(false);
    setActiveTab('wizard');
    showToast(`Created Multi-Line VSM "${newNet.name}"`);
  };

  const handleCreateMultiLineFromExisting = (network: MultiLineNetwork) => {
    const reservedCodes = mapsRef.current.map((m) => m.trackingNumber).filter(Boolean) as string[];
    setMultiLineNetworks((prev) => {
      const next = ensureMultiLineTrackingNumbers([...prev, network], reservedCodes);
      saveMultiLineNetworksLocal(next);
      persistMultiLineNetworksToServer(next);
      return next;
    });
    setWorkspaceMode('product_vsm');
    setActiveMultiLineNetworkId(network.id);
    setActiveProjectKind('multiline');
    setMultiLineStateView('current');
    setIsNewModalOpen(false);
    setActiveTab('canvas');
    showToast(
      `Built Multi-Line VSM "${network.name}" from ${network.lines.length} existing Single-Line VSMs (${network.stationInputs.length} stations)`
    );
  };

  const handleCreateMultiLineFromExcel = async (
    file: File,
    targetTab: ActiveTab = 'canvas',
    prefill?: { title?: string; organization?: string }
  ) => {
    setNewModalExcelError(null);
    try {
      const imported = await readMultiLineExcelFile(file);
      const overrideTitle = prefill?.title?.trim() || '';
      const overrideOrg = prefill?.organization?.trim() || '';
      const created: MultiLineNetwork = {
        ...imported,
        id: `ml-${Date.now().toString(36)}`,
        name: overrideTitle ? overrideTitle : imported.name,
        facility: overrideOrg ? overrideOrg : imported.facility,
        updatedAt: new Date().toISOString(),
        revisionNumber: 1,
        reviewHistory: [],
      };

      const reservedCodes = mapsRef.current.map((m) => m.trackingNumber).filter(Boolean) as string[];
      setMultiLineNetworks((prev) => {
        const next = ensureMultiLineTrackingNumbers([...prev, created], reservedCodes);
        saveMultiLineNetworksLocal(next);
        persistMultiLineNetworksToServer(next);
        return next;
      });
      setWorkspaceMode('product_vsm');
      setActiveMultiLineNetworkId(created.id);
      setActiveProjectKind('multiline');
      setMultiLineStateView('current');
      setIsNewModalOpen(false);
      setNewModalExcelError(null);
      setActiveTab(targetTab);
      showToast(
        `Created Multi-Line VSM "${created.name}" (${created.lines.length} lines, ${created.stationInputs.length} stations)`
      );
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Could not parse Multi-Line VSM Excel file. Please download and use the Multi-Line VSM Template.';
      setNewModalExcelError(errMsg);
      showToast(`Multi-Line Excel error: ${errMsg}`);
    }
  };

  const handleCreateNewProjectFromExcel = async (
    file: File,
    targetTab: ActiveTab = 'canvas',
    prefill?: { title?: string; organization?: string; productFamily?: string },
    bypassGuard: boolean = false
  ) => {
    setNewModalExcelError(null);
    setExcelSyncError(null);

    if (!bypassGuard) {
      const detection = await detectWorkbookTypeFromFile(file);
      if (detection.detectedType === 'service_ssm') {
        setWorkbookMismatch({
          file,
          expectedType: 'product_vsm',
          detectedType: 'service_ssm',
          sheetNames: detection.sheetNames,
        });
        return;
      }
      if (detection.detectedType === 'multiline_vsm') {
        await handleCreateMultiLineFromExcel(file, targetTab, prefill);
        return;
      }
    }

    const parsed = await readMapsFromExcelFile(file, { generateFreshIds: true });
    if (!parsed.success || parsed.maps.length === 0) {
      const errMsg =
        parsed.error ||
        'Could not parse the uploaded Excel file. Please use Product_VSM_Template.xlsx.';
      setNewModalExcelError(errMsg);
      showToast(`Excel upload error: ${errMsg}`);
      return;
    }

    const overrideTitle = prefill?.title?.trim() || '';
    const overrideOrg = prefill?.organization?.trim() || '';
    const overrideFamily = prefill?.productFamily?.trim() || '';

    const importedIds = new Set(parsed.maps.map((m) => m.id));
    const createdMaps = parsed.maps
      .filter((m) => {
        if (parsed.maps.length === 1) return true;
        if (m.stateType === 'future') {
          return Boolean(m.parentMapId && importedIds.has(m.parentMapId));
        }
        return true;
      })
      .map((m, idx) => {
        const forceCurrent = parsed.maps.length === 1 || m.stateType !== 'future';
        const next: ValueStreamMap = {
          ...m,
          projectType: 'product_vsm',
          stateType: forceCurrent ? 'current' : 'future',
          parentMapId: forceCurrent ? undefined : m.parentMapId,
          trackingNumber: forceCurrent ? m.trackingNumber : undefined,
          revisionNumber: 1,
          reviewHistory: [],
        };
        if (
          idx === 0 &&
          overrideTitle &&
          (next.title === 'New Value Stream Project (Current State)' ||
            next.title === 'Sample Assembly Line (Current State)')
        ) {
          next.title = overrideTitle;
        }
        if (idx === 0 && overrideOrg && next.organization === 'Plant A - Operations') {
          next.organization = overrideOrg;
        }
        if (
          idx === 0 &&
          overrideFamily &&
          (next.productFamily === 'Standard Product Family' ||
            next.productFamily === 'Standard Widget Series')
        ) {
          next.productFamily = overrideFamily;
        }
        return next;
      });

    if (createdMaps.length > 0) {
      createdMaps[0] = await enrichSingleLineMapFromMixedExcel(file, createdMaps[0]);
    }

    const normalizedNextMaps = ensureProjectTrackingNumbers([
      ...mapsRef.current,
      ...createdMaps,
    ]);
    saveStoredMaps(normalizedNextMaps);
    setMaps(normalizedNextMaps);

    const firstCreated =
      normalizedNextMaps.find((m) => m.id === createdMaps[0].id) || createdMaps[0];
    setWorkspaceMode('product_vsm');
    setActiveProjectKind('single');
    setActiveMapId(firstCreated.id);
    setStoredActiveId(firstCreated.id);
    setDiagramStateView('current');

    if (serverExcelDb.available) {
      skipNextExcelAutoSyncRef.current = false;
    }

    setIsNewModalOpen(false);
    setNewModalExcelError(null);
    setActiveTab(targetTab);
    showToast(
      `Created Single-Line VSM #${firstCreated.trackingNumber || '---'} "${firstCreated.title}" from ${file.name} (${firstCreated.processes.length} process steps)`
    );
  };

  const handleUploadProductVsmExcelGuarded = async (
    file: File,
    kind: 'single' | 'multiline',
    launchView: 'canvas' | 'wizard',
    prefill?: { title?: string; organization?: string; productFamily?: string }
  ) => {
    const detection = await detectWorkbookTypeFromFile(file);
    if (detection.detectedType === 'service_ssm') {
      setWorkbookMismatch({
        file,
        expectedType: 'product_vsm',
        detectedType: 'service_ssm',
        sheetNames: detection.sheetNames,
      });
      return;
    }
    if (kind === 'multiline' || detection.detectedType === 'multiline_vsm') {
      await handleCreateMultiLineFromExcel(file, launchView, prefill);
    } else {
      await handleCreateNewProjectFromExcel(file, launchView, prefill, true);
    }
  };

  const handleSwitchAndOpenMismatch = async (mismatch: WorkbookMismatchState) => {
    setWorkbookMismatch(null);
    if (mismatch.detectedType === 'service_ssm') {
      setWorkspaceMode('service_ssm');
      await importSsmExcelDirect(mismatch.file, false);
    } else if (mismatch.detectedType === 'multiline_vsm') {
      setWorkspaceMode('product_vsm');
      await handleCreateMultiLineFromExcel(mismatch.file, 'canvas');
    } else if (mismatch.detectedType === 'product_vsm') {
      setWorkspaceMode('product_vsm');
      await handleCreateNewProjectFromExcel(mismatch.file, 'canvas', undefined, true);
    }
  };

  const handleDownloadCorrectTemplateForMismatch = (expectedType: ProjectType) => {
    if (expectedType === 'service_ssm') {
      downloadSsmExcelTemplate('sample');
      showToast('Downloaded Universal_Service_SSM_Template.xlsx');
    } else {
      handleDownloadProductVsmTemplateByKind('standard_8sheet');
    }
  };

  if (isBootstrapping) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 text-slate-900">
        <div className="text-center space-y-3">
          <Layers className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
          <p className="text-sm font-medium">Loading VSM Studio...</p>
        </div>
      </div>
    );
  }

  // Entry Workspace Gate: Product VSM vs Service VSM
  if (workspaceMode === null) {
    return (
      <WorkspaceSelectorScreen
        singleLineMaps={maps}
        multiLineNetworks={multiLineNetworks}
        ssmProjects={ssmProjects}
        onEnterWorkspace={handleEnterWorkspace}
        onQuickOpenSingleLine={handleQuickOpenSingleLine}
        onQuickOpenMultiLine={handleQuickOpenMultiLine}
        onQuickOpenSsm={handleQuickOpenSsm}
      />
    );
  }

  const allExistingTrackingNumbers = [
    ...maps.map((m) => m.trackingNumber).filter(Boolean),
    ...multiLineNetworks.map((n) => n.trackingNumber).filter(Boolean),
    ...ssmProjects.map((p) => p.trackingNumber).filter(Boolean),
  ] as string[];

  // Strict 1-to-1 Current <-> Future State pairing (ONLY via parentMapId === currentMap.id)
  const { current: comparisonCurrent, future: comparisonFuture } = getStrictProjectPair(
    activeMap || null,
    maps
  );
  const hasDistinctFuture = Boolean(
    comparisonCurrent &&
      comparisonFuture &&
      comparisonFuture.id !== comparisonCurrent.id &&
      comparisonFuture.stateType === 'future' &&
      comparisonFuture.parentMapId === comparisonCurrent.id
  );

  // Strict Current & Future pair for the active project inside VSM Diagram view
  const diagramCurrentMap: ValueStreamMap | null = comparisonCurrent;
  const diagramFutureMap: ValueStreamMap | null = hasDistinctFuture ? comparisonFuture : null;

  const diagramStateComparison =
    diagramCurrentMap && diagramFutureMap && diagramCurrentMap.stateType === 'current'
      ? compareVsmStates(diagramCurrentMap, diagramFutureMap)
      : null;

  const renderNoProjectState = (viewLabel: string) => (
    <div className="w-full h-full flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm space-y-3">
        <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto">
          <Layers className="w-5 h-5" />
        </div>
        <h3 className="text-base font-bold text-slate-900">
          No {workspaceMode === 'service_ssm' ? 'Service VSM' : 'Product VSM'} Project Selected
        </h3>
        <p className="text-xs text-slate-500">
          Create a new {workspaceMode === 'service_ssm' ? 'Service VSM' : 'Product VSM'} using the guided tour or open one from Projects to view {viewLabel}.
        </p>
        <div className="pt-2 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('archive')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
          >
            Go to Projects
          </button>
          <button
            type="button"
            onClick={() => setIsNewModalOpen(true)}
            className={`px-4 py-2 text-xs font-bold text-white rounded-xl shadow-xs transition-colors ${
              workspaceMode === 'service_ssm'
                ? 'bg-teal-600 hover:bg-teal-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            New {workspaceMode === 'service_ssm' ? 'Service VSM' : 'Product VSM'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Row 1: Clean Essential Global Header (Workspace-Isolated) */}
      <Navbar
        workspaceMode={workspaceMode}
        onSwitchWorkspace={() => setWorkspaceMode(null)}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (workspaceMode === 'service_ssm') {
            if (tab === 'canvas' || tab === 'kaizen') setSsmWizardStep(6);
            else if (tab === 'presentation') setSsmWizardStep(7);
            else if (tab === 'wizard' && ssmWizardStep >= 6) setSsmWizardStep(1);
          }
        }}
        activeProjectKind={activeProjectKind}
        activeMap={activeMap || null}
        maps={maps}
        onSelectMap={handleSelectMap}
        multiLineNetworks={multiLineNetworks}
        activeMultiLineNetworkId={activeMultiLineNetwork?.id || ''}
        onSelectMultiLineNetwork={(id) => handleSelectMultiLineNetwork(id, 'canvas', 'current')}
        ssmProjects={ssmProjects}
        activeSsmProjectId={activeSsmProject?.id || ''}
        onSelectSsmProject={(id) => handleSelectSsmProject(id, 6)}
        onNewMap={() => setIsNewModalOpen(true)}
        dueReviewCount={workspaceMode === 'product_vsm' ? reviewReminders.length : 0}
        onOpenReviewReminders={() => setIsReviewReminderOpen(true)}
      />

      {excelSyncError && workspaceMode === 'product_vsm' && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 text-xs text-amber-900 shrink-0 no-print">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-semibold">{excelSyncError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveToExcelNow}
              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              Retry Save
            </button>
            <button
              type="button"
              onClick={() => setExcelSyncError(null)}
              className="px-2 py-1 rounded text-amber-800 hover:bg-amber-100 font-semibold"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Main Viewport */}
      <div className="flex-1 flex overflow-hidden relative">
        <main className="flex-1 overflow-hidden relative">
          {activeTab === 'dashboard' && (
            <KpiEvolutionDashboard
              workspaceMode={workspaceMode}
              singleLineMaps={maps}
              multiLineNetworks={multiLineNetworks}
              ssmProjects={ssmProjects}
              activeProjectId={
                workspaceMode === 'service_ssm'
                  ? activeSsmProject?.id
                  : activeProjectKind === 'multiline'
                  ? activeMultiLineNetwork?.id
                  : diagramCurrentMap?.id || activeMap?.id
              }
              onOpenReviewModal={handleOpenReviewModal}
              onOpenProjectDiagram={(kind, projectId) => {
                if (kind === 'single') handleSelectMap(projectId);
                else if (kind === 'multiline')
                  handleSelectMultiLineNetwork(projectId, 'canvas', 'current');
                else handleSelectSsmProject(projectId, 6);
              }}
            />
          )}

          {activeTab === 'canvas' &&
            (workspaceMode === 'service_ssm' ? (
              activeSsmProject ? (
                <div className="w-full h-full flex flex-col overflow-hidden">
                  <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 no-print">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[11px] font-bold">
                        #{activeSsmProject.trackingNumber || 'SSM'}
                      </span>
                      <span className="font-bold text-slate-900">{activeSsmProject.title}</span>
                      <span className="text-[11px] font-mono text-slate-600">
                        Rev {activeSsmProject.revisionNumber || 1}
                      </span>
                      {(activeSsmProject.reviewHistory?.length || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenReviewModal('service_ssm', activeSsmProject.id, 'history')
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <History className="w-3 h-3" />
                          <span>{activeSsmProject.reviewHistory?.length} Archived</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenReviewModal('service_ssm', activeSsmProject.id, 'promote')
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Conduct Review &amp; Promote</span>
                    </button>
                  </div>
                  <div className="flex-1 overflow-hidden">
                    <SsmWizard
                      project={activeSsmProject}
                      initialStep={6}
                      onUpdateProject={handleUpdateSsmProject}
                      onUploadExcelFile={(file) => handleUploadSsmExcelGuarded(file, true)}
                      onStepChange={(step) => {
                        setSsmWizardStep(step);
                        if (step === 7) setActiveTab('presentation');
                        else if (step <= 5) setActiveTab('wizard');
                      }}
                    />
                  </div>
                </div>
              ) : (
                renderNoProjectState('Service VSM Diagram')
              )
            ) : activeProjectKind === 'multiline' &&
              activeMultiLineNetwork &&
              displayedMultiLineNetwork &&
              activeMultiLineEval ? (
              <div className="w-full h-full flex flex-col overflow-hidden">
                {/* Slim Multi-Line Current / Future / Review Bar */}
                <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 no-print">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Diagram View:
                    </span>
                    <div className="inline-flex items-center bg-white p-0.5 rounded-lg border border-slate-200 shadow-2xs">
                      <button
                        type="button"
                        onClick={() => setMultiLineStateView('current')}
                        className={`px-3 py-1 rounded-md font-bold transition-all ${
                          multiLineStateView === 'current'
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Current State
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeMultiLineNetwork.futureNetwork) {
                            setMultiLineStateView('future');
                          } else {
                            handleCreateMultiLineFuture(activeMultiLineNetwork.id);
                          }
                        }}
                        className={`px-3 py-1 rounded-md font-bold transition-all ${
                          multiLineStateView === 'future'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {activeMultiLineNetwork.futureNetwork
                          ? 'Future State'
                          : '+ Build Future State'}
                      </button>
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[11px] font-bold">
                      #{activeMultiLineNetwork.trackingNumber || 'MLN'}
                    </span>
                    <span className="text-[11px] font-mono text-slate-600">
                      Rev {activeMultiLineNetwork.revisionNumber || 1}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenReviewModal('multiline', activeMultiLineNetwork.id, 'history')
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History ({activeMultiLineNetwork.reviewHistory?.length || 0})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenReviewModal('multiline', activeMultiLineNetwork.id, 'promote')
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Review &amp; Promote</span>
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-hidden">
                  <MultiLineDiagramCanvas
                    network={displayedMultiLineNetwork}
                    evaluation={activeMultiLineEval}
                    onOpenDataInput={() => setActiveTab('wizard')}
                    onExportExcel={() => {
                      downloadMultiLineExcel(displayedMultiLineNetwork);
                      showToast(`Exported ${displayedMultiLineNetwork.name}.xlsx`);
                    }}
                  />
                </div>
              </div>
            ) : !activeMap || !diagramCurrentMap ? (
              renderNoProjectState('VSM Diagram')
            ) : (
              <div className="w-full h-full flex flex-col overflow-hidden">
                {/* Current / Future / Both State View Bar + Review & History Actions */}
                <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 no-print">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Diagram View:
                    </span>
                    <div className="inline-flex items-center bg-white p-0.5 rounded-lg border border-slate-200 shadow-2xs">
                      <button
                        type="button"
                        onClick={() => {
                          setDiagramStateView('current');
                          if (diagramCurrentMap.id !== activeMap.id) {
                            setActiveMapId(diagramCurrentMap.id);
                            setStoredActiveId(diagramCurrentMap.id);
                          }
                        }}
                        className={`px-3 py-1 rounded-md font-bold transition-all ${
                          diagramStateView === 'current'
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Current State
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiagramStateView('future');
                          if (diagramFutureMap && diagramFutureMap.id !== activeMap.id) {
                            setActiveMapId(diagramFutureMap.id);
                            setStoredActiveId(diagramFutureMap.id);
                          }
                        }}
                        className={`px-3 py-1 rounded-md font-bold transition-all ${
                          diagramStateView === 'future'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Future State
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiagramStateView('both')}
                        className={`px-3 py-1 rounded-md font-bold transition-all ${
                          diagramStateView === 'both'
                            ? 'bg-slate-900 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Both (Current &amp; Future)
                      </button>
                    </div>

                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-[11px] font-extrabold tracking-wider">
                      #{diagramCurrentMap.trackingNumber || '---'}
                    </span>

                    <span className="text-[11px] font-mono text-slate-600">
                      Rev {diagramCurrentMap.revisionNumber || 1}
                    </span>

                    {!diagramFutureMap && (
                      <button
                        type="button"
                        onClick={() => handleCloneToFuture(diagramCurrentMap)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-semibold transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Create Future State</span>
                      </button>
                    )}
                  </div>

                  {/* Right side controls: Review/History + Both Layout */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenReviewModal('single', diagramCurrentMap.id, 'history')
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History ({diagramCurrentMap.reviewHistory?.length || 0})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenReviewModal('single', diagramCurrentMap.id, 'promote')
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Review &amp; Promote</span>
                    </button>

                    {diagramStateView === 'both' && (
                      <>
                        {diagramStateComparison && (
                          <div className="hidden xl:flex items-center gap-2.5 bg-white border border-slate-200 rounded-lg px-3 py-1 text-[11px]">
                            <span className="text-slate-500 font-semibold">Impact:</span>
                            <span>
                              Lead Time:{' '}
                              <strong className="font-mono text-slate-900">
                                {diagramStateComparison.current.leadTimeDays}d
                              </strong>{' '}
                              &rarr;{' '}
                              <strong className="font-mono text-emerald-700">
                                {diagramStateComparison.future.leadTimeDays}d
                              </strong>
                            </span>
                            <span className="text-slate-300">|</span>
                            <span>
                              PCE:{' '}
                              <strong className="font-mono text-slate-900">
                                {diagramStateComparison.current.flowEfficiencyPercent}%
                              </strong>{' '}
                              &rarr;{' '}
                              <strong className="font-mono text-emerald-700">
                                {diagramStateComparison.future.flowEfficiencyPercent}%
                              </strong>
                            </span>
                          </div>
                        )}

                        <div className="inline-flex items-center bg-white p-0.5 rounded-lg border border-slate-200">
                          <button
                            type="button"
                            onClick={() => setDualDiagramLayout('stacked')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                              dualDiagramLayout === 'stacked'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                            title="Show Current State above Future State"
                          >
                            <Rows2 className="w-3.5 h-3.5" />
                            <span>Top / Bottom</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDualDiagramLayout('side-by-side')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                              dualDiagramLayout === 'side-by-side'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                            title="Show Current State and Future State side by side"
                          >
                            <Columns2 className="w-3.5 h-3.5" />
                            <span>Side-by-Side</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Diagram Viewport Area */}
                <div className="flex-1 overflow-hidden relative">
                  {diagramStateView === 'current' && (
                    <VSMCanvas
                      map={diagramCurrentMap}
                      onUpdateMap={handleUpdateMap}
                      onOpenWizard={() => {
                        setActiveMapId(diagramCurrentMap.id);
                        setActiveTab('wizard');
                      }}
                      onOpenKaizenModal={() => setActiveTab('kaizen')}
                      onOpenLegend={() => setIsLegendOpen(true)}
                      baselineMap={activeBaselineMap}
                      onResetWhatIfBaseline={handleResetWhatIfBaseline}
                      onCommitWhatIfBaseline={handleCommitWhatIfBaseline}
                      onCanvasStateChange={setCanvasState}
                      showStateBadge={true}
                    />
                  )}

                  {diagramStateView === 'future' &&
                    (diagramFutureMap ? (
                      <VSMCanvas
                        map={diagramFutureMap}
                        onUpdateMap={handleUpdateMap}
                        onOpenWizard={() => {
                          setActiveMapId(diagramFutureMap.id);
                          setActiveTab('wizard');
                        }}
                        onOpenKaizenModal={() => setActiveTab('kaizen')}
                        onOpenLegend={() => setIsLegendOpen(true)}
                        baselineMap={activeBaselineMap}
                        onResetWhatIfBaseline={handleResetWhatIfBaseline}
                        onCommitWhatIfBaseline={handleCommitWhatIfBaseline}
                        onCanvasStateChange={setCanvasState}
                        showStateBadge={true}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-slate-50 p-6">
                        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm space-y-3">
                          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                            <GitBranch className="w-5 h-5" />
                          </div>
                          <div className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-900 text-white font-mono text-xs font-extrabold tracking-wider">
                            Tracking #{diagramCurrentMap.trackingNumber || '---'}
                          </div>
                          <h3 className="text-base font-bold text-slate-900">
                            Future state is not yet built
                          </h3>
                          <p className="text-xs text-slate-500">
                            No Future State VSM exists yet for &ldquo;{diagramCurrentMap.title}&rdquo;. Clone the Current State into a Future State now or upload one from Projects.
                          </p>
                          <div className="pt-2 flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDiagramStateView('current')}
                              className="px-3.5 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                            >
                              View Current State
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCloneToFuture(diagramCurrentMap)}
                              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors"
                            >
                              Create Future State Now
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                  {diagramStateView === 'both' && (
                    <div
                      className={`w-full h-full grid gap-2 p-2 bg-slate-200 ${
                        dualDiagramLayout === 'stacked'
                          ? 'grid-cols-1 grid-rows-2'
                          : 'grid-cols-1 lg:grid-cols-2 grid-rows-1'
                      }`}
                    >
                      <div className="h-full min-h-0 rounded-xl overflow-hidden border-2 border-blue-300 bg-white shadow-xs">
                        <VSMCanvas
                          map={diagramCurrentMap}
                          onUpdateMap={handleUpdateMap}
                          onOpenWizard={() => {
                            setActiveMapId(diagramCurrentMap.id);
                            setActiveTab('wizard');
                          }}
                          onOpenKaizenModal={() => setActiveTab('kaizen')}
                          onOpenLegend={() => setIsLegendOpen(true)}
                          baselineMap={activeBaselineMap}
                          onResetWhatIfBaseline={handleResetWhatIfBaseline}
                          onCommitWhatIfBaseline={handleCommitWhatIfBaseline}
                          onCanvasStateChange={setCanvasState}
                          showStateBadge={true}
                        />
                      </div>

                      {diagramFutureMap ? (
                        <div className="h-full min-h-0 rounded-xl overflow-hidden border-2 border-emerald-400 bg-white shadow-xs">
                          <VSMCanvas
                            map={diagramFutureMap}
                            onUpdateMap={handleUpdateMap}
                            onOpenWizard={() => {
                              setActiveMapId(diagramFutureMap.id);
                              setActiveTab('wizard');
                            }}
                            onOpenKaizenModal={() => setActiveTab('kaizen')}
                            onOpenLegend={() => setIsLegendOpen(true)}
                            baselineMap={activeBaselineMap}
                            onResetWhatIfBaseline={handleResetWhatIfBaseline}
                            onCommitWhatIfBaseline={handleCommitWhatIfBaseline}
                            onCanvasStateChange={setCanvasState}
                            showStateBadge={true}
                            disableGlobalPrintListener={true}
                          />
                        </div>
                      ) : (
                        <div className="h-full min-h-0 rounded-xl border-2 border-dashed border-amber-300 bg-white flex items-center justify-center p-6">
                          <div className="max-w-sm text-center space-y-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                              <GitBranch className="w-5 h-5" />
                            </div>
                            <div className="inline-flex items-center px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[11px] font-extrabold tracking-wider">
                              Tracking #{diagramCurrentMap.trackingNumber || '---'}
                            </div>
                            <h3 className="text-sm font-bold text-slate-900">
                              Future state is not yet built
                            </h3>
                            <p className="text-xs text-slate-500">
                              Create a Future State clone for &ldquo;{diagramCurrentMap.title}&rdquo; to compare Before vs. Future side-by-side.
                            </p>
                            <button
                              type="button"
                              onClick={() => handleCloneToFuture(diagramCurrentMap)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors"
                            >
                              <span>Create Future State Now</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

          {activeTab === 'wizard' &&
            (workspaceMode === 'service_ssm' ? (
              activeSsmProject ? (
                <SsmWizard
                  project={activeSsmProject}
                  initialStep={ssmWizardStep <= 5 ? ssmWizardStep : 1}
                  onUpdateProject={handleUpdateSsmProject}
                  onUploadExcelFile={(file) => handleUploadSsmExcelGuarded(file, true)}
                  onStepChange={(step) => {
                    setSsmWizardStep(step);
                    if (step === 6) setActiveTab('canvas');
                    else if (step === 7) setActiveTab('presentation');
                  }}
                />
              ) : (
                renderNoProjectState('Service Data Input')
              )
            ) : activeProjectKind === 'multiline' &&
              displayedMultiLineNetwork &&
              activeMultiLineEval ? (
              <MultiLineDataInputView
                network={displayedMultiLineNetwork}
                evaluation={activeMultiLineEval}
                onUpdateNetwork={handleUpdateMultiLineNetwork}
                onOpenDiagram={() => setActiveTab('canvas')}
              />
            ) : !activeMap ? (
              renderNoProjectState('Data Input')
            ) : (
              <VSMWizard
                map={activeMap}
                onAutoSave={(updated) => {
                  handleUpdateMap(updated);
                }}
                onSave={(updated) => {
                  handleUpdateMap(updated);
                  setActiveTab('canvas');
                  showToast('Updated Value Stream parameters');
                }}
                onCancel={() => setActiveTab('canvas')}
              />
            ))}

          {activeTab === 'compare' &&
            (comparisonCurrent && comparisonFuture && hasDistinctFuture ? (
              <ComparisonView
                currentMap={comparisonCurrent}
                futureMap={comparisonFuture}
                onUpdateCurrent={handleUpdateMap}
                onUpdateFuture={handleUpdateMap}
              />
            ) : comparisonCurrent ? (
              <div className="w-full h-full flex items-center justify-center bg-slate-50 p-6">
                <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm space-y-3">
                  <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                    <GitBranch className="w-5 h-5" />
                  </div>
                  <div className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-900 text-white font-mono text-xs font-extrabold tracking-wider">
                    Tracking #{comparisonCurrent.trackingNumber || '---'}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    Future state is not yet built
                  </h3>
                  <p className="text-xs text-slate-500">
                    Before vs. Future comparison requires a linked Future State for &ldquo;{comparisonCurrent.title}&rdquo;.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => handleCloneToFuture(comparisonCurrent)}
                      className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors"
                    >
                      Create Future State Now
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              renderNoProjectState('State Comparison')
            ))}

          {activeTab === 'kaizen' &&
            (workspaceMode === 'service_ssm' ? (
              activeSsmProject ? (
                <SsmWizard
                  project={activeSsmProject}
                  initialStep={6}
                  onUpdateProject={handleUpdateSsmProject}
                  onUploadExcelFile={(file) => handleUploadSsmExcelGuarded(file, true)}
                  onStepChange={(step) => {
                    setSsmWizardStep(step);
                    if (step === 7) setActiveTab('presentation');
                    else if (step <= 5) setActiveTab('wizard');
                  }}
                />
              ) : (
                renderNoProjectState('Service Kaizen Events')
              )
            ) : !activeMap ? (
              renderNoProjectState('Kaizen Events')
            ) : (
              <KaizenTracker
                map={activeMap}
                onUpdateMap={handleUpdateMap}
                onSelectBurstOnMap={() => setActiveTab('canvas')}
              />
            ))}

          {activeTab === 'archive' && (
            <ArchiveLibrary
              workspaceMode={workspaceMode}
              maps={maps}
              activeMapId={activeMapId}
              onSelectMap={handleSelectMap}
              onOpenWizardForMap={handleOpenWizardForMap}
              onCompareMap={handleCompareMap}
              onOpenPresentationForMap={handleOpenPresentationForMap}
              onCloneToFuture={handleCloneToFuture}
              onUploadFutureStateForProject={handleUploadFutureStateForProject}
              onDeleteMap={handleDeleteMap}
              onNewMap={() => setIsNewModalOpen(true)}
              onExportJson={handleExportArchiveJson}
              onImportJson={handleImportArchiveJson}
              onOpenExcelDb={() => setIsExcelDbModalOpen(true)}
              onExportExcel={handleDownloadExcelWorkbook}
              onImportExcel={(file) => handleImportExcelFile(file, 'merge')}
              onDownloadExcelTemplate={handleDownloadExcelTemplate}
              onCreateNewProjectFromExcel={(file) =>
                handleCreateNewProjectFromExcel(file, 'canvas')
              }
              linkedExcelName={
                serverExcelDb.available ? serverExcelDb.relativePath : excelHandle?.name || null
              }
              multiLineNetworks={multiLineNetworks}
              activeProjectKind={activeProjectKind}
              activeMultiLineNetworkId={activeMultiLineNetwork?.id || ''}
              onSelectMultiLineDiagram={(id, stateView) =>
                handleSelectMultiLineNetwork(id, 'canvas', stateView || 'current')
              }
              onOpenMultiLineDataInput={(id) =>
                handleSelectMultiLineNetwork(id, 'wizard', 'current')
              }
              onCreateMultiLineFuture={handleCreateMultiLineFuture}
              onDeleteMultiLineNetwork={handleDeleteMultiLineNetwork}
              ssmProjects={ssmProjects}
              activeSsmProjectId={activeSsmProject?.id || ''}
              onOpenSsmProject={handleSelectSsmProject}
              onDeleteSsmProject={handleDeleteSsmProject}
              onUploadSsmExcel={(file) => handleUploadSsmExcelGuarded(file, false)}
              onOpenReviewModal={(kind, projectId, tab) =>
                handleOpenReviewModal(kind, projectId, tab)
              }
            />
          )}

          {activeTab === 'presentation' &&
            (workspaceMode === 'service_ssm' ? (
              activeSsmProject ? (
                <SsmWizard
                  project={activeSsmProject}
                  initialStep={7}
                  onUpdateProject={handleUpdateSsmProject}
                  onUploadExcelFile={(file) => handleUploadSsmExcelGuarded(file, true)}
                  onStepChange={(step) => {
                    setSsmWizardStep(step);
                    if (step === 6) setActiveTab('canvas');
                    else if (step <= 5) setActiveTab('wizard');
                  }}
                />
              ) : (
                renderNoProjectState('Service Presentation')
              )
            ) : comparisonCurrent ? (
              <VSMPresentationView
                currentMap={comparisonCurrent}
                futureMap={hasDistinctFuture ? comparisonFuture : null}
                hasDistinctFutureMap={hasDistinctFuture}
                onUpdateCurrent={handleUpdateMap}
                onOpenWizard={() => setActiveTab('wizard')}
                onGoToProjects={() => setActiveTab('archive')}
              />
            ) : (
              renderNoProjectState('Presentation')
            ))}

          {activeTab === 'tracker' && (
            <VSMTrackerMatrix
              maps={workspaceMode === 'product_vsm' ? maps : []}
              onUpdateMap={handleUpdateMap}
              onSelectMap={handleSelectMap}
              onOpenWizardForMap={handleOpenWizardForMap}
              onNewMap={() => setIsNewModalOpen(true)}
              ssmProjects={workspaceMode === 'service_ssm' ? ssmProjects : []}
              onUpdateSsmProject={handleUpdateSsmProject}
              onSelectSsmProject={handleSelectSsmProject}
            />
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 10-Day Review Date Email Reminder Popup */}
      <ReviewReminderModal
        isOpen={isReviewReminderOpen && workspaceMode === 'product_vsm'}
        reminders={reviewReminders}
        onClose={handleCloseReviewReminders}
        onUpdateMap={handleUpdateMap}
        onOpenTracker={() => setActiveTab('tracker')}
      />

      {/* Symbol Legend Modal */}
      <SymbolLegendModal isOpen={isLegendOpen} onClose={() => setIsLegendOpen(false)} />

      {/* Local Excel Database & Standalone Setup Modal */}
      <ExcelDatabaseModal
        isOpen={isExcelDbModalOpen}
        onClose={() => setIsExcelDbModalOpen(false)}
        maps={maps}
        serverExcelDb={serverExcelDb}
        linkedFileName={excelHandle?.name || null}
        rememberedFileName={rememberedHandle?.name || null}
        autoSyncExcel={autoSyncExcel}
        onToggleAutoSync={setAutoSyncExcel}
        lastSyncedAt={lastExcelSyncedAt}
        syncError={excelSyncError}
        isSyncing={isExcelSyncing}
        onCreateNewExcelDb={handleCreateNewExcelDb}
        onConnectExistingExcelDb={handleConnectExistingExcelDb}
        onReconnectRememberedDb={handleReconnectRememberedDb}
        onSaveToExcelNow={handleSaveToExcelNow}
        onReloadFromExcel={handleReloadFromExcel}
        onDisconnectExcelDb={handleDisconnectExcelDb}
        onImportExcelFile={handleImportExcelFile}
        onDownloadExcelWorkbook={handleDownloadExcelWorkbook}
        onDownloadExcelTemplate={handleDownloadExcelTemplate}
      />

      {/* Progressive Guided Tour Modal (Single-Line, Multi-Line incl. Connect Existing, and Service VSM) */}
      <GuidedVsmTourModal
        isOpen={isNewModalOpen}
        workspaceMode={workspaceMode}
        existingSingleLineMaps={maps}
        existingTrackingNumbers={allExistingTrackingNumbers}
        onClose={() => {
          setIsNewModalOpen(false);
          setNewModalExcelError(null);
        }}
        onCreateSingleLineManual={handleCreateSingleLineManualTour}
        onCreateMultiLineManual={handleCreateMultiLineManualTour}
        onCreateMultiLineFromExisting={handleCreateMultiLineFromExisting}
        onUploadProductExcel={handleUploadProductVsmExcelGuarded}
        onDownloadProductTemplate={handleDownloadProductVsmTemplateByKind}
        onCreateServiceManual={handleCreateServiceManualTour}
        onUploadServiceExcel={(file) => handleUploadSsmExcelGuarded(file, false)}
        excelError={newModalExcelError}
        onClearExcelError={() => setNewModalExcelError(null)}
      />

      {/* Continuous Review Cycle Promotion & Complete Historical VSM Viewer Modal */}
      <VsmReviewCycleModal
        target={reviewModalState?.target || null}
        initialTab={reviewModalState?.initialTab || 'promote'}
        initialSnapshotId={reviewModalState?.initialSnapshotId || null}
        onClose={() => setReviewModalState(null)}
        onPromoteSingleLine={handlePromoteSingleLineFuture}
        onPromoteMultiLine={handlePromoteMultiLineFuture}
        onPromoteSsm={handlePromoteSsmFuture}
        onBuildFutureFirst={handleBuildFutureFirstFromReview}
      />

      {/* Cross-Template Excel Upload Mismatch Guardrail Modal */}
      <WorkbookMismatchModal
        mismatch={workbookMismatch}
        onClose={() => setWorkbookMismatch(null)}
        onSwitchAndOpen={handleSwitchAndOpenMismatch}
        onDownloadCorrectTemplate={handleDownloadCorrectTemplateForMismatch}
      />
    </div>
  );
}
