import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  TrendingDown,
  Building2,
  Package,
  Truck,
  Users,
  ClipboardList,
  FileSpreadsheet,
  Download,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import {
  ValueStreamMap,
  ProcessStep,
  InventoryBuffer,
  FlowType,
  VendorItem,
  RawMaterialItem,
  CftTeamMember,
  ProjectCharter,
  VsmGovernanceTracking,
  VsmStageStatus,
  TRACKER_CFT_DEPARTMENTS,
} from '../types/vsm';
import {
  addMonthsToIsoDate,
  calculateVsmMetrics,
  DEFAULT_REVIEW_INTERVAL_MONTHS,
  deriveProjectStageStatuses,
  getNormalizedProjectCharter,
  getNormalizedSupplyChain,
  getNormalizedTracking,
  inferCftInvolvementFromCharter,
  syncSupplierSummary,
} from '../utils/vsmMath';
import {
  WizardStepNumber,
  downloadExcelTemplate,
  downloadSingleProjectExcel,
  downloadWizardStepTemplate,
  readMapsFromExcelFile,
  readWizardStepFromExcelFile,
} from '../services/excelDatabase';
import { SingleLineProductMixPanel } from './SingleLineProductMixPanel';
import {
  downloadSingleLineMixedTemplate,
  enrichSingleLineMapFromMixedExcel,
} from '../services/singleLineMixedExcel';

interface VSMWizardProps {
  map: ValueStreamMap;
  onSave: (updated: ValueStreamMap) => void;
  onAutoSave?: (updated: ValueStreamMap) => void;
  onCancel: () => void;
}

