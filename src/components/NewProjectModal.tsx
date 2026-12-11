import React, { useState } from 'react';
import {
  X,
  Factory,
  Workflow,
  FileSpreadsheet,
  Download,
  Upload,
  Sliders,
  GitBranch,
  AlertTriangle,
  ArrowLeft,
  Sparkles,
  Plus,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { ProjectType, SsmPresetId } from '../types/ssm';
import { SSM_INDUSTRY_PRESETS } from '../modules/ssm/presets';
import {
  downloadSsmExcelTemplate,
  WorkbookDetectionResult,
} from '../modules/ssm/excelService';

export interface WorkbookMismatchState {
  file: File;
  expectedType: ProjectType;
  detectedType: WorkbookDetectionResult['detectedType'];
  sheetNames: string[];
}

interface WorkbookMismatchModalProps {
  mismatch: WorkbookMismatchState | null;
  onClose: () => void;
  onSwitchAndOpen: (mismatch: WorkbookMismatchState) => void;
  onDownloadCorrectTemplate: (expectedType: ProjectType) => void;
}

export const WorkbookMismatchModal: React.FC<WorkbookMismatchModalProps> = ({
  mismatch,
  onClose,
  onSwitchAndOpen,
  onDownloadCorrectTemplate,
}) => {
  if (!mismatch) return null;

  const detectedLabel =
    mismatch.detectedType === 'service_ssm'
      ? 'Service SSM'
      : mismatch.detectedType === 'multiline_vsm'
      ? 'Multi-Line Product VSM'
      : mismatch.detectedType === 'product_vsm'
      ? 'Product VSM'
      : 'Unrecognized';

  const expectedLabel =
    mismatch.expectedType === 'service_ssm' ? 'Service SSM' : 'Product VSM';

  const canSwitch =
    mismatch.detectedType === 'service_ssm' ||
    mismatch.detectedType === 'product_vsm' ||
    mismatch.detectedType === 'multiline_vsm';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workbook-mismatch-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="workbook-mismatch-title"
                className="text-sm font-extrabold text-slate-900"
              >
                Excel Template Type Mismatch Detected
              </h3>
              <p className="text-xs text-amber-900 mt-0.5">
                File: <span className="font-mono font-bold">{mismatch.file.name}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close template mismatch warning"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-amber-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-700">
          <p className="leading-relaxed">
            This file uses the{' '}
            <strong className="text-slate-900">{detectedLabel}</strong> template, but your
            current selection is{' '}
            <strong className="text-slate-900">{expectedLabel}</strong>.
          </p>

          {mismatch.sheetNames.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Detected Worksheets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {mismatch.sheetNames.map((name) => (
                  <span
                    key={name}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] text-slate-700"
                  >
                    {name}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                onDownloadCorrectTemplate(mismatch.expectedType);
                onClose();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Cancel &amp; Download Correct Template</span>
            </button>

            {canSwitch && (
              <button
                type="button"
                onClick={() => onSwitchAndOpen(mismatch)}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-white font-bold shadow-xs transition-colors ${
                  mismatch.detectedType === 'service_ssm'
                    ? 'bg-teal-600 hover:bg-teal-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                <span>Switch &amp; Open as {detectedLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  // Product VSM callbacks
  onCreateSingleLineManual: (params: {
    title: string;
    organization: string;
    productFamily: string;
  }) => void;
  onCreateMultiLineManual: (params: {
    title: string;
    organization: string;
    productFamily: string;
  }) => void;
  onUploadProductVsmExcel: (
    file: File,
    kind: 'single' | 'multiline',
    launchView: 'canvas' | 'wizard',
    prefill: { title: string; organization: string; productFamily: string }
  ) => Promise<void>;
  onDownloadProductVsmTemplate: (
    kind: 'single' | 'multiline' | 'standard_8sheet',
    prefill: { title?: string; organization?: string; productFamily?: string }
  ) => void;
  // Service SSM callbacks
  onCreateSsmBlank: (params: {
    title: string;
    organization: string;
    serviceFamily: string;
  }) => void;
  onCreateSsmFromPreset: (presetId: SsmPresetId) => void;
  onUploadSsmExcel: (file: File) => Promise<void>;
  excelError?: string | null;
  onClearExcelError?: () => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  onClose,
  onCreateSingleLineManual,
  onCreateMultiLineManual,
  onUploadProductVsmExcel,
  onDownloadProductVsmTemplate,
  onCreateSsmBlank,
  onCreateSsmFromPreset,
  onUploadSsmExcel,
  excelError = null,
  onClearExcelError,
}) => {
  const [selectedMode, setSelectedMode] = useState<ProjectType | null>(null);

  // Product VSM sub-state
  const [vsmKind, setVsmKind] = useState<'single' | 'multiline'>('single');
  const [vsmTab, setVsmTab] = useState<'excel' | 'manual'>('excel');
  const [vsmLaunchView, setVsmLaunchView] = useState<'canvas' | 'wizard'>('canvas');
  const [vsmTitle, setVsmTitle] = useState('');
  const [vsmOrg, setVsmOrg] = useState('');
  const [vsmFamily, setVsmFamily] = useState('');
  const [isDraggingVsm, setIsDraggingVsm] = useState(false);

  // Service SSM sub-state
  const [ssmTab, setSsmTab] = useState<'presets' | 'excel' | 'blank'>('presets');
  const [ssmTitle, setSsmTitle] = useState('');
  const [ssmOrg, setSsmOrg] = useState('');
  const [ssmFamily, setSsmFamily] = useState('');
  const [isDraggingSsm, setIsDraggingSsm] = useState(false);

  if (!isOpen) return null;

  const handleClose = () => {
    setSelectedMode(null);
    onClearExcelError?.();
    onClose();
  };

  const handleVsmManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vsmTitle.trim()) return;
    if (vsmKind === 'multiline') {
      onCreateMultiLineManual({
        title: vsmTitle.trim(),
        organization: vsmOrg.trim(),
        productFamily: vsmFamily.trim(),
      });
    } else {
      onCreateSingleLineManual({
        title: vsmTitle.trim(),
        organization: vsmOrg.trim(),
        productFamily: vsmFamily.trim(),
      });
    }
    setVsmTitle('');
    setVsmOrg('');
    setVsmFamily('');
    setSelectedMode(null);
  };

  const handleSsmBlankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateSsmBlank({
      title: ssmTitle.trim() || 'New Service Stream Map',
      organization: ssmOrg.trim() || 'Enterprise Operations',
      serviceFamily: ssmFamily.trim() || 'Service Operations',
    });
    setSsmTitle('');
    setSsmOrg('');
    setSsmFamily('');
    setSelectedMode(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5">
            {selectedMode && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMode(null);
                  onClearExcelError?.();
                }}
                aria-label="Back to project type selector"
                className="mt-0.5 p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2
                id="new-project-modal-title"
                className="text-base font-extrabold text-slate-900 tracking-tight"
              >
                {selectedMode === null
                  ? 'Create New Value Stream Project'
                  : selectedMode === 'product_vsm'
                  ? 'New Product VSM (Manufacturing & Production)'
                  : 'New Service SSM (Transactional, Office & Any Service)'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedMode === null
                  ? 'Select whether you are mapping a physical manufacturing line or a transactional / office service stream.'
                  : selectedMode === 'product_vsm'
                  ? 'Single-Line & Multi-Line production mapping with Product_VSM_Template.xlsx.'
                  : '7-Step Guided Service Stream Mapping Wizard with Universal_Service_SSM_Template.xlsx.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close new project modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {/* STAGE 1: 2-Card Project Type Selector */}
          {selectedMode === null && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Card 1: Product VSM */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMode('product_vsm');
                    onClearExcelError?.();
                  }}
                  className="group text-left p-5 rounded-2xl border-2 border-slate-200 hover:border-blue-600 bg-white hover:bg-blue-50/40 transition-all flex flex-col justify-between gap-4 shadow-2xs"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-11 h-11 rounded-xl bg-blue-900 text-white flex items-center justify-center shadow-xs">
                        <Factory className="w-5 h-5" />
                      </div>
                      <span className="px-2.5 py-1 rounded-md bg-blue-100 text-blue-900 text-[10px] font-extrabold uppercase tracking-wider">
                        Manufacturing · 8-Sheet VSM Template
                      </span>
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-blue-700 transition-colors">
                        Product VSM (Manufacturing &amp; Production)
                      </h3>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Map physical production lines, cycle times, changeovers, OEE/Uptime,
                        WIP inventories, suppliers, and customer takt. Supports Single-Line
                        and Multi-Line Mixed-Model lines.
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-blue-700">
                    <span>Launch Product VSM Setup</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>

                {/* Card 2: Service SSM */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMode('service_ssm');
                    onClearExcelError?.();
                  }}
                  className="group text-left p-5 rounded-2xl border-2 border-slate-200 hover:border-teal-600 bg-white hover:bg-teal-50/40 transition-all flex flex-col justify-between gap-4 shadow-2xs"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-11 h-11 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-xs">
                        <Workflow className="w-5 h-5" />
                      </div>
                      <span className="px-2.5 py-1 rounded-md bg-teal-100 text-teal-900 text-[10px] font-extrabold uppercase tracking-wider">
                        Universal Service · 8-Sheet SSM Template
                      </span>
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-teal-700 transition-colors">
                        Service SSM (Transactional, Office &amp; Any Service)
                      </h3>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Map any service workflow (IT, Procurement, HR, Finance, Healthcare,
                        Support, Maintenance) using swimlanes, wait vs. touch time, %C&amp;A,
                        handoffs, rework loops, and SLAs.
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-teal-700">
                    <span>Launch 7-Step Service SSM Wizard</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-[11px] text-slate-600 flex items-center justify-between gap-3 flex-wrap">
                <span>
                  Both project types share unified <strong>Project Charter</strong>,{' '}
                  <strong>CFT Team</strong>, and <strong>Master Governance Tracker (C / F / A)</strong>{' '}
                  with strictly separated Excel templates and smart mismatch protection.
                </span>
              </div>
            </div>
          )}

          {/* STAGE 2A: PRODUCT VSM SETUP (Preserving Single-Line & Multi-Line + 8-Sheet Template) */}
          {selectedMode === 'product_vsm' && (
            <div className="space-y-4 text-xs">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Production Topology
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setVsmKind('single');
                      onClearExcelError?.();
                    }}
                    className={`text-left p-3 rounded-xl border-2 transition-all ${
                      vsmKind === 'single'
                        ? 'border-blue-600 bg-blue-50/70 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900">Single-Line Product VSM</span>
                      {vsmKind === 'single' && (
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">
                      One production line with stations, WIP, Kaizen &amp; optional Mixed-Model mix.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setVsmKind('multiline');
                      onClearExcelError?.();
                    }}
                    className={`text-left p-3 rounded-xl border-2 transition-all ${
                      vsmKind === 'multiline'
                        ? 'border-blue-600 bg-blue-50/70 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900 flex items-center gap-1">
                        <GitBranch className="w-3.5 h-3.5 text-blue-600" />
                        <span>Multi-Line Product VSM</span>
                      </span>
                      {vsmKind === 'multiline' && (
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">
                      Interconnected lines (Sequential, Parallel, Converging) with Macro &amp; Station Drill-Down.
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setVsmTab('excel');
                    onClearExcelError?.();
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg font-bold transition-all ${
                    vsmTab === 'excel'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Upload via Product VSM Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVsmTab('manual');
                    onClearExcelError?.();
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg font-bold transition-all ${
                    vsmTab === 'manual'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Manual Data Input Setup</span>
                </button>
              </div>

              {vsmTab === 'excel' ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-2.5">
                    <div>
                      <span className="inline-block px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-blue-100 text-blue-900 rounded-md mb-1">
                        Step 1 · Download Product VSM Template
                      </span>
                      <h4 className="font-bold text-slate-900">
                        {vsmKind === 'multiline'
                          ? 'Multi-Line Mixed-Model VSM Template (.xlsx)'
                          : 'Product_VSM_Template.xlsx (8-Sheet Manufacturing Schema)'}
                      </h4>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {vsmKind === 'multiline'
                          ? 'Includes Lines, Line_Connections, Product_Mix (P1..Pn), and Station_Inputs.'
                          : 'Includes Customer_Demand, Process_Steps, Vendors, Raw_Materials, Outbound_Shipping, Information_Flow, Project_Charter, and CFT_Team.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {vsmKind === 'single' ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onDownloadProductVsmTemplate('standard_8sheet', {
                                title: vsmTitle || undefined,
                                organization: vsmOrg || undefined,
                                productFamily: vsmFamily || undefined,
                              })
                            }
                            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white hover:bg-blue-50 text-blue-900 border border-blue-300 font-bold transition-colors shadow-2xs"
                          >
                            <Download className="w-4 h-4 text-blue-600" />
                            <span>Download Product_VSM_Template.xlsx</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onDownloadProductVsmTemplate('single', {
                                title: vsmTitle || undefined,
                                organization: vsmOrg || undefined,
                                productFamily: vsmFamily || undefined,
                              })
                            }
                            className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold transition-colors"
                          >
                            Mixed-Model Template
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onDownloadProductVsmTemplate('multiline', {
                              title: vsmTitle || undefined,
                              organization: vsmOrg || undefined,
                            })
                          }
                          className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white hover:bg-blue-50 text-blue-900 border border-blue-300 font-bold transition-colors shadow-2xs"
                        >
                          <Download className="w-4 h-4 text-blue-600" />
                          <span>Download Multi-Line VSM Template (.xlsx)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingVsm(true);
                    }}
                    onDragLeave={() => setIsDraggingVsm(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingVsm(false);
                      if (e.dataTransfer.files?.[0]) {
                        onUploadProductVsmExcel(
                          e.dataTransfer.files[0],
                          vsmKind,
                          vsmLaunchView,
                          { title: vsmTitle, organization: vsmOrg, productFamily: vsmFamily }
                        );
                      }
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 text-center transition-all ${
                      isDraggingVsm
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-slate-300 hover:border-blue-400 bg-slate-50/70'
                    }`}
                  >
                    <FileSpreadsheet className="w-8 h-8 text-blue-600 mx-auto mb-2" />
                    <p className="font-bold text-slate-900 mb-1">
                      Upload filled {vsmKind === 'multiline' ? 'Multi-Line' : 'Product VSM'} Excel (.xlsx)
                    </p>
                    <p className="text-[11px] text-slate-500 mb-3">
                      Sheets are validated automatically before import to prevent template mismatches.
                    </p>

                    <div className="flex items-center justify-center gap-2 mb-3">
                      <span className="text-[11px] font-semibold text-slate-600">Open in:</span>
                      <button
                        type="button"
                        onClick={() => setVsmLaunchView('canvas')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          vsmLaunchView === 'canvas'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        VSM Diagram
                      </button>
                      <button
                        type="button"
                        onClick={() => setVsmLaunchView('wizard')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          vsmLaunchView === 'wizard'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        Data Input
                      </button>
                    </div>

                    <label className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer transition-colors shadow-xs">
                      <Upload className="w-4 h-4" />
                      <span>Select Product VSM Excel (.xlsx)</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) {
                            onUploadProductVsmExcel(
                              e.target.files[0],
                              vsmKind,
                              vsmLaunchView,
                              { title: vsmTitle, organization: vsmOrg, productFamily: vsmFamily }
                            );
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>

                  {excelError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">Could not import Excel file</div>
                        <div className="text-[11px] mt-0.5">{excelError}</div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleVsmManualSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Value Stream Title
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={
                        vsmKind === 'multiline'
                          ? 'e.g., Powertrain Plant — Feeder & Main Assembly Network'
                          : 'e.g., EV Battery Module Assembly Line'
                      }
                      value={vsmTitle}
                      onChange={(e) => setVsmTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 font-semibold mb-1">
                        Organization / Facility
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., Gigafactory North"
                        value={vsmOrg}
                        onChange={(e) => setVsmOrg(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 font-semibold mb-1">
                        Product Family
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., 800V Lithium Pack Series"
                        value={vsmFamily}
                        onChange={(e) => setVsmFamily(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs"
                    >
                      Create {vsmKind === 'multiline' ? 'Multi-Line' : 'Single-Line'} Product VSM
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* STAGE 2B: SERVICE SSM SETUP (6 Industry Presets + Universal 8-Sheet Template + Blank) */}
          {selectedMode === 'service_ssm' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setSsmTab('presets');
                    onClearExcelError?.();
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg font-bold transition-all ${
                    ssmTab === 'presets'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>6 Industry Presets</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSsmTab('excel');
                    onClearExcelError?.();
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg font-bold transition-all ${
                    ssmTab === 'excel'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Upload SSM Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSsmTab('blank');
                    onClearExcelError?.();
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg font-bold transition-all ${
                    ssmTab === 'blank'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Start from Blank</span>
                </button>
              </div>

              {ssmTab === 'presets' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-slate-600">
                      Pick a realistic starter workflow — pre-populated with roles, systems, wait/touch times, %C&amp;A, handoffs, and rework loops.
                    </p>
                    <button
                      type="button"
                      onClick={() => downloadSsmExcelTemplate('sample')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-bold"
                    >
                      <Download className="w-3.5 h-3.5 text-teal-700" />
                      <span>Download Universal_Service_SSM_Template.xlsx</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {SSM_INDUSTRY_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onCreateSsmFromPreset(preset.id);
                          setSelectedMode(null);
                        }}
                        className="group text-left p-3.5 rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 transition-all space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-900 text-[10px] font-bold uppercase tracking-wider">
                            {preset.domain}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500 font-mono">
                            {preset.workUnit}
                          </span>
                        </div>
                        <div className="font-extrabold text-slate-900 group-hover:text-teal-800">
                          {preset.name}
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          {preset.description}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {ssmTab === 'excel' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 space-y-2.5">
                    <div>
                      <span className="inline-block px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-teal-100 text-teal-900 rounded-md mb-1">
                        Step 1 · Download 8-Sheet Service SSM Template
                      </span>
                      <h4 className="font-bold text-slate-900">
                        Universal_Service_SSM_Template.xlsx
                      </h4>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Contains Service_Profile_Demand, Roles_Swimlanes, Service_Steps, Handoffs_Routing, Information_Systems, Waste_Kaizen_Log, Project_Charter (22 cols), and CFT_Team.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadSsmExcelTemplate('sample')}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white hover:bg-teal-50 text-teal-900 border border-teal-300 font-bold transition-colors shadow-2xs"
                    >
                      <Download className="w-4 h-4 text-teal-700" />
                      <span>Download Universal_Service_SSM_Template.xlsx</span>
                    </button>
                  </div>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingSsm(true);
                    }}
                    onDragLeave={() => setIsDraggingSsm(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingSsm(false);
                      if (e.dataTransfer.files?.[0]) {
                        onUploadSsmExcel(e.dataTransfer.files[0]);
                      }
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 text-center transition-all ${
                      isDraggingSsm
                        ? 'border-teal-500 bg-teal-50'
                        : 'border-slate-300 hover:border-teal-400 bg-slate-50/70'
                    }`}
                  >
                    <FileSpreadsheet className="w-8 h-8 text-teal-600 mx-auto mb-2" />
                    <p className="font-bold text-slate-900 mb-1">
                      Drag &amp; drop filled Service SSM Excel (.xlsx) here
                    </p>
                    <p className="text-[11px] text-slate-500 mb-3">
                      Automatically validates required sheets, Role/System foreign keys, and conditional branch splits.
                    </p>
                    <label className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer transition-colors shadow-xs">
                      <Upload className="w-4 h-4" />
                      <span>Select Service SSM Excel (.xlsx)</span>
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
                  </div>

                  {excelError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">Could not import Service SSM Excel</div>
                        <div className="text-[11px] mt-0.5">{excelError}</div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {ssmTab === 'blank' && (
                <form onSubmit={handleSsmBlankSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Service Process Name
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g., Vendor Onboarding & Contract Approval"
                      value={ssmTitle}
                      onChange={(e) => setSsmTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 font-semibold mb-1">
                        Organization / Site
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., Global Shared Services"
                        value={ssmOrg}
                        onChange={(e) => setSsmOrg(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 font-semibold mb-1">
                        Service Family / Department
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., Procurement, IT, HR, Finance"
                        value={ssmFamily}
                        onChange={(e) => setSsmFamily(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-xl shadow-xs"
                    >
                      Create Blank Service SSM &amp; Open Wizard
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
