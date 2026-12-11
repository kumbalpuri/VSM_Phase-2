import React, { useState, useRef } from 'react';
import {
  FileSpreadsheet,
  X,
  FolderOpen,
  FilePlus2,
  RefreshCw,
  Save,
  Download,
  Upload,
  Unlink,
  CheckCircle2,
  AlertCircle,
  Table2,
  Laptop,
  Terminal,
  Copy,
  Check,
  HardDrive,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import { getNormalizedProjectCharter, getNormalizedSupplyChain } from '../utils/vsmMath';
import {
  EXCEL_SHEETS,
  downloadLocalLauncherScript,
  isFileSystemAccessAvailable,
} from '../services/excelDatabase';

export interface ServerExcelDbInfo {
  available: boolean;
  relativePath: string;
  filePath: string;
  lastModified: string | null;
  fileSizeBytes: number;
}

interface ExcelDatabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  maps: ValueStreamMap[];
  serverExcelDb: ServerExcelDbInfo;
  linkedFileName: string | null;
  rememberedFileName: string | null;
  autoSyncExcel: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  lastSyncedAt: string | null;
  syncError: string | null;
  isSyncing: boolean;
  onCreateNewExcelDb: () => Promise<void>;
  onConnectExistingExcelDb: (mode: 'replace' | 'merge') => Promise<void>;
  onReconnectRememberedDb: () => Promise<void>;
  onSaveToExcelNow: () => Promise<void>;
  onReloadFromExcel: () => Promise<void>;
  onDisconnectExcelDb: () => void;
  onImportExcelFile: (file: File, mode: 'replace' | 'merge') => Promise<void>;
  onDownloadExcelWorkbook: () => void;
  onDownloadExcelTemplate: () => void;
}

