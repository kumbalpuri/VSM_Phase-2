import React, { useState, useEffect } from 'react';
import {
  X,
  ArrowLeft,
  ArrowRight,
  Sliders,
  FileSpreadsheet,
  GitBranch,
  Download,
  Upload,
  Check,
  Plus,
  Trash2,
  AlertTriangle,
  Layers,
  Workflow,
  Factory,
  CheckCircle2,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import {
  ConnectionType,
  InterLineFlowMode,
  LineConnection,
  LineType,
  MultiLineNetwork,
  ParallelLeadTimeMode,
  VaRollUpMode,
} from '../types/multiLine';
import { SsmDemandPeriod, SsmPresetId } from '../types/ssm';
import { SSM_INDUSTRY_PRESETS } from '../modules/ssm/presets';
import { downloadSsmExcelTemplate } from '../modules/ssm/excelService';
import { calculateVsmMetrics } from '../utils/vsmMath';
import {
  buildMultiLineNetworkFromSingleLines,
  ExistingLineSelection,
  generateDefaultConnectionsForLines,
  sanitizeLineIdFromMap,
} from '../utils/vsmEvolution';
import { WorkspaceMode } from './WorkspaceSelectorScreen';

export interface SingleLineManualTourParams {
  title: string;
  organization: string;
  productFamily: string;
  author: string;
  dailyDemandUnits: number;
  shiftsPerDay: number;
  hoursPerShift: number;
  customerName: string;
}

export interface MultiLineManualTourParams {
  title: string;
  organization: string;
  productFamily: string;
  dailyDemandUnits: number;
  shiftsPerDay: number;
}

export interface ServiceManualTourParams {
  presetId: SsmPresetId | 'blank';
  title: string;
  organization: string;
  serviceFamily: string;
  workUnitName: string;
  demandVolume: number;
  demandPeriod: SsmDemandPeriod;
  targetSlaHrs: number;
}

interface GuidedVsmTourModalProps {
  isOpen: boolean;
  workspaceMode: WorkspaceMode;
  existingSingleLineMaps: ValueStreamMap[];
  existingTrackingNumbers: string[];
  onClose: () => void;
  // Product VSM callbacks
  onCreateSingleLineManual: (params: SingleLineManualTourParams) => void;
  onCreateMultiLineManual: (params: MultiLineManualTourParams) => void;
  onCreateMultiLineFromExisting: (network: MultiLineNetwork) => void;
  onUploadProductExcel: (
    file: File,
    kind: 'single' | 'multiline',
    launchView: 'canvas' | 'wizard',
    prefill?: { title?: string; organization?: string; productFamily?: string }
  ) => void;
  onDownloadProductTemplate: (
    kind: 'single' | 'multiline' | 'standard_8sheet',
    prefill?: { title?: string; organization?: string; productFamily?: string }
  ) => void;
  // Service VSM callbacks
  onCreateServiceManual: (params: ServiceManualTourParams) => void;
  onUploadServiceExcel: (file: File) => void;
  excelError?: string | null;
  onClearExcelError?: () => void;
}

type ProductLineScope = 'single' | 'multiline' | null;
type ProductInputMethod = 'manual' | 'excel' | 'existing_lines' | null;
type ServiceInputMethod = 'manual' | 'excel' | null;

export const GuidedVsmTourModal: React.FC<GuidedVsmTourModalProps> = ({
  isOpen,
  workspaceMode,
  existingSingleLineMaps,
  existingTrackingNumbers,
  onClose,
  onCreateSingleLineManual,
  onCreateMultiLineManual,
  onCreateMultiLineFromExisting,
  onUploadProductExcel,
  onDownloadProductTemplate,
  onCreateServiceManual,
  onUploadServiceExcel,
  excelError,
  onClearExcelError,
}) => {
  // Progressive tour state
  const [productScope, setProductScope] = useState<ProductLineScope>(null);
  const [productMethod, setProductMethod] = useState<ProductInputMethod>(null);
  const [existingLinesSubStep, setExistingLinesSubStep] = useState<'select' | 'connections'>('select');
  const [serviceMethod, setServiceMethod] = useState<ServiceInputMethod>(null);

  // Single-Line Manual essential fields
  const [slTitle, setSlTitle] = useState('');
  const [slOrg, setSlOrg] = useState('');
  const [slFamily, setSlFamily] = useState('');
  const [slAuthor, setSlAuthor] = useState('Value Stream Lead');
  const [slCustomer, setSlCustomer] = useState('OEM Customer');
  const [slDemand, setSlDemand] = useState(500);
  const [slShifts, setSlShifts] = useState(2);
  const [slHours, setSlHours] = useState(8);

  // Multi-Line Manual essential fields
  const [mlTitle, setMlTitle] = useState('');
  const [mlOrg, setMlOrg] = useState('');
  const [mlFamily, setMlFamily] = useState('');
  const [mlDemand, setMlDemand] = useState(1000);
  const [mlShifts, setMlShifts] = useState(2);

  // Multi-Line from Existing Single-Lines state
  const [composeName, setComposeName] = useState('');
  const [composeFacility, setComposeFacility] = useState('');
  const [selectedMapIds, setSelectedMapIds] = useState<string[]>([]);
  const [lineRoleByMapId, setLineRoleByMapId] = useState<Record<string, LineType>>({});
  const [lineNameByMapId, setLineNameByMapId] = useState<Record<string, string>>({});
  const [connections, setConnections] = useState<LineConnection[]>([]);
  const [vaRollUpMode, setVaRollUpMode] = useState<VaRollUpMode>('sum_all');
  const [parallelLtMode, setParallelLtMode] = useState<ParallelLeadTimeMode>('demand_weighted');
  const [composeError, setComposeError] = useState<string | null>(null);

  // Service VSM Manual essential fields
  const [svcPreset, setSvcPreset] = useState<SsmPresetId | 'blank'>('procurement_p2p');
  const [svcTitle, setSvcTitle] = useState('');
  const [svcOrg, setSvcOrg] = useState('');
  const [svcFamily, setSvcFamily] = useState('');
  const [svcWorkUnit, setSvcWorkUnit] = useState('Requests');
  const [svcDemand, setSvcDemand] = useState(200);
  const [svcPeriod, setSvcPeriod] = useState<SsmDemandPeriod>('week');
  const [svcSlaHrs, setSvcSlaHrs] = useState(24);

  const currentSingleLines = existingSingleLineMaps.filter((m) => m.stateType === 'current');

  useEffect(() => {
    if (!isOpen) return;
    setProductScope(null);
    setProductMethod(null);
    setExistingLinesSubStep('select');
    setServiceMethod(null);
    setComposeError(null);
    onClearExcelError?.();
  }, [isOpen, workspaceMode]);

  if (!isOpen) return null;

  const isProduct = workspaceMode === 'product_vsm';

  // Compute progress step indicators cleanly
  const getStepMeta = (): { stepIndex: number; totalSteps: number; title: string } => {
    if (!isProduct) {
      if (!serviceMethod) return { stepIndex: 1, totalSteps: 2, title: 'Choose Data Input Method' };
      return {
        stepIndex: 2,
        totalSteps: 2,
        title: serviceMethod === 'manual' ? 'Essential Service Stream Setup' : 'Upload Service VSM Excel',
      };
    }

    if (!productScope) {
      return { stepIndex: 1, totalSteps: 3, title: 'Select Production Line Scope' };
    }
    if (!productMethod) {
      return {
        stepIndex: 2,
        totalSteps: productScope === 'multiline' ? 4 : 3,
        title:
          productScope === 'single'
            ? 'Single-Line VSM — Choose Input Method'
            : 'Multi-Line VSM — Choose Input Method',
      };
    }
    if (productMethod === 'existing_lines') {
      return existingLinesSubStep === 'select'
        ? { stepIndex: 3, totalSteps: 4, title: 'Select Existing Single-Line VSMs to Connect' }
        : { stepIndex: 4, totalSteps: 4, title: 'Define Line Connections & Buffers' };
    }
    return {
      stepIndex: 3,
      totalSteps: 3,
      title:
        productMethod === 'manual'
          ? productScope === 'single'
            ? 'Essential Single-Line VSM Setup'
            : 'Essential Multi-Line Network Setup'
          : productScope === 'single'
          ? 'Upload Single-Line Product VSM Excel'
          : 'Upload Multi-Line Product VSM Excel',
    };
  };

  const stepMeta = getStepMeta();

  const handleBack = () => {
    setComposeError(null);
    onClearExcelError?.();
    if (!isProduct) {
      if (serviceMethod) {
        setServiceMethod(null);
      }
      return;
    }
    if (productMethod === 'existing_lines' && existingLinesSubStep === 'connections') {
      setExistingLinesSubStep('select');
      return;
    }
    if (productMethod) {
      setProductMethod(null);
      return;
    }
    if (productScope) {
      setProductScope(null);
    }
  };

  const canGoBack = isProduct ? Boolean(productScope) : Boolean(serviceMethod);

  // Helpers for Multi-Line from Existing Single-Line VSMs
  const toggleSelectExistingMap = (map: ValueStreamMap) => {
    setComposeError(null);
    setSelectedMapIds((prev) => {
      const exists = prev.includes(map.id);
      const next = exists ? prev.filter((id) => id !== map.id) : [...prev, map.id];
      if (!exists) {
        setLineNameByMapId((names) => ({
          ...names,
          [map.id]: names[map.id] || map.title,
        }));
        setLineRoleByMapId((roles) => {
          if (roles[map.id]) return roles;
          // Auto-assign last selected as main_assembly if >= 2, earlier ones as feeder_subassembly
          const defaultType: LineType = next.length === 1 ? 'feeder_subassembly' : 'main_assembly';
          return { ...roles, [map.id]: defaultType };
        });
        if (!composeFacility && map.organization) {
          setComposeFacility(map.organization);
        }
      }
      return next;
    });
  };

  const buildSelectedLineDescriptors = (): ExistingLineSelection[] => {
    return selectedMapIds
      .map((id, idx) => {
        const map = currentSingleLines.find((m) => m.id === id);
        if (!map) return null;
        return {
          map,
          lineId: sanitizeLineIdFromMap(map, idx),
          lineName: (lineNameByMapId[id] || map.title).trim(),
          lineType: lineRoleByMapId[id] || (idx === selectedMapIds.length - 1 ? 'main_assembly' : 'feeder_subassembly'),
        };
      })
      .filter((x): x is ExistingLineSelection => x !== null);
  };

  const handleProceedToConnections = () => {
    if (selectedMapIds.length < 2) {
      setComposeError('Select at least 2 existing Single-Line VSMs to connect into a Multi-Line VSM.');
      return;
    }
    if (!composeName.trim()) {
      const firstTitle = currentSingleLines.find((m) => m.id === selectedMapIds[0])?.title || 'Plant';
      setComposeName(`${firstTitle} Integrated Multi-Line VSM`);
    }
    const descriptors = buildSelectedLineDescriptors();
    const defaults = generateDefaultConnectionsForLines(
      descriptors.map((d) => ({
        lineId: d.lineId,
        lineType: d.lineType,
        dailyDemand: d.map.demand?.dailyDemandUnits,
      }))
    );
    setConnections(defaults);
    setComposeError(null);
    setExistingLinesSubStep('connections');
  };

  const handleAddConnectionRow = () => {
    const descriptors = buildSelectedLineDescriptors();
    const firstId = descriptors[0]?.lineId || 'SUPPLIER';
    const secondId = descriptors[1]?.lineId || 'CUSTOMER';
    setConnections((prev) => [
      ...prev,
      {
        id: `conn-custom-${Date.now().toString(36)}`,
        fromLineId: firstId,
        toLineId: secondId,
        connectionType: 'sequential',
        splitRatioOrBomQty: 1,
        interLineWipUnits: 250,
        interLineFlowMode: 'pull_supermarket',
        transferLeadTimeSec: 900,
      },
    ]);
  };

  const handleUpdateConnection = (id: string, patch: Partial<LineConnection>) => {
    setConnections((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleRemoveConnection = (id: string) => {
    setConnections((prev) => prev.filter((c) => c.id !== id));
  };

  const handleFinishComposeMultiLine = () => {
    const descriptors = buildSelectedLineDescriptors();
    if (descriptors.length < 2) {
      setComposeError('At least 2 lines are required.');
      return;
    }
    if (connections.length === 0) {
      setComposeError('Add at least one connection between your production lines.');
      return;
    }
    const net = buildMultiLineNetworkFromSingleLines({
      name: composeName.trim() || 'Connected Multi-Line VSM',
      facility: composeFacility.trim() || descriptors[0].map.organization || 'Enterprise Operations',
      selectedLines: descriptors,
      connections,
      options: {
        vaRollUpMode,
        parallelLeadTimeMode: parallelLtMode,
        yieldAdjustedDemand: false,
      },
      existingTrackingNumbers,
    });
    onCreateMultiLineFromExisting(net);
  };

  const handleSubmitSingleManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!slTitle.trim()) return;
    onCreateSingleLineManual({
      title: slTitle.trim(),
      organization: slOrg.trim() || 'Enterprise Operations',
      productFamily: slFamily.trim() || 'Core Product Family',
      author: slAuthor.trim() || 'Value Stream Lead',
      customerName: slCustomer.trim() || 'OEM Customer',
      dailyDemandUnits: Math.max(1, Number(slDemand) || 500),
      shiftsPerDay: Math.max(0.5, Number(slShifts) || 2),
      hoursPerShift: Math.max(1, Number(slHours) || 8),
    });
  };

  const handleSubmitMultiManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mlTitle.trim()) return;
    onCreateMultiLineManual({
      title: mlTitle.trim(),
      organization: mlOrg.trim() || 'Enterprise Operations',
      productFamily: mlFamily.trim() || 'Multi-Line Product Family',
      dailyDemandUnits: Math.max(1, Number(mlDemand) || 1000),
      shiftsPerDay: Math.max(0.5, Number(mlShifts) || 2),
    });
  };

  const handleSubmitServiceManual = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateServiceManual({
      presetId: svcPreset,
      title: svcTitle.trim(),
      organization: svcOrg.trim(),
      serviceFamily: svcFamily.trim(),
      workUnitName: svcWorkUnit.trim() || 'Requests',
      demandVolume: Math.max(1, Number(svcDemand) || 200),
      demandPeriod: svcPeriod,
      targetSlaHrs: Math.max(0.5, Number(svcSlaHrs) || 24),
    });
  };

  const selectedDescriptors = buildSelectedLineDescriptors();
  const nodeEndpointOptions = [
    { value: 'SUPPLIER', label: 'SUPPLIER (Raw Material)' },
    ...selectedDescriptors.map((d) => ({ value: d.lineId, label: `${d.lineId} — ${d.lineName}` })),
    { value: 'CUSTOMER', label: 'CUSTOMER (Finished Goods)' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guided-vsm-tour-title"
    >
      <div
        className={`bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-h-[90vh] flex flex-col overflow-hidden ${
          isProduct && productMethod === 'existing_lines' && existingLinesSubStep === 'connections'
            ? 'max-w-5xl'
            : 'max-w-3xl'
        }`}
      >
        {/* Header with Stepper Progress */}
        <div
          className={`px-6 py-4 flex items-center justify-between gap-4 shrink-0 ${
            isProduct ? 'bg-slate-900 text-white' : 'bg-teal-950 text-white'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-mono text-slate-300 flex items-center gap-2">
              <span>{isProduct ? 'Product VSM Guided Tour' : 'Service VSM Guided Tour'}</span>
              <span aria-hidden="true">·</span>
              <span>
                Step {stepMeta.stepIndex} of {stepMeta.totalSteps}
              </span>
            </div>
            <h2 id="guided-vsm-tour-title" className="text-base font-extrabold tracking-tight truncate mt-0.5">
              {stepMeta.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Guided Tour"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Thin Linear Progress Bar */}
        <div className="h-1 bg-slate-100 w-full shrink-0">
          <div
            className={`h-full transition-all duration-200 ${isProduct ? 'bg-blue-600' : 'bg-teal-600'}`}
            style={{ width: `${Math.round((stepMeta.stepIndex / stepMeta.totalSteps) * 100)}%` }}
          />
        </div>

        {/* Body — One Focused Screen at a Time */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* ================================================================ */}
          {/* PRODUCT VSM — STEP 1: SINGLE-LINE vs MULTI-LINE                  */}
          {/* ================================================================ */}
          {isProduct && !productScope && (
            <div className="space-y-5">
              <p className="text-sm text-slate-600">
                Choose the scope of your manufacturing value stream. Once selected, we will guide you through your data input options.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setProductScope('single')}
                  className="text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-blue-500 hover:bg-blue-50/40 transition-all group flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
                      <Factory className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 group-hover:text-blue-700">
                      Single-Line VSM
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Map a single production line end-to-end with supplier deliveries, raw materials, process stations, WIP buffers, customer Takt, and optional mixed-model product mix.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700">
                    <span>Select Single-Line VSM</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setProductScope('multiline')}
                  className="text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-blue-500 hover:bg-blue-50/40 transition-all group flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center">
                      <GitBranch className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 group-hover:text-indigo-700">
                      Multi-Line VSM
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Model multiple interconnected lines (sequential, parallel load-sharing, or converging feeders into main assembly) — or connect your existing Single-Line VSMs directly.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                    <span>Select Multi-Line VSM</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* PRODUCT VSM — STEP 2: DATA INPUT METHOD                          */}
          {/* ================================================================ */}
          {isProduct && productScope && !productMethod && (
            <div className="space-y-5">
              <p className="text-sm text-slate-600">
                {productScope === 'single'
                  ? 'How would you like to provide data for this Single-Line Product VSM?'
                  : 'How would you like to build this Multi-Line Product VSM?'}
              </p>

              <div
                className={`grid grid-cols-1 ${
                  productScope === 'multiline' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                } gap-4`}
              >
                {/* Option 1: Manual */}
                <button
                  type="button"
                  onClick={() => setProductMethod('manual')}
                  className="text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-blue-500 hover:bg-blue-50/40 transition-all group flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
                      <Sliders className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-blue-700">
                      1. Manual Guided Entry
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Enter essential VSM setup parameters here, then complete stations, inventory, and flow in the guided wizard.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-700">
                    <span>Continue Manual</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                {/* Option 2: Upload Excel */}
                <button
                  type="button"
                  onClick={() => setProductMethod('excel')}
                  className="text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-emerald-500 hover:bg-emerald-50/40 transition-all group flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                      <FileSpreadsheet className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-emerald-700">
                      2. Upload via Product VSM Excel
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Download the dedicated {productScope === 'single' ? 'Single-Line' : 'Multi-Line'} Excel template or upload your completed workbook.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <span>Continue with Excel</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                {/* Option 3 (Multi-Line ONLY): Connect Existing Single-Line VSMs */}
                {productScope === 'multiline' && (
                  <button
                    type="button"
                    onClick={() => {
                      setProductMethod('existing_lines');
                      setExistingLinesSubStep('select');
                      setComposeError(null);
                    }}
                    className="text-left p-5 rounded-xl border border-indigo-200 bg-indigo-50/30 hover:border-indigo-500 hover:bg-indigo-50/70 transition-all group flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="w-9 h-9 rounded-lg bg-indigo-100 border border-indigo-200 text-indigo-700 flex items-center justify-center">
                        <Layers className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-indigo-700">
                        3. Connect Existing Single-Line VSMs
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Pick from your {currentSingleLines.length} existing Single-Line VSM{currentSingleLines.length !== 1 ? 's' : ''}, define how the lines connect, and generate the complete Multi-Line VSM instantly.
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700">
                      <span>Select Existing Lines</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* PRODUCT VSM — STEP 3: SINGLE-LINE MANUAL ESSENTIAL SETUP         */}
          {/* ================================================================ */}
          {isProduct && productScope === 'single' && productMethod === 'manual' && (
            <form id="tour-single-manual-form" onSubmit={handleSubmitSingleManual} className="space-y-4">
              <p className="text-xs text-slate-600">
                Enter the mandatory foundation fields for your Single-Line VSM. You will fine-tune process steps, WIP buffers, and suppliers in the next wizard screen.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <label className="block sm:col-span-2">
                  <span className="font-bold text-slate-700">Value Stream Title *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Stator Winding Line 3"
                    value={slTitle}
                    onChange={(e) => setSlTitle(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Plant / Facility *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Powertrain Plant 2"
                    value={slOrg}
                    onChange={(e) => setSlOrg(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Product Family *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., 48V Actuator Assemblies"
                    value={slFamily}
                    onChange={(e) => setSlFamily(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Customer Name</span>
                  <input
                    type="text"
                    value={slCustomer}
                    onChange={(e) => setSlCustomer(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Process Owner / Lead</span>
                  <input
                    type="text"
                    value={slAuthor}
                    onChange={(e) => setSlAuthor(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Daily Customer Demand (units/day) *</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={slDemand}
                    onChange={(e) => setSlDemand(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-bold text-slate-700">Shifts / Day *</span>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      required
                      value={slShifts}
                      onChange={(e) => setSlShifts(Number(e.target.value))}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Hours / Shift *</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      step={0.5}
                      required
                      value={slHours}
                      onChange={(e) => setSlHours(Number(e.target.value))}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                </div>
              </div>
            </form>
          )}

          {/* ================================================================ */}
          {/* PRODUCT VSM — STEP 3: MULTI-LINE MANUAL ESSENTIAL SETUP          */}
          {/* ================================================================ */}
          {isProduct && productScope === 'multiline' && productMethod === 'manual' && (
            <form id="tour-multi-manual-form" onSubmit={handleSubmitMultiManual} className="space-y-4">
              <p className="text-xs text-slate-600">
                Set up the mandatory Multi-Line Network identity and baseline customer demand. You will configure lines, connections, product mix, and stations in the Multi-Line Data Input screen next.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <label className="block sm:col-span-2">
                  <span className="font-bold text-slate-700">Multi-Line Network Name *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Powertrain Integrated Assembly Network"
                    value={mlTitle}
                    onChange={(e) => setMlTitle(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Plant / Facility *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Plant 2 — Electrification"
                    value={mlOrg}
                    onChange={(e) => setMlOrg(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Product Family *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., EGR Modules & Actuators"
                    value={mlFamily}
                    onChange={(e) => setMlFamily(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Customer Daily Demand (units/day) *</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={mlDemand}
                    onChange={(e) => setMlDemand(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Default Shifts / Day *</span>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    required
                    value={mlShifts}
                    onChange={(e) => setMlShifts(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>
              </div>
            </form>
          )}

          {/* ================================================================ */}
          {/* PRODUCT VSM — STEP 3: EXCEL UPLOAD (SINGLE OR MULTI-LINE)        */}
          {/* ================================================================ */}
          {isProduct && productScope && productMethod === 'excel' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="font-bold text-slate-900">
                  Step A — Download the {productScope === 'single' ? 'Single-Line' : 'Multi-Line'} Excel Template
                </div>
                <p className="text-slate-600">
                  {productScope === 'single'
                    ? 'Choose the standard 8-Sheet Product VSM Template (or Mixed-Model Single-Line template) pre-formatted with all required columns.'
                    : 'Download the Multi-Line VSM Mixed-Model template containing Lines, Connections, Product Mix, and Station-by-Product sheets.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {productScope === 'single' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onDownloadProductTemplate('standard_8sheet')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Product_VSM_Template.xlsx (8-Sheet)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadProductTemplate('single')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold"
                      >
                        <Download className="w-3.5 h-3.5 text-blue-600" />
                        <span>Single-Line Mixed-Model (.xlsx)</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onDownloadProductTemplate('multiline')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold"
                    >
                      <Download className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Multi-Line VSM Template (.xlsx)</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="p-5 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-extrabold text-slate-900 text-sm">
                    Step B — Upload Your Filled {productScope === 'single' ? 'Single-Line' : 'Multi-Line'} Workbook
                  </div>
                  <p className="text-slate-600 mt-1">
                    Automatically validates sheet headers and renders your VSM Diagram immediately.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer transition-colors shadow-xs">
                  <Upload className="w-4 h-4" />
                  <span>Select Excel File (.xlsx)</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onUploadProductExcel(file, productScope, 'canvas');
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>

              {excelError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{excelError}</span>
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* PRODUCT VSM — MULTI-LINE FROM EXISTING SINGLE-LINE VSMs (3A)     */}
          {/* ================================================================ */}
          {isProduct &&
            productScope === 'multiline' &&
            productMethod === 'existing_lines' &&
            existingLinesSubStep === 'select' && (
              <div className="space-y-4 text-xs">
                <p className="text-slate-600">
                  Select 2 or more existing Single-Line VSMs to combine into a Multi-Line Network. Assign each line&apos;s role (Feeder, Parallel Sister, or Main Assembly), then configure connections on the next screen.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-bold text-slate-700">New Multi-Line VSM Name *</span>
                    <input
                      type="text"
                      placeholder="e.g., Integrated Actuator + Module Value Stream"
                      value={composeName}
                      onChange={(e) => setComposeName(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Facility / Plant</span>
                    <input
                      type="text"
                      placeholder="e.g., Powertrain Plant 2"
                      value={composeFacility}
                      onChange={(e) => setComposeFacility(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </label>
                </div>

                {currentSingleLines.length < 2 ? (
                  <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-2">
                    <div className="font-bold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>
                        You currently have {currentSingleLines.length} Single-Line VSM{currentSingleLines.length !== 1 ? 's' : ''}.
                      </span>
                    </div>
                    <p className="text-amber-800">
                      Create at least 2 Single-Line VSMs first (or choose Manual / Excel upload) to connect existing lines into a Multi-Line VSM.
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                    {currentSingleLines.map((m) => {
                      const isChecked = selectedMapIds.includes(m.id);
                      const metrics = calculateVsmMetrics(m);
                      return (
                        <div
                          key={m.id}
                          className={`p-3.5 transition-colors ${
                            isChecked ? 'bg-indigo-50/50' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-[220px]">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectExistingMap(m)}
                                className="mt-0.5 w-4 h-4 accent-indigo-600 rounded"
                              />
                              <div className="min-w-0">
                                <div className="font-extrabold text-slate-900">
                                  <span className="font-mono text-slate-500 mr-1.5">
                                    #{m.trackingNumber || '---'}
                                  </span>
                                  {m.title}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {m.organization} · {m.processes.length} Stations ·{' '}
                                  {m.demand.dailyDemandUnits.toLocaleString()}/day · Takt{' '}
                                  {metrics.taktTimeSeconds}s · LT {metrics.leadTimeDays}d
                                </div>
                              </div>
                            </label>

                            {isChecked && (
                              <div className="flex items-center gap-2">
                                <select
                                  aria-label={`Line role for ${m.title}`}
                                  value={lineRoleByMapId[m.id] || 'feeder_subassembly'}
                                  onChange={(e) =>
                                    setLineRoleByMapId((prev) => ({
                                      ...prev,
                                      [m.id]: e.target.value as LineType,
                                    }))
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-slate-800"
                                >
                                  <option value="feeder_subassembly">Feeder / Sub-Assembly</option>
                                  <option value="parallel_sister">Parallel Sister Line</option>
                                  <option value="main_assembly">Main Assembly Line</option>
                                </select>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {composeError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{composeError}</span>
                  </div>
                )}
              </div>
            )}

          {/* ================================================================ */}
          {/* PRODUCT VSM — MULTI-LINE FROM EXISTING SINGLE-LINES (3B: EDGES)  */}
          {/* ================================================================ */}
          {isProduct &&
            productScope === 'multiline' &&
            productMethod === 'existing_lines' &&
            existingLinesSubStep === 'connections' && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-slate-600">
                    Review or customize how your {selectedDescriptors.length} lines connect (flow topology, BOM/split ratio, inter-line WIP buffer, and transfer time).
                  </p>
                  <button
                    type="button"
                    onClick={handleAddConnectionRow}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold hover:bg-indigo-100"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Connection</span>
                  </button>
                </div>

                {/* Connection Table */}
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                        <th className="py-2 px-2.5">From</th>
                        <th className="py-2 px-2.5">To</th>
                        <th className="py-2 px-2.5">Connection Type</th>
                        <th className="py-2 px-2 text-right">BOM / Split</th>
                        <th className="py-2 px-2 text-right">WIP (u)</th>
                        <th className="py-2 px-2">Flow Mode</th>
                        <th className="py-2 px-2 text-right">Transit (s)</th>
                        <th className="py-2 px-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {connections.map((conn) => (
                        <tr key={conn.id} className="bg-white">
                          <td className="py-2 px-2">
                            <select
                              value={conn.fromLineId}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, { fromLineId: e.target.value })
                              }
                              className="w-36 px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                            >
                              {nodeEndpointOptions
                                .filter((o) => o.value !== 'CUSTOMER')
                                .map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={conn.toLineId}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, { toLineId: e.target.value })
                              }
                              className="w-36 px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                            >
                              {nodeEndpointOptions
                                .filter((o) => o.value !== 'SUPPLIER')
                                .map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={conn.connectionType}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, {
                                  connectionType: e.target.value as ConnectionType,
                                })
                              }
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                            >
                              <option value="sequential">Sequential</option>
                              <option value="converging_merge">Converging Merge</option>
                              <option value="parallel_split">Parallel Split</option>
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              step="0.1"
                              min={0.05}
                              value={conn.splitRatioOrBomQty}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, {
                                  splitRatioOrBomQty: Number(e.target.value) || 1,
                                })
                              }
                              className="w-16 px-1.5 py-1 rounded border border-slate-300 text-right font-mono text-[11px]"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              value={conn.interLineWipUnits}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, {
                                  interLineWipUnits: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-1.5 py-1 rounded border border-slate-300 text-right font-mono text-[11px]"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={conn.interLineFlowMode}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, {
                                  interLineFlowMode: e.target.value as InterLineFlowMode,
                                })
                              }
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                            >
                              <option value="pull_supermarket">Pull Supermarket</option>
                              <option value="fifo">FIFO Lane</option>
                              <option value="push">Push</option>
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              step={60}
                              value={conn.transferLeadTimeSec}
                              onChange={(e) =>
                                handleUpdateConnection(conn.id, {
                                  transferLeadTimeSec: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-1.5 py-1 rounded border border-slate-300 text-right font-mono text-[11px]"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveConnection(conn.id)}
                              aria-label="Remove connection"
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Essential Roll-Up Parameters */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="block">
                    <span className="font-bold text-slate-700">Value-Added Roll-Up Mode</span>
                    <select
                      value={vaRollUpMode}
                      onChange={(e) => setVaRollUpMode(e.target.value as VaRollUpMode)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="sum_all">Sum All Lines (Total Work Content)</option>
                      <option value="critical_path">Critical Path Only</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-700">Parallel Lead Time Roll-Up</span>
                    <select
                      value={parallelLtMode}
                      onChange={(e) => setParallelLtMode(e.target.value as ParallelLeadTimeMode)}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="demand_weighted">Demand-Weighted Average</option>
                      <option value="critical_path">Worst-Case Critical Path (Max)</option>
                    </select>
                  </label>
                </div>

                {composeError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{composeError}</span>
                  </div>
                )}
              </div>
            )}

          {/* ================================================================ */}
          {/* SERVICE VSM — STEP 1: MANUAL vs EXCEL UPLOAD                     */}
          {/* ================================================================ */}
          {!isProduct && !serviceMethod && (
            <div className="space-y-5">
              <p className="text-sm text-slate-600">
                How would you like to provide data for your new Service VSM? Choose an option to proceed to the next screen.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setServiceMethod('manual')}
                  className="text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-teal-600 hover:bg-teal-50/40 transition-all group flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
                      <Workflow className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 group-hover:text-teal-700">
                      1. Manual Guided Entry
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Pick from 6 industry blueprints (Procurement, IT, HR, Finance, Support, Maintenance) or start blank, enter essential demand &amp; SLA details, and build your swimlane map.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700">
                    <span>Continue Manual</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setServiceMethod('excel')}
                  className="text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-teal-600 hover:bg-teal-50/40 transition-all group flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 group-hover:text-emerald-700">
                      2. Upload via Service VSM Excel
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Download the Universal 8-Sheet Service VSM Excel Template (.xlsx) or upload a completed file to generate the Swimlane Map instantly.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                    <span>Continue with Excel</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* SERVICE VSM — STEP 2A: MANUAL ESSENTIAL SETUP                    */}
          {/* ================================================================ */}
          {!isProduct && serviceMethod === 'manual' && (
            <form id="tour-service-manual-form" onSubmit={handleSubmitServiceManual} className="space-y-4 text-xs">
              <div>
                <div className="font-bold text-slate-700 mb-2">
                  Choose a Starting Blueprint (or Blank Service Stream)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {SSM_INDUSTRY_PRESETS.map((preset) => {
                    const active = svcPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSvcPreset(preset.id)}
                        className={`p-2.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'border-teal-600 bg-teal-50 text-teal-950'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="font-bold truncate flex items-center justify-between gap-1">
                          <span>{preset.name}</span>
                          {active && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {preset.domain}
                        </div>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSvcPreset('blank')}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      svcPreset === 'blank'
                        ? 'border-teal-600 bg-teal-50 text-teal-950'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between gap-1">
                      <span>Blank Service Stream</span>
                      {svcPreset === 'blank' && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Build from scratch</div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <label className="block sm:col-span-2">
                  <span className="font-bold text-slate-700">
                    Service Stream Title {svcPreset === 'blank' ? '*' : '(optional override)'}
                  </span>
                  <input
                    type="text"
                    required={svcPreset === 'blank'}
                    placeholder="e.g., Global IT Incident Resolution"
                    value={svcTitle}
                    onChange={(e) => setSvcTitle(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Organization / Business Unit</span>
                  <input
                    type="text"
                    placeholder="e.g., Global Shared Services"
                    value={svcOrg}
                    onChange={(e) => setSvcOrg(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700">Department / Service Family</span>
                  <input
                    type="text"
                    placeholder="e.g., IT Operations, Procurement"
                    value={svcFamily}
                    onChange={(e) => setSvcFamily(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>

                {svcPreset === 'blank' && (
                  <>
                    <label className="block">
                      <span className="font-bold text-slate-700">Work Unit Name *</span>
                      <input
                        type="text"
                        required
                        value={svcWorkUnit}
                        onChange={(e) => setSvcWorkUnit(e.target.value)}
                        placeholder="e.g., Tickets, Purchase Orders, Invoices"
                        className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="font-bold text-slate-700">Demand</span>
                        <input
                          type="number"
                          min={1}
                          value={svcDemand}
                          onChange={(e) => setSvcDemand(Number(e.target.value))}
                          className="mt-1 w-full px-2 py-2 rounded-lg border border-slate-300 font-mono"
                        />
                      </label>
                      <label className="block">
                        <span className="font-bold text-slate-700">Per</span>
                        <select
                          value={svcPeriod}
                          onChange={(e) => setSvcPeriod(e.target.value as SsmDemandPeriod)}
                          className="mt-1 w-full px-2 py-2 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="day">Day</option>
                          <option value="week">Week</option>
                          <option value="month">Month</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="font-bold text-slate-700">SLA (hrs)</span>
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={svcSlaHrs}
                          onChange={(e) => setSvcSlaHrs(Number(e.target.value))}
                          className="mt-1 w-full px-2 py-2 rounded-lg border border-slate-300 font-mono"
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>
            </form>
          )}

          {/* ================================================================ */}
          {/* SERVICE VSM — STEP 2B: EXCEL UPLOAD                              */}
          {/* ================================================================ */}
          {!isProduct && serviceMethod === 'excel' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-xl bg-teal-50/50 border border-teal-200 space-y-3">
                <div className="font-bold text-teal-950">
                  Step A — Download the Universal 8-Sheet Service VSM Template
                </div>
                <p className="text-teal-900/80">
                  Includes Service Profile &amp; Demand, Roles &amp; Capacity, Information Systems, Service Steps, Handoffs &amp; Loops, Kaizen Log, 22-column Project Charter, and CFT Team.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadSsmExcelTemplate('sample')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-teal-300 hover:bg-teal-50 text-teal-900 font-bold"
                  >
                    <Download className="w-3.5 h-3.5 text-teal-700" />
                    <span>Template with Sample Data (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadSsmExcelTemplate('blank')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-600" />
                    <span>Blank Template (.xlsx)</span>
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-xl border-2 border-dashed border-teal-300 bg-white text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-extrabold text-slate-900 text-sm">
                    Step B — Upload Your Filled Service VSM Workbook
                  </div>
                  <p className="text-slate-600 mt-1">
                    Automatically validates all 8 sheets and opens your interactive Swimlane Map.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold cursor-pointer transition-colors shadow-xs">
                  <Upload className="w-4 h-4" />
                  <span>Select Service VSM Excel (.xlsx)</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onUploadServiceExcel(file);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>

              {excelError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{excelError}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clean Sticky Footer Controls */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            {canGoBack ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-slate-600 hover:bg-slate-200/70 text-xs font-semibold transition-colors"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isProduct && productScope === 'single' && productMethod === 'manual' && (
              <button
                type="submit"
                form="tour-single-manual-form"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs"
              >
                <span>Create &amp; Open Guided Data Wizard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {isProduct && productScope === 'multiline' && productMethod === 'manual' && (
              <button
                type="submit"
                form="tour-multi-manual-form"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs"
              >
                <span>Create &amp; Open Multi-Line Wizard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {isProduct &&
              productScope === 'multiline' &&
              productMethod === 'existing_lines' &&
              existingLinesSubStep === 'select' && (
                <button
                  type="button"
                  onClick={handleProceedToConnections}
                  disabled={selectedMapIds.length < 2}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold shadow-xs"
                >
                  <span>Next: Configure Connections ({selectedMapIds.length} Selected)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

            {isProduct &&
              productScope === 'multiline' &&
              productMethod === 'existing_lines' &&
              existingLinesSubStep === 'connections' && (
                <button
                  type="button"
                  onClick={handleFinishComposeMultiLine}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Build Multi-Line VSM</span>
                </button>
              )}

            {!isProduct && serviceMethod === 'manual' && (
              <button
                type="submit"
                form="tour-service-manual-form"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs"
              >
                <span>Create &amp; Open Service VSM Wizard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