export const VSMWizard: React.FC<VSMWizardProps> = ({
  map,
  onSave,
  onAutoSave,
  onCancel,
}) => {
  const [activeStep, setActiveStep] = useState<number>(1);
  const [formData, setFormData] = useState<ValueStreamMap>(() => {
    const cloned: ValueStreamMap = JSON.parse(JSON.stringify(map));
    cloned.supplier = syncSupplierSummary(cloned.supplier);
    cloned.projectCharter = getNormalizedProjectCharter(cloned);
    cloned.tracking = getNormalizedTracking(cloned);
    return cloned;
  });
  const [excelUploadStatus, setExcelUploadStatus] = useState<{
    type: 'success' | 'error';
    message: string;
    details?: string;
  } | null>(null);
  const [stepExcelStatus, setStepExcelStatus] = useState<
    Partial<Record<WizardStepNumber, { type: 'success' | 'error'; message: string }>>
  >({});
  const [isDraggingExcel, setIsDraggingExcel] = useState(false);

  const formDataRef = useRef<ValueStreamMap>(formData);
  const onAutoSaveRef = useRef<typeof onAutoSave>(onAutoSave);
  const skipFirstAutoSaveRef = useRef<boolean>(true);

  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  useEffect(() => {
    onAutoSaveRef.current = onAutoSave;
  }, [onAutoSave]);

  // Sync wizard formData if user switches to a different map ID externally
  useEffect(() => {
    skipFirstAutoSaveRef.current = true;
    const cloned: ValueStreamMap = JSON.parse(JSON.stringify(map));
    cloned.supplier = syncSupplierSummary(cloned.supplier);
    cloned.projectCharter = getNormalizedProjectCharter(cloned);
    cloned.tracking = getNormalizedTracking(cloned);
    setFormData(cloned);
    setExcelUploadStatus(null);
    setStepExcelStatus({});
  }, [map.id]);

  // Debounced auto-save whenever user edits Wizard inputs so Tracker & Diagram stay synchronized
  useEffect(() => {
    if (skipFirstAutoSaveRef.current) {
      skipFirstAutoSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      if (onAutoSaveRef.current) {
        onAutoSaveRef.current(formDataRef.current);
      }
    }, 800);

    return () => window.clearTimeout(timer);
  }, [formData]);

  const handleExcelFileUpload = async (file: File) => {
    setExcelUploadStatus(null);
    const parsed = await readMapsFromExcelFile(file);
    if (!parsed.success || parsed.maps.length === 0) {
      setExcelUploadStatus({
        type: 'error',
        message: parsed.error || 'Could not parse the uploaded Excel file.',
        details:
          'Download the Complete VSM Input Template (.xlsx) above, fill in your input values, and upload it here.',
      });
      return;
    }

    const imported = parsed.maps[0];
    // Preserve current map ID so we populate this project in place
    let populated: ValueStreamMap = {
      ...imported,
      id: formData.id,
      parentMapId: imported.parentMapId || formData.parentMapId,
      supplier: syncSupplierSummary(imported.supplier),
    };
    populated.projectCharter = getNormalizedProjectCharter(populated);

    // If the workbook also includes Single-Line Mixed-Model sheets (Product_Mix / Station_Inputs), apply them
    populated = await enrichSingleLineMapFromMixedExcel(file, populated);

    setFormData(populated);
    if (onAutoSaveRef.current) {
      onAutoSaveRef.current(populated);
    }

    const sc = getNormalizedSupplyChain(populated.supplier);
    const ch = getNormalizedProjectCharter(populated);
    const warningText =
      parsed.warnings.length > 0 ? ` (${parsed.warnings.join(' ')})` : '';

    setExcelUploadStatus({
      type: 'success',
      message: `Loaded complete project data from "${file.name}" into "${populated.title}"`,
      details: `Populated ${populated.processes.length} process steps, ${populated.buffers.length} WIP buffers, ${sc.vendors.length} vendors, ${sc.rawMaterials.length} raw materials, and ${ch.cftTeam.length} CFT members. All KPI calculations updated automatically.${warningText}`,
    });
  };

  const handleStepExcelUpload = async (step: WizardStepNumber, file: File) => {
    setStepExcelStatus((prev) => ({ ...prev, [step]: undefined }));
    const res = await readWizardStepFromExcelFile(file, step, formDataRef.current);
    if (!res.success || !res.updatedMap) {
      setStepExcelStatus((prev) => ({
        ...prev,
        [step]: {
          type: 'error',
          message: res.error || `Could not load Step ${step} data from "${file.name}".`,
        },
      }));
      return;
    }

    setFormData(res.updatedMap);
    if (onAutoSaveRef.current) {
      onAutoSaveRef.current(res.updatedMap);
    }
    setStepExcelStatus((prev) => ({
      ...prev,
      [step]: {
        type: 'success',
        message: res.summary || `Loaded Step ${step} data from "${file.name}".`,
      },
    }));
  };

  const renderStepExcelBar = (step: WizardStepNumber, stepLabel: string) => {
    const status = stepExcelStatus[step];
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            <div>
              <span className="font-bold text-slate-900">
                Step {step} Excel Input ({stepLabel})
              </span>
              <span className="text-slate-600 ml-1.5 hidden sm:inline">
                &middot; Simple input fields only (calculations happen automatically in software)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadWizardStepTemplate(step, formData)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 transition-colors"
              title={`Download simple Excel template for Step ${step} (${stepLabel})`}
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Download Step {step} Template</span>
            </button>

            <label
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition-colors shadow-2xs"
              title={`Upload filled Step ${step} Excel file (.xlsx)`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Step {step} Excel</span>
              <input
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleStepExcelUpload(step, e.target.files[0]);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>

        {status && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
              status.type === 'success'
                ? 'bg-white border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {status.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="font-medium">{status.message}</span>
          </div>
        )}
      </div>
    );
  };

  const metrics = calculateVsmMetrics(formData);
  const supplyChain = getNormalizedSupplyChain(formData.supplier, formData.demand.dailyDemandUnits);
  const charter = getNormalizedProjectCharter(formData);
  const tracking = getNormalizedTracking(formData);
  const autoStagePreview = deriveProjectStageStatuses(
    formData.stateType === 'current' ? formData : null,
    formData.stateType === 'future' ? formData : null,
    { ...tracking, currentStage: undefined, futureStage: undefined, analysisStage: undefined }
  );
  const formatStageAutoLabel = (s: VsmStageStatus) =>
    s === 'done' ? 'Done' : s === 'in_progress' ? 'In Progress' : 'Pending';

  // Project Charter & CFT Team Formation helpers
  const handleCharterChange = (field: keyof Omit<ProjectCharter, 'cftTeam'>, value: string) => {
    setFormData((prev) => ({
      ...prev,
      projectCharter: {
        ...getNormalizedProjectCharter(prev),
        [field]: value,
      },
    }));
  };

  const handleTrackingChange = <K extends keyof VsmGovernanceTracking>(
    field: K,
    value: VsmGovernanceTracking[K]
  ) => {
    setFormData((prev) => ({
      ...prev,
      tracking: {
        ...getNormalizedTracking(prev),
        [field]: value,
      },
    }));
  };

  const handleToggleTrackingCft = (deptKey: string) => {
    setFormData((prev) => {
      const current = getNormalizedTracking(prev);
      return {
        ...prev,
        tracking: {
          ...current,
          cftInvolvement: {
            ...current.cftInvolvement,
            [deptKey]: !current.cftInvolvement[deptKey],
          },
        },
      };
    });
  };

  const handleSyncTrackingCftFromTeam = () => {
    setFormData((prev) => {
      const currentCharter = getNormalizedProjectCharter(prev);
      const currentTracking = getNormalizedTracking(prev);
      return {
        ...prev,
        tracking: {
          ...currentTracking,
          cftInvolvement: inferCftInvolvementFromCharter(currentCharter),
        },
      };
    });
  };

  const handleCftMemberChange = (
    index: number,
    field: keyof CftTeamMember,
    value: string
  ) => {
    setFormData((prev) => {
      const currentCharter = getNormalizedProjectCharter(prev);
      const updatedTeam = [...currentCharter.cftTeam];
      updatedTeam[index] = { ...updatedTeam[index], [field]: value };
      return {
        ...prev,
        projectCharter: {
          ...currentCharter,
          cftTeam: updatedTeam,
        },
      };
    });
  };

  const addCftMember = (presetDepartment = '') => {
    setFormData((prev) => {
      const currentCharter = getNormalizedProjectCharter(prev);
      const newMember: CftTeamMember = {
        id: `cft-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        department: presetDepartment || `Function ${currentCharter.cftTeam.length + 1}`,
        memberNames: '',
        role: 'Core Member',
        contact: '',
      };
      return {
        ...prev,
        projectCharter: {
          ...currentCharter,
          cftTeam: [...currentCharter.cftTeam, newMember],
        },
      };
    });
  };

  const removeCftMember = (index: number) => {
    setFormData((prev) => {
      const currentCharter = getNormalizedProjectCharter(prev);
      if (currentCharter.cftTeam.length <= 1) return prev;
      return {
        ...prev,
        projectCharter: {
          ...currentCharter,
          cftTeam: currentCharter.cftTeam.filter((_, i) => i !== index),
        },
      };
    });
  };

  // Helper to update demand
  const handleDemandChange = (field: keyof typeof formData.demand, value: any) => {
    setFormData((prev) => ({
      ...prev,
      demand: {
        ...prev.demand,
        [field]: value,
      },
    }));
  };

  // Multi-Vendor helpers
  const handleVendorChange = (index: number, field: keyof VendorItem, value: any) => {
    const updatedVendors = [...supplyChain.vendors];
    updatedVendors[index] = { ...updatedVendors[index], [field]: value };
    setFormData((prev) => ({
      ...prev,
      supplier: syncSupplierSummary({
        ...prev.supplier,
        vendors: updatedVendors,
      }),
    }));
  };

  const addVendor = () => {
    const newVendor: VendorItem = {
      id: `v-${Date.now()}`,
      vendorName: `Vendor ${supplyChain.vendors.length + 1}`,
      materialSupplied: 'Component / Raw Material',
      procurementWaitingDays: 3,
      deliveryLeadTimeDays: 7,
      transportMode: 'truck',
    };
    setFormData((prev) => ({
      ...prev,
      supplier: syncSupplierSummary({
        ...prev.supplier,
        vendors: [...supplyChain.vendors, newVendor],
      }),
    }));
  };

  const removeVendor = (index: number) => {
    if (supplyChain.vendors.length <= 1) return;
    const updatedVendors = supplyChain.vendors.filter((_, idx) => idx !== index);
    setFormData((prev) => ({
      ...prev,
      supplier: syncSupplierSummary({
        ...prev.supplier,
        vendors: updatedVendors,
      }),
    }));
  };

  // Multi-Raw-Material helpers
  const handleRawMaterialChange = (index: number, field: keyof RawMaterialItem, value: any) => {
    const updatedRM = [...supplyChain.rawMaterials];
    updatedRM[index] = { ...updatedRM[index], [field]: value };
    if (field === 'vendorId') {
      const matchedVendor = supplyChain.vendors.find((v) => v.id === value);
      if (matchedVendor) {
        updatedRM[index].vendorName = matchedVendor.vendorName;
      }
    }
    setFormData((prev) => ({
      ...prev,
      supplier: syncSupplierSummary({
        ...prev.supplier,
        rawMaterials: updatedRM,
      }),
    }));
  };

  const addRawMaterial = () => {
    const defaultVendor = supplyChain.vendors[0];
    const newRM: RawMaterialItem = {
      id: `rm-${Date.now()}`,
      materialName: `Raw Material ${supplyChain.rawMaterials.length + 1}`,
      vendorId: defaultVendor?.id,
      vendorName: defaultVendor?.vendorName || 'Primary Supplier',
      stockUnits: 300,
      unitOfMeasure: 'pcs',
    };
    setFormData((prev) => ({
      ...prev,
      supplier: syncSupplierSummary({
        ...prev.supplier,
        rawMaterials: [...supplyChain.rawMaterials, newRM],
      }),
    }));
  };

  const removeRawMaterial = (index: number) => {
    if (supplyChain.rawMaterials.length <= 1) return;
    const updatedRM = supplyChain.rawMaterials.filter((_, idx) => idx !== index);
    setFormData((prev) => ({
      ...prev,
      supplier: syncSupplierSummary({
        ...prev.supplier,
        rawMaterials: updatedRM,
      }),
    }));
  };

  // Helper to update information flow
  const handleInfoChange = (field: keyof typeof formData.informationFlow, value: any) => {
    setFormData((prev) => ({
      ...prev,
      informationFlow: {
        ...prev.informationFlow,
        [field]: value,
      },
    }));
  };

  // Process Steps helpers
  const handleProcessChange = (index: number, field: keyof ProcessStep, value: any) => {
    const updated = [...formData.processes];
    updated[index] = { ...updated[index], [field]: value };
    setFormData((prev) => ({ ...prev, processes: updated }));
  };

  const addProcessStep = () => {
    const newId = `proc-${Date.now()}`;
    const newStep: ProcessStep = {
      id: newId,
      order: formData.processes.length + 1,
      name: `Operation ${formData.processes.length + 1}`,
      type: 'dedicated',
      cycleTimeSeconds: 60,
      changeoverSeconds: 0,
      uptimePercent: 100,
      qualityPercent: 98,
      operatorsCount: 1,
    };

    // Also add buffer before this new process if there is a previous process
    let updatedBuffers = [...formData.buffers];
    if (formData.processes.length > 0) {
      const prevProc = formData.processes[formData.processes.length - 1];
      const newBuffer: InventoryBuffer = {
        id: `buf-${Date.now()}`,
        afterProcessId: prevProc.id,
        wipQuantity: 100,
        calculatedDays: Number((100 / Math.max(1, formData.demand.dailyDemandUnits)).toFixed(2)),
        flowType: 'push',
      };
      updatedBuffers.push(newBuffer);
    }

    setFormData((prev) => ({
      ...prev,
      processes: [...prev.processes, newStep],
      buffers: updatedBuffers,
    }));
  };

  const removeProcessStep = (index: number) => {
    if (formData.processes.length <= 1) return;
    const procToRemove = formData.processes[index];
    const updatedProcesses = formData.processes.filter((_, i) => i !== index);
    const updatedBuffers = formData.buffers.filter(
      (b) => b.afterProcessId !== procToRemove.id
    );

    setFormData((prev) => ({
      ...prev,
      processes: updatedProcesses.map((p, i) => ({ ...p, order: i + 1 })),
      buffers: updatedBuffers,
    }));
  };

  // Buffer change helper
  const handleBufferChange = (bufferIndex: number, field: keyof InventoryBuffer, value: any) => {
    const updated = [...formData.buffers];
    const nextWip = field === 'wipQuantity' ? Number(value) : updated[bufferIndex].wipQuantity;
    updated[bufferIndex] = {
      ...updated[bufferIndex],
      [field]: value,
      calculatedDays: Number((nextWip / Math.max(1, formData.demand.dailyDemandUnits)).toFixed(2)),
    };
    setFormData((prev) => ({ ...prev, buffers: updated }));
  };

  // Get or synthesize the inventory buffer after a specific process step
  const getBufferForProcess = (afterProcessId: string, index: number): InventoryBuffer => {
    const existing = formData.buffers.find((b) => b.afterProcessId === afterProcessId);
    if (existing) {
      return {
        ...existing,
        calculatedDays: Number(
          (existing.wipQuantity / Math.max(1, formData.demand.dailyDemandUnits)).toFixed(2)
        ),
      };
    }
    return {
      id: `buf-${afterProcessId}-${index}`,
      afterProcessId,
      wipQuantity: 0,
      calculatedDays: 0,
      flowType: 'push',
    };
  };

  // Update or create an inventory buffer between process[i] and process[i+1]
  const handleBufferByProcessId = (
    afterProcessId: string,
    field: keyof InventoryBuffer,
    value: any
  ) => {
    setFormData((prev) => {
      const dailyDemand = Math.max(1, prev.demand.dailyDemandUnits);
      const existingIdx = prev.buffers.findIndex((b) => b.afterProcessId === afterProcessId);
      if (existingIdx >= 0) {
        const updated = [...prev.buffers];
        const current = updated[existingIdx];
        const nextWip = field === 'wipQuantity' ? Number(value) : current.wipQuantity;
        updated[existingIdx] = {
          ...current,
          [field]: value,
          calculatedDays: Number((nextWip / dailyDemand).toFixed(2)),
        };
        return { ...prev, buffers: updated };
      } else {
        const nextWip = field === 'wipQuantity' ? Number(value) : 0;
        const newBuf: InventoryBuffer = {
          id: `buf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          afterProcessId,
          wipQuantity: nextWip,
          calculatedDays: Number((nextWip / dailyDemand).toFixed(2)),
          flowType: field === 'flowType' ? (value as FlowType) : 'push',
        };
        return { ...prev, buffers: [...prev.buffers, newBuf] };
      }
    });
  };

  const handleFinish = () => {
    const dailyDemand = Math.max(1, formData.demand.dailyDemandUnits);
    const normalizedBuffers: InventoryBuffer[] = formData.processes
      .slice(0, -1)
      .map((proc, idx) => {
        const existing = formData.buffers.find((b) => b.afterProcessId === proc.id);
        if (existing) {
          return {
            ...existing,
            calculatedDays: Number((existing.wipQuantity / dailyDemand).toFixed(2)),
          };
        }
        return {
          id: `buf-${proc.id}-${idx}`,
          afterProcessId: proc.id,
          wipQuantity: 0,
          calculatedDays: 0,
          flowType: 'push',
        };
      });

    onSave({
      ...formData,
      buffers: normalizedBuffers,
      supplier: syncSupplierSummary(formData.supplier),
    });
  };

  const stepsList = [
    { num: 1, label: 'Charter & CFT Team' },
    { num: 2, label: 'Customer Demand' },
    { num: 3, label: 'Process Steps' },
    { num: 4, label: 'Vendors, Raw Mat & WIP' },
    { num: 5, label: 'Information Flow' },
    { num: 6, label: 'Product Mix' },
  ];

  return (
    <div className="flex flex-col h-full bg-slate-50 rounded-xl overflow-hidden border border-slate-200">
      {/* Wizard Progress Top Bar */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <span className="text-xs font-semibold text-blue-600 tracking-wide uppercase">
            Step-by-Step VSM Generator
          </span>
          <h2 className="text-lg font-bold text-slate-900">
            {formData.title}
          </h2>
        </div>

        {/* Wizard Steps Navigation */}
        <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
          {stepsList.map((s) => (
            <button
              key={s.num}
              onClick={() => setActiveStep(s.num)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeStep === s.num
                  ? 'bg-blue-600 text-white shadow-sm'
                  : activeStep > s.num
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span
                className={`w-5 h-5 flex items-center justify-center rounded-full text-[11px] font-bold ${
                  activeStep === s.num
                    ? 'bg-white text-blue-600'
                    : activeStep > s.num
                    ? 'bg-blue-200 text-blue-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {s.num}
              </span>
              <span className="hidden xl:inline whitespace-nowrap">{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Form Content with Sticky Live Scorecard */}
      <div className="flex-1 overflow-auto grid grid-cols-1 lg:grid-cols-3 gap-6 p-6">
        {/* Left 2 Columns: Step Inputs */}
        <div className="lg:col-span-2 space-y-6">
          {/* Excel Template Download & Upload Banner (Available on all Wizard steps) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingExcel(true);
            }}
            onDragLeave={() => setIsDraggingExcel(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingExcel(false);
              if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleExcelFileUpload(e.dataTransfer.files[0]);
              }
            }}
            className={`rounded-xl border p-4 transition-all ${
              isDraggingExcel
                ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-300'
                : 'bg-gradient-to-r from-emerald-50/80 via-white to-blue-50/60 border-emerald-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                    <span>Complete Project Excel Input (.xlsx)</span>
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded-md">
                      Simple Input-Only
                    </span>
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Upload the complete VSM template all at once, or use the step-by-step Excel download &amp; upload inside each step below. All formulas and KPIs are calculated automatically inside the software.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadSingleLineMixedTemplate({
                      title: formData.title,
                      organization: formData.organization,
                      productFamily: formData.productFamily,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 transition-colors shadow-2xs"
                  title="Download Single-Line VSM + Product Mix Template (.xlsx)"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Single-Line Mixed Template</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadExcelTemplate({
                      title: formData.title,
                      organization: formData.organization,
                      productFamily: formData.productFamily,
                      stateType: formData.stateType,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
                  title="Download standard Complete VSM Input Template (.xlsx)"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span>Standard Template</span>
                </button>

                <button
                  type="button"
                  onClick={() => downloadSingleProjectExcel(formData)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                  title="Download this project's current input fields as a simple Excel file"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                  <span>Download Current Inputs</span>
                </button>

                <label className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition-colors shadow-xs">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Complete Excel (.xlsx)</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleExcelFileUpload(e.target.files[0]);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            {excelUploadStatus && (
              <div
                className={`mt-3 px-3.5 py-2.5 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                  excelUploadStatus.type === 'success'
                    ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <div className="flex items-start gap-2">
                  {excelUploadStatus.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold">{excelUploadStatus.message}</div>
                    {excelUploadStatus.details && (
                      <div className="text-[11px] opacity-90 mt-0.5">
                        {excelUploadStatus.details}
                      </div>
                    )}
                  </div>
                </div>
                {excelUploadStatus.type === 'success' && (
                  <button
                    type="button"
                    onClick={handleFinish}
                    className="px-3 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] shrink-0 transition-colors"
                  >
                    Generate VSM Diagram &rarr;
                  </button>
                )}
              </div>
            )}
          </div>

          {/* STEP 1: Project Charter & CFT Team Formation */}
          {activeStep === 1 && (
            <div className="space-y-5">
              {renderStepExcelBar(1, 'Charter & CFT Team')}
              {/* Project Charter Details */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-blue-600" />
                      <span>Step 1: Project Charter &amp; VSM Workshop Details</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Define project scope, problem statement, process owner, and expected business results (feeds directly into Slide 3 of the VSM Presentation).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      VSM Workshop Title / Plant &amp; Date
                    </label>
                    <input
                      type="text"
                      value={charter.workshopTitle || ''}
                      onChange={(e) => handleCharterChange('workshopTitle', e.target.value)}
                      placeholder="e.g., VSM workshop : Pune Plant Line October 2026"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Process Owner
                    </label>
                    <input
                      type="text"
                      value={charter.processOwner}
                      onChange={(e) => handleCharterChange('processOwner', e.target.value)}
                      placeholder="e.g., Santhosh PV"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Organization / Disclaimer Legal Entity
                    </label>
                    <input
                      type="text"
                      value={charter.disclaimerOrg || formData.organization}
                      onChange={(e) => handleCharterChange('disclaimerOrg', e.target.value)}
                      placeholder="e.g., Plant A - Operations"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Project Description
                    </label>
                    <textarea
                      rows={2}
                      value={charter.projectDescription}
                      onChange={(e) => handleCharterChange('projectDescription', e.target.value)}
                      placeholder="Conduct the dock-to-dock value stream mapping for Line-1 product to understand the current situation and identify potential improvements..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Problem Statement
                    </label>
                    <input
                      type="text"
                      value={charter.problemStatement}
                      onChange={(e) => handleCharterChange('problemStatement', e.target.value)}
                      placeholder="e.g., Addition of 3D15 Model & Improvement of FTQ"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Expected Business Results
                    </label>
                    <textarea
                      rows={2}
                      value={charter.expectedBusinessResults}
                      onChange={(e) =>
                        handleCharterChange('expectedBusinessResults', e.target.value)
                      }
                      placeholder="Understand the current situation & identify potential for improvements. Reduce waste within the process..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* CFT Team Formation Section */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600" />
                      <span>CFT Team Formation (Cross-Functional Team)</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Assign functional representatives across Logistic, BE, Production, IE, QA, Maintenance, and other departments. Saved automatically into Excel/VSM_Database.xlsx.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addCftMember('')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add CFT Member</span>
                  </button>
                </div>

                {/* Quick Function Presets */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 font-semibold mr-1">Quick-add function:</span>
                  {['Logistic', 'BE', 'Production', 'IE', 'QA', 'Maint', 'Procurement', 'Engineering', 'Tooling', 'HSE'].map(
                    (dept) => (
                      <button
                        key={dept}
                        type="button"
                        onClick={() => addCftMember(dept)}
                        className="px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-slate-700 font-semibold transition-colors"
                      >
                        + {dept}
                      </button>
                    )
                  )}
                </div>

                {/* CFT Members Editable Table */}
                <div className="space-y-2">
                  <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <div className="col-span-3">Department / Function</div>
                    <div className="col-span-5">Member Name(s)</div>
                    <div className="col-span-3">CFT Role</div>
                    <div className="col-span-1 text-right">Remove</div>
                  </div>

                  {charter.cftTeam.map((member, idx) => (
                    <div
                      key={member.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg border border-slate-200 bg-slate-50/70"
                    >
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={member.department}
                          onChange={(e) =>
                            handleCftMemberChange(idx, 'department', e.target.value)
                          }
                          placeholder="e.g., Production"
                          className="w-full px-2.5 py-1.5 text-xs font-bold rounded-md border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          value={member.memberNames}
                          onChange={(e) =>
                            handleCftMemberChange(idx, 'memberNames', e.target.value)
                          }
                          placeholder="e.g., Santhosh PV / Ramesh Sawant"
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <select
                          value={member.role || 'Core Member'}
                          onChange={(e) => handleCftMemberChange(idx, 'role', e.target.value)}
                          className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="Process Owner">Process Owner</option>
                          <option value="Team Lead">Team Lead</option>
                          <option value="Facilitator">Facilitator</option>
                          <option value="Core Member">Core Member</option>
                          <option value="Sponsor">Sponsor</option>
                          <option value="Subject Expert">Subject Expert</option>
                        </select>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeCftMember(idx)}
                          disabled={charter.cftTeam.length <= 1}
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded-md hover:bg-white transition-colors"
                          title="Remove team row"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* VSM Governance & Master Tracker Details Section */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="border-b border-slate-200 pb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Master VSM Tracker &amp; Governance Details
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Track VSM ownership, review cycle dates, Euro savings, Jira links, lessons learned, and department participation across the VSM Tracker.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">VSM Type</label>
                    <select
                      value={tracking.vsmType}
                      onChange={(e) => handleTrackingChange('vsmType', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="Product VSM">Product VSM</option>
                      <option value="Supplier VSM">Supplier VSM</option>
                      <option value="Process VSM">Process VSM</option>
                      <option value="Logistics VSM">Logistics VSM</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Department</label>
                    <input
                      type="text"
                      list="vsm-dept-suggestions"
                      value={tracking.department}
                      onChange={(e) => handleTrackingChange('department', e.target.value)}
                      placeholder="e.g., Production, SQD, Logistics"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <datalist id="vsm-dept-suggestions">
                      <option value="Production" />
                      <option value="SQD" />
                      <option value="Logistics" />
                      <option value="Engineering" />
                      <option value="QA" />
                      <option value="Maintenance" />
                    </datalist>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Process Change</label>
                    <select
                      value={tracking.processChange}
                      onChange={(e) =>
                        handleTrackingChange(
                          'processChange',
                          e.target.value as 'Yes' | 'No' | 'New'
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="No">No</option>
                      <option value="Yes">Yes</option>
                      <option value="New">New</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Project Leader</label>
                    <input
                      type="text"
                      value={tracking.projectLeader}
                      onChange={(e) => handleTrackingChange('projectLeader', e.target.value)}
                      placeholder="e.g., Ramesh Sawant"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Champion</label>
                    <input
                      type="text"
                      value={tracking.champion}
                      onChange={(e) => handleTrackingChange('champion', e.target.value)}
                      placeholder="e.g., Anil Kori"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jira Reference</label>
                    <input
                      type="text"
                      value={tracking.jiraTicket}
                      onChange={(e) => handleTrackingChange('jiraTicket', e.target.value)}
                      placeholder="e.g., VSM-104 or URL"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Process Owner Email
                    </label>
                    <input
                      type="email"
                      value={tracking.processOwnerEmail || ''}
                      onChange={(e) => handleTrackingChange('processOwnerEmail', e.target.value)}
                      placeholder="owner@company.com (for 10-day review alert)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Creation / Review Date
                    </label>
                    <input
                      type="date"
                      value={tracking.reviewDate}
                      onChange={(e) => {
                        const newDate = e.target.value;
                        const autoNext = addMonthsToIsoDate(
                          newDate,
                          DEFAULT_REVIEW_INTERVAL_MONTHS
                        );
                        setFormData((prev) => ({
                          ...prev,
                          tracking: {
                            ...getNormalizedTracking(prev),
                            reviewDate: newDate,
                            nextReviewDate: autoNext || getNormalizedTracking(prev).nextReviewDate,
                          },
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Next Review Date <span className="text-[11px] font-normal text-slate-500">(Default: +1.5 yrs)</span>
                    </label>
                    <input
                      type="date"
                      value={tracking.nextReviewDate}
                      onChange={(e) => handleTrackingChange('nextReviewDate', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Savings in Euro (€)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={tracking.savingsEuro}
                      onChange={(e) =>
                        handleTrackingChange('savingsEuro', Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Current Stage (C)
                    </label>
                    <select
                      value={tracking.currentStage || ''}
                      onChange={(e) =>
                        handleTrackingChange(
                          'currentStage',
                          (e.target.value || undefined) as VsmStageStatus | undefined
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">
                        Auto by Status ({formatStageAutoLabel(autoStagePreview.current.status)})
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
                      value={tracking.futureStage || ''}
                      onChange={(e) =>
                        handleTrackingChange(
                          'futureStage',
                          (e.target.value || undefined) as VsmStageStatus | undefined
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">
                        Auto by Status ({formatStageAutoLabel(autoStagePreview.future.status)})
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
                      value={tracking.analysisStage || ''}
                      onChange={(e) =>
                        handleTrackingChange(
                          'analysisStage',
                          (e.target.value || undefined) as VsmStageStatus | undefined
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">
                        Auto by Status ({formatStageAutoLabel(autoStagePreview.analysis.status)})
                      </option>
                      <option value="done">Done</option>
                      <option value="in_progress">In Progress</option>
                      <option value="pending">Pending</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Calculated Savings (if Appl.)
                    </label>
                    <input
                      type="text"
                      value={tracking.calculatedSavingsText || ''}
                      onChange={(e) => handleTrackingChange('calculatedSavingsText', e.target.value)}
                      placeholder="Leave blank to auto-show Lead Time & WIP reduction when Future State exists, or enter custom savings note"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Lessons Learned or Best Practice
                    </label>
                    <textarea
                      rows={2}
                      value={tracking.lessonsLearned}
                      onChange={(e) => handleTrackingChange('lessonsLearned', e.target.value)}
                      placeholder="Key takeaways, bottleneck countermeasures, or replicable best practices..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block font-semibold text-slate-700 mb-1">Comments</label>
                    <input
                      type="text"
                      value={tracking.comments}
                      onChange={(e) => handleTrackingChange('comments', e.target.value)}
                      placeholder="e.g., Reviewed. No Change in VSM"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* 12 Functional Department Involvement Toggles */}
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Department Participation in Master Tracker (1 = Involved)
                    </span>
                    <button
                      type="button"
                      onClick={handleSyncTrackingCftFromTeam}
                      className="text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                    >
                      Auto-detect from CFT Team above
                    </button>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                    {TRACKER_CFT_DEPARTMENTS.map((dept) => {
                      const active = Boolean(tracking.cftInvolvement[dept.key]);
                      return (
                        <button
                          key={dept.key}
                          type="button"
                          onClick={() => handleToggleTrackingCft(dept.key)}
                          className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-1 ${
                            active
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span className="truncate">{dept.label}</span>
                          <span className="font-mono font-bold text-[11px]">
                            {active ? '1' : '—'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Demand & Parameters */}
          {activeStep === 2 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-base font-semibold text-slate-900">
                  Step 2: Figure Out Customer Demand &amp; Net Working Time
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Customer demand sets the heartbeat (Takt Time = Available Operating Seconds / Daily Demand).
                </p>
              </div>

              {renderStepExcelBar(2, 'Customer Demand')}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Value Stream Title
                  </label>
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Product Family / Line
                  </label>
                  <input
                    type="text"
                    value={formData.productFamily}
                    onChange={(e) => setFormData({ ...formData, productFamily: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer / Market Name
                  </label>
                  <input
                    type="text"
                    value={formData.demand.customerName}
                    onChange={(e) => handleDemandChange('customerName', e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Daily Customer Demand (Units/Day)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formData.demand.dailyDemandUnits}
                    onChange={(e) => handleDemandChange('dailyDemandUnits', Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Shifts per Day
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="3"
                    value={formData.demand.shiftsPerDay}
                    onChange={(e) => handleDemandChange('shiftsPerDay', Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hours per Shift
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    step="0.5"
                    value={formData.demand.hoursPerShift}
                    onChange={(e) => handleDemandChange('hoursPerShift', Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Number of Breaks per Shift
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="6"
                    value={formData.demand.breaksCount}
                    onChange={(e) => handleDemandChange('breaksCount', Math.max(0, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Duration per Break (Minutes)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={formData.demand.breakMinutesEach}
                    onChange={(e) => handleDemandChange('breakMinutesEach', Math.max(0, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Takt Calculation Breakdown Callout */}
              <div className="p-4 bg-blue-50 rounded-xl border border-blue-200">
                <div className="flex items-start gap-3">
                  <Clock className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-blue-900">
                      Takt Time Calculation: {metrics.taktTimeSeconds} seconds per unit
                    </p>
                    <p className="text-blue-700 font-mono">
                      Net Available Time (Ta) = {metrics.effectiveWorkingSeconds.toLocaleString()}s ÷ Demand (Td) = {formData.demand.dailyDemandUnits} units
                    </p>
                    <p className="text-slate-500">
                      To meet customer demand without overtime or backlogs, no process cycle time should exceed {metrics.taktTimeSeconds} seconds.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Process Steps & Data Boxes */}
          {activeStep === 3 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Step 3: Map and Design the Process Flow (Stations &amp; Data Boxes)
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Enter Cycle Time (CT), Changeover (CO), Uptime (UT%), Quality Yield, and Operator counts.
                  </p>
                </div>
                <button
                  onClick={addProcessStep}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Station</span>
                </button>
              </div>

              {renderStepExcelBar(3, 'Process Steps & WIP')}

              <div className="space-y-4">
                {formData.processes.map((proc, index) => {
                  const isBottleneck = proc.cycleTimeSeconds > metrics.taktTimeSeconds;

                  return (
                    <div
                      key={proc.id}
                      className={`p-4 rounded-xl border transition-colors ${
                        isBottleneck
                          ? 'border-red-300 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 flex items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                            {index + 1}
                          </span>
                          <input
                            type="text"
                            value={proc.name}
                            onChange={(e) => handleProcessChange(index, 'name', e.target.value)}
                            className="font-bold text-sm bg-transparent border-b border-dashed border-slate-300 focus:outline-none focus:border-blue-500 text-slate-900"
                            placeholder="Operation Name"
                          />
                          {isBottleneck && (
                            <span className="px-2 py-0.5 text-[10px] font-bold text-red-700 bg-red-100 rounded">
                              Exceeds Takt ({proc.cycleTimeSeconds}s &gt; {metrics.taktTimeSeconds}s)
                            </span>
                          )}
                        </div>

                        <button
                          onClick={() => removeProcessStep(index)}
                          disabled={formData.processes.length <= 1}
                          className="text-slate-400 hover:text-red-600 disabled:opacity-40 p-1"
                          title="Remove Operation"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-500 mb-1 font-medium">
                            Cycle Time (CT)
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="1"
                              value={proc.cycleTimeSeconds}
                              onChange={(e) =>
                                handleProcessChange(index, 'cycleTimeSeconds', Math.max(1, Number(e.target.value)))
                              }
                              className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 bg-white text-slate-900"
                            />
                            <span className="text-slate-400">sec</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-slate-500 mb-1 font-medium">
                            Changeover (CO)
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              value={proc.changeoverSeconds}
                              onChange={(e) =>
                                handleProcessChange(index, 'changeoverSeconds', Math.max(0, Number(e.target.value)))
                              }
                              className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 bg-white text-slate-900"
                            />
                            <span className="text-slate-400">sec</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-slate-500 mb-1 font-medium">
                            Uptime (UT %)
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="1"
                              max="100"
                              value={proc.uptimePercent}
                              onChange={(e) =>
                                handleProcessChange(index, 'uptimePercent', Math.min(100, Math.max(1, Number(e.target.value))))
                              }
                              className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 bg-white text-slate-900"
                            />
                            <span className="text-slate-400">%</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-slate-500 mb-1 font-medium">
                            Quality Rate
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="1"
                              max="100"
                              value={proc.qualityPercent}
                              onChange={(e) =>
                                handleProcessChange(index, 'qualityPercent', Math.min(100, Math.max(1, Number(e.target.value))))
                              }
                              className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 bg-white text-slate-900"
                            />
                            <span className="text-slate-400">%</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-slate-500 mb-1 font-medium">
                            Operators
                          </label>
                          <input
                            type="number"
                            min="0.25"
                            step="0.25"
                            value={proc.operatorsCount}
                            onChange={(e) =>
                              handleProcessChange(index, 'operatorsCount', Math.max(0.1, Number(e.target.value)))
                            }
                            className="w-full px-2 py-1.5 font-mono rounded border border-slate-200 bg-white text-slate-900"
                          />
                        </div>
                      </div>

                      {/* Inline Inter-Process Inventory Triangle Level (between Process i and Process i+1) */}
                      {index < formData.processes.length - 1 && (() => {
                        const nextProc = formData.processes[index + 1];
                        const interBuf = getBufferForProcess(proc.id, index);
                        return (
                          <div className="mt-2 pt-3 border-t border-dashed border-slate-300 flex flex-wrap items-center justify-between gap-3 bg-amber-50/60 px-3 py-2.5 rounded-lg">
                            <div className="flex items-center gap-2.5">
                              {/* SVG Lean Inventory Triangle Symbol */}
                              <svg width="28" height="24" viewBox="0 0 32 28" className="shrink-0">
                                <polygon
                                  points="16,2 30,26 2,26"
                                  fill="#FFFFFF"
                                  stroke="#0F172A"
                                  strokeWidth="2.2"
                                />
                                <text
                                  x="16"
                                  y="22"
                                  textAnchor="middle"
                                  fontSize="11"
                                  fontWeight="900"
                                  fill="#0F172A"
                                >
                                  I
                                </text>
                              </svg>
                              <div>
                                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                                  <span>Inventory Triangle between</span>
                                  <span className="text-blue-700">{proc.name}</span>
                                  <span className="text-slate-400">→</span>
                                  <span className="text-blue-700">{nextProc.name}</span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  Visualized as an Inventory Triangle (▲) on the VSM Canvas · Adds{' '}
                                  <strong className="font-mono text-slate-800">
                                    {interBuf.calculatedDays}d
                                  </strong>{' '}
                                  to Total Lead Time
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <div className="flex items-center gap-1.5">
                                <label className="text-slate-600 font-semibold whitespace-nowrap">
                                  WIP Inventory (Units):
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="10"
                                  value={interBuf.wipQuantity}
                                  onChange={(e) =>
                                    handleBufferByProcessId(
                                      proc.id,
                                      'wipQuantity',
                                      Math.max(0, Number(e.target.value))
                                    )
                                  }
                                  className="w-24 px-2.5 py-1 font-mono font-bold rounded border border-slate-300 bg-white text-slate-900"
                                />
                              </div>

                              <div className="flex items-center gap-1.5">
                                <label className="text-slate-600 font-semibold whitespace-nowrap">
                                  Flow Mode:
                                </label>
                                <select
                                  value={interBuf.flowType}
                                  onChange={(e) =>
                                    handleBufferByProcessId(
                                      proc.id,
                                      'flowType',
                                      e.target.value as FlowType
                                    )
                                  }
                                  className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-800 font-medium"
                                >
                                  <option value="push">Push (Inventory Triangle)</option>
                                  <option value="pull_kanban">Pull (Kanban + Triangle)</option>
                                  <option value="fifo">FIFO Lane (+ Triangle)</option>
                                  <option value="pull_conwip">CONWIP (+ Triangle)</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 4: Multiple Vendors, Multiple Raw Materials & WIP Buffers */}
          {activeStep === 4 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-base font-semibold text-slate-900">
                  Step 4: Multiple Vendors, Multiple Raw Materials &amp; WIP Buffers
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Configure all external vendors/suppliers, individual raw material stocks in the warehouse, and inter-station WIP queues.
                </p>
              </div>

              {renderStepExcelBar(4, 'Vendors, Raw Mat & WIP')}

              {/* SECTION A: MULTIPLE VENDORS / SUPPLIERS */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <div>
                      <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                        External Vendors / Suppliers ({supplyChain.vendors.length})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Add all vendors supplying raw materials. The longest vendor lead time governs the critical path.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addVendor}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Vendor</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {supplyChain.vendors.map((vendor, vIdx) => {
                    const isCritical = vendor.id === supplyChain.criticalVendor.id && supplyChain.vendors.length > 1;
                    return (
                      <div
                        key={vendor.id}
                        className={`p-3.5 rounded-xl bg-white border transition-all space-y-3 ${
                          isCritical ? 'border-blue-400 ring-1 ring-blue-500/20' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[11px]">
                              Vendor #{vIdx + 1}
                            </span>
                            {isCritical && (
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">
                                Critical Path Lead Time ({vendor.procurementWaitingDays + vendor.deliveryLeadTimeDays}d total)
                              </span>
                            )}
                          </div>
                          {supplyChain.vendors.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeVendor(vIdx)}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                              title="Remove Vendor"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
                          <div className="sm:col-span-2">
                            <label className="block text-slate-500 mb-1 font-medium">
                              Vendor / Company Name
                            </label>
                            <input
                              type="text"
                              value={vendor.vendorName}
                              onChange={(e) => handleVendorChange(vIdx, 'vendorName', e.target.value)}
                              placeholder="e.g., ChemResin Polymers"
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold text-slate-900"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-500 mb-1 font-medium">
                              Order Wait (Days)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={vendor.procurementWaitingDays}
                              onChange={(e) =>
                                handleVendorChange(vIdx, 'procurementWaitingDays', Math.max(0, Number(e.target.value)))
                              }
                              className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 text-slate-900"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-500 mb-1 font-medium">
                              Transit Time (Days)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={vendor.deliveryLeadTimeDays}
                              onChange={(e) =>
                                handleVendorChange(vIdx, 'deliveryLeadTimeDays', Math.max(0, Number(e.target.value)))
                              }
                              className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 text-slate-900"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-500 mb-1 font-medium">
                              Transport Mode
                            </label>
                            <select
                              value={vendor.transportMode}
                              onChange={(e) =>
                                handleVendorChange(vIdx, 'transportMode', e.target.value as VendorItem['transportMode'])
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-800"
                            >
                              <option value="truck">Truck Freight</option>
                              <option value="train">Rail Freight</option>
                              <option value="ship">Ocean Vessel</option>
                              <option value="air">Air Cargo</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* SECTION B: MULTIPLE RAW MATERIALS IN WAREHOUSE */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-emerald-600" />
                    <div>
                      <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                        Raw Materials in Warehouse ({supplyChain.rawMaterials.length} Items · Total: {supplyChain.totalRawMaterialUnits.toLocaleString()} Units)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        List each raw material stored in the warehouse, its supplying vendor, and current inventory level.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addRawMaterial}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Raw Material</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {supplyChain.rawMaterials.map((rm, rmIdx) => {
                    const bom = Math.max(0.001, rm.bomQuantity ?? 1);
                    const dailyConsumption = Math.max(1, formData.demand.dailyDemandUnits) * bom;
                    const rmAgingDays = ((rm.stockUnits || 0) / dailyConsumption).toFixed(2);

                    return (
                      <div
                        key={rm.id}
                        className="p-3 rounded-xl bg-white border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs"
                      >
                        <div className="sm:col-span-3">
                          <label className="block text-slate-500 mb-1 font-medium">
                            Raw Material Name / SKU
                          </label>
                          <input
                            type="text"
                            value={rm.materialName}
                            onChange={(e) => handleRawMaterialChange(rmIdx, 'materialName', e.target.value)}
                            placeholder="e.g., Alkyd Base Resin"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold text-slate-900"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-slate-500 mb-1 font-medium">
                            Supplied By Vendor
                          </label>
                          <select
                            value={rm.vendorId || ''}
                            onChange={(e) => handleRawMaterialChange(rmIdx, 'vendorId', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800"
                          >
                            {supplyChain.vendors.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.vendorName}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-slate-500 mb-1 font-medium">
                            Warehouse Stock
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={rm.stockUnits}
                            onChange={(e) =>
                              handleRawMaterialChange(rmIdx, 'stockUnits', Math.max(0, Number(e.target.value)))
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-bold rounded-lg border border-slate-200 text-slate-900"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-slate-500 mb-1 font-medium" title="Bill of Materials quantity / parts required per 1 Finished Good unit">
                            BOM Qty / FG
                          </label>
                          <input
                            type="number"
                            min="0.001"
                            step="0.1"
                            value={rm.bomQuantity ?? 1}
                            onChange={(e) =>
                              handleRawMaterialChange(rmIdx, 'bomQuantity', Math.max(0.001, Number(e.target.value)))
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-bold rounded-lg border border-slate-200 text-slate-900"
                            title="Parts per finished good unit"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-slate-500 mb-1 font-medium">
                            Unit &amp; Aging
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={rm.unitOfMeasure || 'pcs'}
                              onChange={(e) => handleRawMaterialChange(rmIdx, 'unitOfMeasure', e.target.value)}
                              className="w-12 px-1.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-mono text-center text-[11px]"
                            />
                            <span className="font-mono text-[11px] font-bold text-emerald-700 whitespace-nowrap" title={`Stock / (Daily Demand ${formData.demand.dailyDemandUnits} × BOM ${bom})`}>
                              {rmAgingDays}d
                            </span>
                          </div>
                        </div>

                        <div className="sm:col-span-1 flex justify-end pb-1">
                          {supplyChain.rawMaterials.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeRawMaterial(rmIdx)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-slate-100"
                              title="Remove Raw Material"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Finished Goods Holding Time */}
                <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 font-semibold">
                    <Truck className="w-4 h-4 text-blue-600" />
                    <span>Outbound Finished Goods Warehouse Holding Time:</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={formData.demand.shippingHoldingDays}
                      onChange={(e) => handleDemandChange('shippingHoldingDays', Math.max(0, Number(e.target.value)))}
                      className="w-24 px-3 py-1.5 font-mono font-bold rounded-lg border border-slate-200 bg-white text-slate-900"
                    />
                    <span className="text-slate-500 font-medium">days before customer shipment</span>
                  </div>
                </div>
              </div>

              {/* SECTION C: INTER-PROCESS INVENTORY TRIANGLES (WIP LEVELS BETWEEN STEPS) */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <svg width="26" height="22" viewBox="0 0 32 28" className="shrink-0">
                      <polygon
                        points="16,2 30,26 2,26"
                        fill="#FFFFFF"
                        stroke="#0F172A"
                        strokeWidth="2.4"
                      />
                      <text
                        x="16"
                        y="22"
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="900"
                        fill="#0F172A"
                      >
                        I
                      </text>
                    </svg>
                    <div>
                      <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                        Inter-Process Inventory Triangles &amp; Flow Control ({Math.max(0, formData.processes.length - 1)} Triangles)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Track work-in-process (WIP) inventory levels between each pair of process steps. Rendered as Lean Inventory Triangles (▲) on the VSM Canvas.
                      </p>
                    </div>
                  </div>
                </div>

                {formData.processes.length <= 1 ? (
                  <div className="p-4 bg-white rounded-lg border border-slate-200 text-xs text-slate-500 text-center">
                    Add at least 2 process steps in Step 2 to track inter-process inventory triangles between stations.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {formData.processes.slice(0, -1).map((proc, idx) => {
                      const nextProc = formData.processes[idx + 1];
                      const buf = getBufferForProcess(proc.id, idx);
                      const days = (
                        buf.wipQuantity / Math.max(1, formData.demand.dailyDemandUnits)
                      ).toFixed(2);

                      return (
                        <div
                          key={proc.id}
                          className="p-3.5 bg-white rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                              <svg width="24" height="20" viewBox="0 0 32 28">
                                <polygon
                                  points="16,2 30,26 2,26"
                                  fill="#FFFFFF"
                                  stroke="#0F172A"
                                  strokeWidth="2.4"
                                />
                                <text
                                  x="16"
                                  y="22"
                                  textAnchor="middle"
                                  fontSize="11"
                                  fontWeight="900"
                                  fill="#0F172A"
                                >
                                  I
                                </text>
                              </svg>
                            </div>
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                  Triangle #{idx + 1}
                                </span>
                                <span>{proc.name}</span>
                                <span className="text-slate-400">→</span>
                                <span>{nextProc.name}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                Storage Waiting Delay:{' '}
                                <strong className="font-mono text-amber-700">{days} days</strong> (
                                {buf.wipQuantity.toLocaleString()} units ÷{' '}
                                {formData.demand.dailyDemandUnits}/day)
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-4">
                            <div>
                              <label className="block text-[11px] text-slate-500 font-medium mb-1">
                                Inventory Level (WIP Units)
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="10"
                                value={buf.wipQuantity}
                                onChange={(e) =>
                                  handleBufferByProcessId(
                                    proc.id,
                                    'wipQuantity',
                                    Math.max(0, Number(e.target.value))
                                  )
                                }
                                className="w-28 px-2.5 py-1.5 font-mono font-bold rounded-lg border border-slate-200 bg-white text-slate-900"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] text-slate-500 font-medium mb-1">
                                Material Flow Mode
                              </label>
                              <select
                                value={buf.flowType}
                                onChange={(e) =>
                                  handleBufferByProcessId(
                                    proc.id,
                                    'flowType',
                                    e.target.value as FlowType
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
                              >
                                <option value="push">Push (Inventory Triangle + Striped Arrow)</option>
                                <option value="pull_kanban">Pull (Inventory Triangle + Kanban Loop)</option>
                                <option value="fifo">FIFO Lane (Inventory Triangle + FIFO)</option>
                                <option value="pull_conwip">CONWIP (Inventory Triangle + Cap)</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 5: Information Flow */}
          {activeStep === 5 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Step 5: Map the Information Flow &amp; Production Scheduling
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Connect customer ordering, centralized control, MRP/ERP systems, and floor scheduling.
                </p>
              </div>

              {renderStepExcelBar(5, 'Information Flow')}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-slate-500 mb-1 font-medium">
                    Control Department / Center Name
                  </label>
                  <input
                    type="text"
                    value={formData.informationFlow.controlDepartment}
                    onChange={(e) => handleInfoChange('controlDepartment', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-slate-500 mb-1 font-medium">
                    Customer Order Input Channel
                  </label>
                  <select
                    value={formData.informationFlow.orderReceptionChannel}
                    onChange={(e) => handleInfoChange('orderReceptionChannel', e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Electronic EDI/Web">Electronic EDI / Web Portal</option>
                    <option value="Phone & Manual Memos">Phone &amp; Manual Memos</option>
                    <option value="Email & Spreadsheets">Email &amp; Spreadsheets</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-500 mb-1 font-medium">
                    Floor Distribution Method
                  </label>
                  <select
                    value={formData.informationFlow.scheduleDistribution}
                    onChange={(e) => handleInfoChange('scheduleDistribution', e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Floor Supervisors">Floor Supervisors</option>
                    <option value="Electronic Kanban">Electronic Kanban Broadcast</option>
                    <option value="Physical Kanban Post">Physical Kanban Post</option>
                    <option value="Heijunka Box">Heijunka Load-Leveling Box</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-500 mb-1 font-medium">
                    Schedule Dispatch Cadence
                  </label>
                  <select
                    value={formData.informationFlow.scheduleFrequency}
                    onChange={(e) => handleInfoChange('scheduleFrequency', e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Daily">Daily Dispatch</option>
                    <option value="Weekly">Weekly Batch</option>
                    <option value="Bi-Weekly">Bi-Weekly Batch</option>
                    <option value="Heijunka Leveling">Heijunka Leveling (by Volume)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* STEP 6: Mixed-Model Product Mix & Station-by-Product Matrix */}
          {activeStep === 6 && (
            <SingleLineProductMixPanel
              map={formData}
              onApplyAggregatedToMap={(nextMap) => {
                setFormData(nextMap);
              }}
            />
          )}

          {/* Wizard Bottom Navigation Buttons */}
          <div className="flex items-center justify-between pt-4">
            <button
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Cancel
            </button>

            <div className="flex items-center gap-3">
              {activeStep > 1 && (
                <button
                  onClick={() => setActiveStep(activeStep - 1)}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
              )}

              {activeStep < 6 ? (
                <button
                  onClick={() => setActiveStep(activeStep + 1)}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm"
                >
                  <span>Next Step</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={handleFinish}
                  className="flex items-center gap-1.5 px-6 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shadow-sm"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save &amp; Generate Map</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right 1 Column: Real-Time Calculation & Diagnostic Sidebar */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-sm space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Live VSM Calculations
            </h3>

            {/* Capability Flag */}
            <div
              className={`p-3 rounded-lg border text-xs ${
                metrics.isDemandMet
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5 mb-1">
                {metrics.isDemandMet ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Demand Can Be Met</span>
                  </>
                ) : (
                  <>
                    <TrendingDown className="w-4 h-4 text-red-600" />
                    <span>Demand Cannot Be Met</span>
                  </>
                )}
              </div>
              <p className="text-[11px] opacity-90">
                {metrics.isDemandMet
                  ? 'All station cycle times and total line pace are lower than customer Takt Time.'
                  : `Bottleneck at ${metrics.bottleneckProcessName} (${metrics.maxCycleTimeSeconds}s vs Takt ${metrics.taktTimeSeconds}s).`}
              </p>
            </div>

            {/* Key Metrics */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Takt Time (T):</span>
                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                  {metrics.taktTimeSeconds}s
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Total Process Time:</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {metrics.totalProcessTimeSeconds}s
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Total Operators:</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {metrics.totalOperators}
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Line Cycle Time:</span>
                <span
                  className={`font-mono font-bold ${
                    metrics.cycleTimeSeconds > metrics.taktTimeSeconds ? 'text-red-600' : 'text-emerald-600'
                  }`}
                >
                  {metrics.cycleTimeSeconds}s
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Storage Time:</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {metrics.storageTimeDays} days
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Total Lead Time:</span>
                <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                  {metrics.leadTimeDays} days
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Flow Efficiency:</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {metrics.flowEfficiencyPercent}%
                </span>
              </div>

              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Process Owner:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
                  {charter.processOwner || 'Unassigned'}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500">CFT Team Functions:</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {charter.cftTeam.length} Depts
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