type ModalTab = 'database' | 'schema' | 'standalone';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExcelDatabaseModal: React.FC<ExcelDatabaseModalProps> = ({
  isOpen,
  onClose,
  maps,
  serverExcelDb,
  linkedFileName,
  rememberedFileName,
  autoSyncExcel,
  onToggleAutoSync,
  lastSyncedAt,
  syncError,
  isSyncing,
  onCreateNewExcelDb,
  onConnectExistingExcelDb,
  onReconnectRememberedDb,
  onSaveToExcelNow,
  onReloadFromExcel,
  onDisconnectExcelDb,
  onImportExcelFile,
  onDownloadExcelWorkbook,
  onDownloadExcelTemplate,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('database');
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const fsSupported = isFileSystemAccessAvailable();

  const totalProcesses = maps.reduce((acc, m) => acc + m.processes.length, 0);
  const totalBuffers = maps.reduce((acc, m) => acc + m.buffers.length, 0);
  const totalVendors = maps.reduce(
    (acc, m) => acc + getNormalizedSupplyChain(m.supplier).vendors.length,
    0
  );
  const totalRawMaterials = maps.reduce(
    (acc, m) => acc + getNormalizedSupplyChain(m.supplier).rawMaterials.length,
    0
  );
  const totalKaizens = maps.reduce((acc, m) => acc + m.kaizenBursts.length, 0);
  const totalCftMembers = maps.reduce(
    (acc, m) => acc + getNormalizedProjectCharter(m).cftTeam.length,
    0
  );
  const totalCustomNodes = maps.reduce((acc, m) => acc + (m.customNodes?.length || 0), 0);

  const schemaRows = [
    {
      sheet: EXCEL_SHEETS.DASHBOARD,
      rows: maps.length,
      role: 'Auto-Calculated KPI Report',
      columns:
        'map_id, title, takt_time_sec, total_lead_time_days, flow_efficiency_pce_pct, bottleneck_station',
    },
    {
      sheet: EXCEL_SHEETS.MAPS,
      rows: maps.length,
      role: 'Master VSM Table (Primary Key)',
      columns:
        'map_id, title, organization, state_type, daily_demand_units, shifts_per_day, hours_per_shift',
    },
    {
      sheet: EXCEL_SHEETS.PROCESSES,
      rows: totalProcesses,
      role: 'Production Steps',
      columns:
        'map_id, step_id, order, name, cycle_time_sec, changeover_sec, uptime_pct, quality_pct, operators',
    },
    {
      sheet: EXCEL_SHEETS.BUFFERS,
      rows: totalBuffers,
      role: 'WIP Inventory Buffers',
      columns:
        'map_id, buffer_id, after_process_id, wip_quantity, calculated_days, flow_type, kanban_cards',
    },
    {
      sheet: EXCEL_SHEETS.VENDORS,
      rows: totalVendors,
      role: 'Upstream Suppliers & Vendors',
      columns:
        'map_id, vendor_id, vendor_name, procurement_wait_days, delivery_lead_time_days, transport_mode',
    },
    {
      sheet: EXCEL_SHEETS.RAW_MATERIALS,
      rows: totalRawMaterials,
      role: 'Raw Material Inventory',
      columns: 'map_id, material_id, material_name, vendor_name, stock_units, unit_of_measure',
    },
    {
      sheet: EXCEL_SHEETS.KAIZEN,
      rows: totalKaizens,
      role: 'Kaizen Improvement Events',
      columns:
        'map_id, kaizen_id, node_name, title, waste_category, priority, status, owner, expected_gain',
    },
    {
      sheet: EXCEL_SHEETS.CFT_TEAM,
      rows: totalCftMembers,
      role: 'CFT Team Formation',
      columns: 'map_id, member_id, department, member_names, role, contact',
    },
    {
      sheet: EXCEL_SHEETS.CUSTOM_NODES,
      rows: totalCustomNodes,
      role: 'Lean Floor Canvas Symbols',
      columns: 'map_id, node_id, symbol_type, label, sub_label, x, y',
    },
  ];

  const handleCopyCommand = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCmd(key);
    setTimeout(() => setCopiedCmd(null), 1800);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await onImportExcelFile(file, importMode);
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight leading-tight">
                Excel Database &amp; Standalone Local Storage
              </h2>
              <p className="text-xs text-slate-300">
                All data saves automatically to{' '}
                <span className="font-mono text-emerald-300 font-semibold">
                  {serverExcelDb.relativePath}
                </span>{' '}
                — no separate database or cloud hosting required
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-6 text-xs font-bold shrink-0">
          <button
            onClick={() => setActiveTab('database')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'database'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel Database File</span>
          </button>

          <button
            onClick={() => setActiveTab('schema')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'schema'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>Workbook Tables (9 Sheets)</span>
          </button>

          <button
            onClick={() => setActiveTab('standalone')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'standalone'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            <span>Run Locally on PC</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {/* ==================== TAB 1: EXCEL DATABASE ==================== */}
          {activeTab === 'database' && (
            <>
              {/* Constant Built-In Excel Folder Database Card */}
              {serverExcelDb.available ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <HardDrive className="w-4.5 h-4.5" />
                      </div>
                      <div className="space-y-1">
                        <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                          <span>Automatic Constant Excel File</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        </div>
                        <div className="font-mono text-xs font-bold text-emerald-900 bg-white/90 border border-emerald-200 rounded-md px-2.5 py-1 inline-block">
                          {serverExcelDb.relativePath}
                        </div>
                        {serverExcelDb.filePath && (
                          <div className="text-[11px] text-slate-600 font-mono break-all">
                            Full location: {serverExcelDb.filePath}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-600">
                          {lastSyncedAt
                            ? `Last saved: ${new Date(lastSyncedAt).toLocaleString()}`
                            : 'Ready'}
                          {' · '}
                          <span className="font-mono font-semibold">{maps.length} VSMs</span>
                          {serverExcelDb.fileSizeBytes > 0 && (
                            <>
                              {' · '}
                              <span className="font-mono">
                                {formatBytes(serverExcelDb.fileSizeBytes)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={onSaveToExcelNow}
                        disabled={isSyncing}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSyncing ? 'Saving...' : 'Save Now'}</span>
                      </button>

                      <button
                        onClick={onReloadFromExcel}
                        disabled={isSyncing}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold transition-colors disabled:opacity-50"
                        title="Read latest edits made directly in Microsoft Excel"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reload from Excel</span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-emerald-200/80 text-[11px] text-slate-700 leading-relaxed">
                    Every change you make in VSM Studio is written automatically into{' '}
                    <span className="font-mono font-bold text-slate-900">
                      Excel/VSM_Database.xlsx
                    </span>{' '}
                    and loaded automatically on your next run. You do not need to manually connect
                    Excel. If you edit the file directly in Microsoft Excel, close Excel and click{' '}
                    <span className="font-bold">Reload from Excel</span>.
                  </div>
                </div>
              ) : linkedFileName ? (
                /* Standalone single-file HTML mode with File System Access handle */
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      <div>
                        <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                          <span>Linked Local File:</span>
                          <span className="font-mono text-emerald-800">{linkedFileName}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          {lastSyncedAt
                            ? `Last written to disk at ${new Date(lastSyncedAt).toLocaleTimeString()}`
                            : 'Connected for direct read/write sync'}
                          {' · '}
                          <span className="font-mono font-semibold">{maps.length} VSMs</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={onSaveToExcelNow}
                        disabled={isSyncing}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSyncing ? 'Saving...' : 'Save Now'}</span>
                      </button>

                      <button
                        onClick={onReloadFromExcel}
                        disabled={isSyncing}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reload from Excel</span>
                      </button>

                      <button
                        onClick={onDisconnectExcelDb}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-white border border-transparent hover:border-slate-200 transition-colors"
                        title="Disconnect local Excel file"
                      >
                        <Unlink className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none text-slate-800 font-semibold">
                      <input
                        type="checkbox"
                        checked={autoSyncExcel}
                        onChange={(e) => onToggleAutoSync(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Auto-sync changes to {linkedFileName} whenever I edit a map</span>
                    </label>
                  </div>
                </div>
              ) : (
                <>
                  {rememberedFileName && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          Previously Linked Workbook:{' '}
                          <span className="font-mono text-blue-700">{rememberedFileName}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Click reconnect to restore direct read/write access to your local file.
                        </p>
                      </div>
                      <button
                        onClick={onReconnectRememberedDb}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reconnect {rememberedFileName}</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                          <FilePlus2 className="w-4 h-4 text-emerald-600" />
                          <span>Create &amp; Link Local Excel File</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                          Create <span className="font-mono font-semibold">VSM_Database.xlsx</span>{' '}
                          on your PC and bind it for automatic saving.
                        </p>
                      </div>
                      <button
                        onClick={onCreateNewExcelDb}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors"
                      >
                        <FilePlus2 className="w-4 h-4" />
                        <span>Create Local VSM_Database.xlsx</span>
                      </button>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                          <FolderOpen className="w-4 h-4 text-blue-600" />
                          <span>Open Existing Excel File</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                          Load an existing VSM Excel database from your PC.
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          if (fsSupported) {
                            onConnectExistingExcelDb(importMode);
                          } else {
                            fileInputRef.current?.click();
                          }
                        }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold transition-colors"
                      >
                        <FolderOpen className="w-4 h-4" />
                        <span>Open .xlsx Workbook</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {syncError && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">{syncError}</div>
                </div>
              )}

              {/* Import / Backup / Template Tools */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900 text-xs">
                    Excel Backup, Import &amp; Starter Template
                  </span>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="text-slate-500">Import mode:</span>
                    <label className="flex items-center gap-1 cursor-pointer font-semibold text-slate-700">
                      <input
                        type="radio"
                        name="excelImportMode"
                        checked={importMode === 'replace'}
                        onChange={() => setImportMode('replace')}
                      />
                      <span>Replace all</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer font-semibold text-slate-700">
                      <input
                        type="radio"
                        name="excelImportMode"
                        checked={importMode === 'merge'}
                        onChange={() => setImportMode('merge')}
                      />
                      <span>Merge</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    onClick={onDownloadExcelWorkbook}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Download Copy (.xlsx)</span>
                  </button>

                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-blue-600" />
                    <span>Import Another .xlsx</span>
                  </button>

                  <button
                    onClick={onDownloadExcelTemplate}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
                    <span>Blank Template</span>
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>
            </>
          )}

          {/* ==================== TAB 2: WORKBOOK SCHEMA ==================== */}
          {activeTab === 'schema' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                <span className="font-mono font-bold text-emerald-800">
                  Excel/VSM_Database.xlsx
                </span>{' '}
                stores all Value Stream data across 8 relational tabs linked by{' '}
                <span className="font-mono font-bold text-slate-900">map_id</span>. You can open it
                directly in Microsoft Excel, edit rows, save &amp; close Excel, and click{' '}
                <span className="font-bold text-slate-900">Reload from Excel</span>.
              </p>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 px-3.5">Worksheet Tab</th>
                      <th className="py-2.5 px-3 text-right">Rows</th>
                      <th className="py-2.5 px-3.5">Purpose</th>
                      <th className="py-2.5 px-3.5">Key Columns</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {schemaRows.map((item) => (
                      <tr key={item.sheet} className="bg-white hover:bg-slate-50">
                        <td className="py-2.5 px-3.5 font-mono font-bold text-emerald-800 whitespace-nowrap">
                          {item.sheet}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-700 tabular-nums">
                          {item.rows}
                        </td>
                        <td className="py-2.5 px-3.5 font-semibold text-slate-800 whitespace-nowrap">
                          {item.role}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-[11px] text-slate-500">
                          {item.columns}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  onClick={onDownloadExcelTemplate}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Download Starter Template (.xlsx)</span>
                </button>
                <button
                  onClick={onDownloadExcelWorkbook}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download VSM_Database.xlsx</span>
                </button>
              </div>
            </div>
          )}

          {/* ==================== TAB 3: RUN LOCALLY ON PC ==================== */}
          {activeTab === 'standalone' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                  <Terminal className="w-4 h-4 text-emerald-600" />
                  <span>Recommended: Automatic Constant Excel Folder on Your PC</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Extract this project folder anywhere on your PC and double-click{' '}
                  <span className="font-mono font-bold text-slate-900">start-local.bat</span>{' '}
                  (Windows) or{' '}
                  <span className="font-mono font-bold text-slate-900">start-local.sh</span>{' '}
                  (Mac/Linux). Your data is stored automatically in{' '}
                  <span className="font-mono font-bold text-emerald-800">
                    Excel/VSM_Database.xlsx
                  </span>{' '}
                  inside the project folder — no cloud hosting, no external database, and zero
                  manual connecting. Every time you reopen the app, it loads your exact data from{' '}
                  <span className="font-mono font-semibold">Excel/VSM_Database.xlsx</span>.
                </p>

                <div className="flex items-center justify-between gap-2 bg-slate-900 text-emerald-300 font-mono text-xs px-3.5 py-2.5 rounded-lg">
                  <span>npm install &amp;&amp; npm run dev</span>
                  <button
                    onClick={() => handleCopyCommand('localdev', 'npm install && npm run dev')}
                    className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition-colors"
                    title="Copy command"
                  >
                    {copiedCmd === 'localdev' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={() => downloadLocalLauncherScript('windows')}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Windows Launcher (start-local.bat)</span>
                  </button>

                  <button
                    onClick={() => downloadLocalLauncherScript('mac-linux')}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Mac/Linux Launcher (start-local.sh)</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                  <Laptop className="w-4 h-4 text-blue-600" />
                  <span>Optional: Single Portable HTML File (No Node.js Needed After Build)</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Need to share a single offline file with a colleague who doesn&apos;t have Node.js?
                  Run:
                </p>

                <div className="flex items-center justify-between gap-2 bg-slate-900 text-sky-300 font-mono text-xs px-3.5 py-2.5 rounded-lg">
                  <span>npm run build:standalone</span>
                  <button
                    onClick={() => handleCopyCommand('standalone', 'npm run build:standalone')}
                    className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition-colors"
                    title="Copy command"
                  >
                    {copiedCmd === 'standalone' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <p className="text-[11px] text-slate-600">
                  Outputs{' '}
                  <span className="font-mono font-bold text-slate-900">
                    dist-standalone/index.html
                  </span>
                  , which runs standalone in any browser with manual `.xlsx` save/load.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span>
            {serverExcelDb.available
              ? `Auto-persisting every edit directly to ${serverExcelDb.relativePath}`
              : 'Local browser cache is also retained automatically alongside your Excel workbook.'}
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
