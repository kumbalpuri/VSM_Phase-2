import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  Sliders,
  Upload,
} from 'lucide-react';
import {
  MultiLineEvaluationResult,
  MultiLineNetwork,
  ParallelLeadTimeMode,
  VaRollUpMode,
} from '../../types/multiLine';
import {
  downloadMultiLineExcel,
  readMultiLineExcelFile,
} from '../../services/multiLineExcel';
import { createDefaultMultiLineNetworks } from '../../utils/multiLineDefaultData';
import { roundTo } from '../../utils/multiLineMath';
import { MultiLineDataEditor } from './MultiLineDataEditor';
import { MultiLineWhatIfSimulator } from './MultiLineWhatIfSimulator';

interface MultiLineDataInputViewProps {
  network: MultiLineNetwork;
  evaluation: MultiLineEvaluationResult;
  onUpdateNetwork: (updated: MultiLineNetwork) => void;
  onOpenDiagram: () => void;
}

export const MultiLineDataInputView: React.FC<MultiLineDataInputViewProps> = ({
  network,
  evaluation,
  onUpdateNetwork,
  onOpenDiagram,
}) => {
  const [section, setSection] = useState<'matrix' | 'simulator'>('matrix');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleToggleOption = (patch: Partial<MultiLineNetwork['options']>) => {
    onUpdateNetwork({
      ...network,
      options: { ...network.options, ...patch },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUploadExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportSuccess(null);
    try {
      const parsed = await readMultiLineExcelFile(file);
      onUpdateNetwork({
        ...parsed,
        id: network.id,
        updatedAt: new Date().toISOString(),
      });
      setImportSuccess(
        `Loaded "${parsed.name}" (${parsed.lines.length} lines, ${parsed.stationInputs.length} stations) into this project.`
      );
    } catch (err: unknown) {
      setImportError(
        (err as Error)?.message ||
          'Failed to parse Multi-Line Excel file. Download the Multi-Line template for the expected sheets.'
      );
    }
  };

  const handleDownloadTemplate = () => {
    const [tpl] = createDefaultMultiLineNetworks();
    downloadMultiLineExcel(tpl, 'VSM_MultiLine_Input_Template.xlsx');
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50">
      {/* Compact Header Bar */}
      <div className="bg-white border-b border-slate-200 px-5 py-3">
        <div className="max-w-[1520px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-blue-600">
                Multi-Line &amp; Mixed-Model Data Input
              </div>
              <input
                type="text"
                aria-label="Multi-Line Project Title"
                value={network.name}
                onChange={(e) =>
                  onUpdateNetwork({
                    ...network,
                    name: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="text-sm font-extrabold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none py-0.5 w-80 max-w-full"
              />
            </div>

            <div className="h-6 w-px bg-slate-200 hidden md:block" />

            <div
              role="tablist"
              aria-label="Multi-Line Input Sections"
              className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs font-semibold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={section === 'matrix'}
                onClick={() => setSection('matrix')}
                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  section === 'matrix'
                    ? 'bg-white text-slate-900 font-bold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Network &amp; Station Matrix
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={section === 'simulator'}
                onClick={() => setSection('simulator')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  section === 'simulator'
                    ? 'bg-white text-slate-900 font-bold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 text-blue-600" />
                <span>What-If Simulator</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadExcel}
              className="hidden"
              aria-label="Import Multi-Line Excel"
            />
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              <span>Multi-Line Template</span>
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-blue-600" />
              <span>Upload Excel</span>
            </button>
            <button
              type="button"
              onClick={() => downloadMultiLineExcel(network)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Export (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={onOpenDiagram}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>View VSM Diagram</span>
            </button>
          </div>
        </div>

        {/* Roll-Up Policy & Summary Strip inside Data Input */}
        <div className="max-w-[1520px] mx-auto mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-semibold">
              <span>VA Roll-Up:</span>
              <select
                value={network.options.vaRollUpMode}
                onChange={(e) =>
                  handleToggleOption({ vaRollUpMode: e.target.value as VaRollUpMode })
                }
                className="text-[11px] font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded px-2 py-0.5"
              >
                <option value="sum_all">Sum All Lines (Total Work Content)</option>
                <option value="critical_path">Critical Path Only</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 font-semibold">
              <span>Parallel LT:</span>
              <select
                value={network.options.parallelLeadTimeMode}
                onChange={(e) =>
                  handleToggleOption({
                    parallelLeadTimeMode: e.target.value as ParallelLeadTimeMode,
                  })
                }
                className="text-[11px] font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded px-2 py-0.5"
              >
                <option value="critical_path">Max Branch (Critical Path)</option>
                <option value="demand_weighted">Demand-Weighted Avg</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={network.options.yieldAdjustedDemand}
                onChange={(e) =>
                  handleToggleOption({ yieldAdjustedDemand: e.target.checked })
                }
                className="accent-blue-600 rounded"
              />
              <span>Yield-Adjusted Demand</span>
            </label>
          </div>

          <div className="font-mono tabular-nums text-slate-700">
            Takt <strong className="text-slate-900">{roundTo(evaluation.summary.customerTaktSec, 1)}s</strong> · LT{' '}
            <strong className="text-slate-900">{roundTo(evaluation.summary.combinedLeadTimeDays, 2)}d</strong> · VA{' '}
            <strong className="text-emerald-700">{roundTo(evaluation.summary.combinedVaSec, 1)}s</strong> · FTE{' '}
            <strong className="text-slate-900">{roundTo(evaluation.summary.totalWeightedFte, 2)}</strong>{' '}
            (Peak {roundTo(evaluation.summary.totalPeakShiftHeadcount, 1)})
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[1520px] mx-auto px-5 py-4 space-y-4">
        {importError && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{importError}</span>
          </div>
        )}
        {importSuccess && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-900">
            {importSuccess}
          </div>
        )}

        {section === 'matrix' ? (
          <MultiLineDataEditor
            network={network}
            evaluation={evaluation}
            initialSubTab="lines"
            onChangeNetwork={onUpdateNetwork}
          />
        ) : (
          <MultiLineWhatIfSimulator
            network={network}
            baselineEvaluation={evaluation}
            onCommitScenario={onUpdateNetwork}
          />
        )}
      </div>
    </div>
  );
};
