import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Flame,
  Plus,
  Trash2,
  Edit3,
  Search,
  Download,
  X,
  Check,
  ExternalLink,
  Upload,
  FileText,
  FileCheck2,
} from 'lucide-react';
import { ValueStreamMap, KaizenBurst, WasteCategory } from '../types/vsm';

interface KaizenTrackerProps {
  map: ValueStreamMap;
  onUpdateMap: (updated: ValueStreamMap) => void;
  onSelectBurstOnMap?: (burst: KaizenBurst) => void;
}

const WASTE_OPTIONS: WasteCategory[] = [
  'Waiting',
  'Inventory',
  'Overproduction',
  'Overprocessing',
  'Transport',
  'Motion',
  'Defects',
];

function formatDateDisplay(val?: string): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}

export const KaizenTracker: React.FC<KaizenTrackerProps> = ({
  map,
  onUpdateMap,
  onSelectBurstOnMap,
}) => {
  const [filterWaste, setFilterWaste] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingBurst, setEditingBurst] = useState<KaizenBurst | null>(null);

  const defaultFormState = () => ({
    title: '',
    description: '',
    nodeName: map.processes[0]?.name || 'Raw Materials / Supplier',
    wasteCategory: 'Waiting' as WasteCategory,
    priority: 'high' as 'high' | 'medium' | 'low',
    status: 'identified' as KaizenBurst['status'],
    owner: '',
    targetDate: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    expectedGain: '',
    actionPlan: '',
    presentationFileName: '' as string | undefined,
    presentationDataUrl: '' as string | undefined,
  });

  const [formData, setFormData] = useState(defaultFormState);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);

  const kaizens = map.kaizenBursts;

  const filteredKaizens = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return kaizens.filter((k) => {
      if (filterWaste !== 'all' && k.wasteCategory !== filterWaste) return false;
      if (filterStatus !== 'all' && k.status !== filterStatus) return false;
      if (filterPriority !== 'all' && k.priority !== filterPriority) return false;
      if (!q) return true;
      return (
        k.title.toLowerCase().includes(q) ||
        k.description.toLowerCase().includes(q) ||
        (k.actionPlan || '').toLowerCase().includes(q) ||
        k.owner.toLowerCase().includes(q) ||
        k.nodeName.toLowerCase().includes(q) ||
        k.expectedGain.toLowerCase().includes(q) ||
        (k.presentationFileName || '').toLowerCase().includes(q)
      );
    });
  }, [kaizens, filterWaste, filterStatus, filterPriority, searchQuery]);

  const counts = useMemo(() => {
    const total = kaizens.length;
    const identified = kaizens.filter((k) => k.status === 'identified').length;
    const inProgress = kaizens.filter((k) => k.status === 'in-progress').length;
    const implemented = kaizens.filter((k) => k.status === 'implemented').length;
    const withPresentation = kaizens.filter((k) => Boolean(k.presentationDataUrl)).length;
    return { total, identified, inProgress, implemented, withPresentation };
  }, [kaizens]);

  const openAddModal = () => {
    setEditingBurst(null);
    setFormData(defaultFormState());
    setIsModalOpen(true);
  };

  const openEditModal = (k: KaizenBurst) => {
    setEditingBurst(k);
    setFormData({
      title: k.title,
      description: k.description,
      nodeName: k.nodeName,
      wasteCategory: k.wasteCategory,
      priority: k.priority,
      status: k.status,
      owner: k.owner,
      targetDate: k.targetDate,
      expectedGain: k.expectedGain,
      actionPlan: k.actionPlan || '',
      presentationFileName: k.presentationFileName,
      presentationDataUrl: k.presentationDataUrl,
    });
    setIsModalOpen(true);
  };

  const handleFileAttachmentChange = (file: File) => {
    if (!file) return;
    setIsUploadingFile(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target?.result as string;
      let storedUrl = dataUrl;
      let storedFileName = file.name;

      // Persist file to local server disk (Excel/Kaizen_Presentations/) when running locally
      // so Excel/VSM_Database.xlsx only stores a short URL and never hits Excel's 32KB cell limit
      try {
        const res = await fetch('/api/kaizen-files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: file.name,
            dataBase64: dataUrl,
          }),
        });
        if (res.ok) {
          const uploaded = await res.json();
          if (uploaded.success && typeof uploaded.url === 'string') {
            storedUrl = uploaded.url;
            storedFileName = uploaded.fileName || file.name;
          }
        }
      } catch {
        // Standalone HTML mode without server — keep client data URL fallback
      }

      setFormData((prev) => ({
        ...prev,
        presentationFileName: storedFileName,
        presentationDataUrl: storedUrl,
      }));
      setIsUploadingFile(false);
    };
    reader.onerror = () => {
      setIsUploadingFile(false);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAttachment = () => {
    setFormData((prev) => ({
      ...prev,
      presentationFileName: undefined,
      presentationDataUrl: undefined,
    }));
  };

  const handleSaveBurst = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) return;

    const matchedProcessId =
      map.processes.find((p) => p.name === formData.nodeName)?.id ||
      (editingBurst ? editingBurst.nodeId : 'general');

    if (editingBurst) {
      const updated = kaizens.map((k) =>
        k.id === editingBurst.id
          ? {
              ...k,
              ...formData,
              nodeId: matchedProcessId,
              owner: formData.owner.trim() || 'Unassigned',
              presentationFileName: formData.presentationFileName || undefined,
              presentationDataUrl: formData.presentationDataUrl || undefined,
            }
          : k
      );
      onUpdateMap({ ...map, kaizenBursts: updated });
    } else {
      const newBurst: KaizenBurst = {
        id: `kz-${Date.now()}`,
        nodeId: matchedProcessId,
        nodeName: formData.nodeName,
        title: formData.title.trim(),
        description: formData.description.trim(),
        wasteCategory: formData.wasteCategory,
        priority: formData.priority,
        status: formData.status,
        owner: formData.owner.trim() || 'Unassigned',
        targetDate: formData.targetDate,
        expectedGain: formData.expectedGain.trim(),
        actionPlan: formData.actionPlan.trim(),
        presentationFileName: formData.presentationFileName || undefined,
        presentationDataUrl: formData.presentationDataUrl || undefined,
        createdAt: new Date().toISOString(),
      };
      onUpdateMap({ ...map, kaizenBursts: [newBurst, ...kaizens] });
    }

    setIsModalOpen(false);
    setEditingBurst(null);
  };

  const handleDelete = (id: string) => {
    onUpdateMap({
      ...map,
      kaizenBursts: kaizens.filter((k) => k.id !== id),
    });
  };

  const handleStatusChange = (id: string, newStatus: KaizenBurst['status']) => {
    onUpdateMap({
      ...map,
      kaizenBursts: kaizens.map((k) => (k.id === id ? { ...k, status: newStatus } : k)),
    });
  };

  const handlePriorityChange = (id: string, newPriority: KaizenBurst['priority']) => {
    onUpdateMap({
      ...map,
      kaizenBursts: kaizens.map((k) => (k.id === id ? { ...k, priority: newPriority } : k)),
    });
  };

  const handleDownloadAttachment = (k: KaizenBurst) => {
    if (!k.presentationDataUrl) return;
    const url = k.presentationDataUrl.trim();
    const isSafeUrl =
      url.startsWith('/api/kaizen-files/') ||
      url.startsWith('data:application/') ||
      url.startsWith('data:image/') ||
      url.startsWith('data:text/plain');
    if (!isSafeUrl) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = k.presentationFileName || `Kaizen_${k.id}_Presentation.pptx`;
    a.click();
  };

  const handleExportExcel = () => {
    const headers = [
      '#',
      'Station / Node',
      'Kaizen Event Title',
      'Issue / Description',
      'Action Plan',
      'Waste (Muda)',
      'Priority',
      'Owner',
      'Target Date',
      'Expected Gain',
      'Status',
      'Presentation Attached',
    ];
    const rows = filteredKaizens.map((k, idx) => ({
      '#': idx + 1,
      'Station / Node': k.nodeName || '',
      'Kaizen Event Title': k.title || '',
      'Issue / Description': k.description || '',
      'Action Plan': k.actionPlan || '',
      'Waste (Muda)': k.wasteCategory || '',
      Priority: k.priority.toUpperCase(),
      Owner: k.owner || '',
      'Target Date': formatDateDisplay(k.targetDate),
      'Expected Gain': k.expectedGain || '',
      Status: k.status.replace('-', ' ').toUpperCase(),
      'Presentation Attached': k.presentationFileName ? `Yes (${k.presentationFileName})` : 'No',
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
    ws['!cols'] = [
      { wch: 5 },
      { wch: 22 },
      { wch: 28 },
      { wch: 32 },
      { wch: 28 },
      { wch: 16 },
      { wch: 10 },
      { wch: 18 },
      { wch: 14 },
      { wch: 26 },
      { wch: 14 },
      { wch: 30 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Kaizen_Events');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const blob = new Blob([new Uint8Array(out)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeTitle = map.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
    a.download = `Kaizen_Events_${safeTitle}_${new Date().toISOString().split('T')[0]}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Header & Summary Strip */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 space-y-4 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-600" />
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                Kaizen Event Table &amp; Presentation Upload
              </h1>
              <span className="text-xs font-semibold text-slate-500">
                — {map.title} ({map.stateType === 'future' ? 'Future State' : 'Current State'})
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Track waste elimination countermeasures, owners, expected gains, and upload team workshop presentation files (.pptx, .pdf) for each Kaizen activity.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Kaizen (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Kaizen Event</span>
            </button>
          </div>
        </div>

        {/* 5-Metric Strip + Search/Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Total Kaizen Events</div>
              <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                {counts.total}
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Identified</div>
              <div className="text-base font-bold text-slate-700 font-mono tabular-nums mt-0.5">
                {counts.identified}
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">In Progress</div>
              <div className="text-base font-bold text-amber-700 font-mono tabular-nums mt-0.5">
                {counts.inProgress}
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Implemented</div>
              <div className="text-base font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                {counts.implemented}
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-medium text-slate-500">Presentations Uploaded</div>
              <div className="text-base font-bold text-blue-700 font-mono tabular-nums mt-0.5">
                {counts.withPresentation} / {counts.total}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search station, event, file name, owner..."
                className="pl-8 pr-3 py-1.5 w-56 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              value={filterWaste}
              onChange={(e) => setFilterWaste(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="Filter by Waste Category"
            >
              <option value="all">All 7 Wastes</option>
              {WASTE_OPTIONS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>

            <select
              value={filterPriority}
              onChange={(e) => setFilterPriority(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="Filter by Priority"
            >
              <option value="all">All Priorities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="Filter by Status"
            >
              <option value="all">All Statuses</option>
              <option value="identified">Identified</option>
              <option value="in-progress">In Progress</option>
              <option value="implemented">Implemented</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main High-Density Kaizen Event Table */}
      <div className="flex-1 overflow-auto p-4">
        {filteredKaizens.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <div className="max-w-md text-center bg-white border border-slate-200 rounded-xl p-8 space-y-3">
              <Flame className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="text-sm font-semibold text-slate-900">
                {kaizens.length === 0
                  ? 'No Kaizen Events Logged Yet'
                  : 'No Matching Kaizen Events'}
              </h3>
              <p className="text-xs text-slate-500">
                {kaizens.length === 0
                  ? 'Add Kaizen events to record bottlenecks, countermeasures, owners, and attach workshop presentations.'
                  : 'Adjust your search query or filters to view other Kaizen events.'}
              </p>
              {kaizens.length === 0 ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Kaizen Event</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterWaste('all');
                    setFilterStatus('all');
                    setFilterPriority('all');
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-300 rounded-lg overflow-auto max-h-full">
            <table className="w-full border-collapse text-xs text-slate-800">
              <thead className="sticky top-0 z-10 bg-[#004677] text-white border-b border-slate-300">
                <tr>
                  <th className="border-r border-white/20 px-2.5 py-2.5 text-center font-semibold w-10">
                    #
                  </th>
                  <th className="border-r border-white/20 px-3 py-2.5 text-left font-semibold min-w-[160px]">
                    Station / Node
                  </th>
                  <th className="border-r border-white/20 px-3 py-2.5 text-left font-semibold min-w-[240px]">
                    Kaizen Event &amp; Countermeasure
                  </th>
                  <th className="border-r border-white/20 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap">
                    Waste (Muda)
                  </th>
                  <th className="border-r border-white/20 px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Priority
                  </th>
                  <th className="border-r border-white/20 px-2.5 py-2.5 text-left font-semibold whitespace-nowrap min-w-[110px]">
                    Owner
                  </th>
                  <th className="border-r border-white/20 px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Target Date
                  </th>
                  <th className="border-r border-white/20 px-3 py-2.5 text-left font-semibold min-w-[170px]">
                    Expected Gain
                  </th>
                  <th className="border-r border-white/20 px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                    Presentation File
                  </th>
                  <th className="border-r border-white/20 px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Status
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {filteredKaizens.map((k, idx) => (
                  <tr
                    key={k.id}
                    className={`${
                      idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'
                    } hover:bg-blue-50/40 transition-colors`}
                  >
                    <td className="border-r border-slate-200 px-2.5 py-2.5 text-center font-mono tabular-nums text-slate-500">
                      {idx + 1}
                    </td>

                    <td className="border-r border-slate-200 px-3 py-2.5 font-semibold text-slate-900">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="leading-snug">{k.nodeName || 'General'}</span>
                        {onSelectBurstOnMap && (
                          <button
                            type="button"
                            onClick={() => onSelectBurstOnMap(k)}
                            className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 shrink-0"
                            title="View on VSM Diagram"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>

                    <td className="border-r border-slate-200 px-3 py-2.5">
                      <div className="font-semibold text-slate-900 leading-snug">{k.title}</div>
                      {k.description && (
                        <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                          {k.description}
                        </div>
                      )}
                      {k.actionPlan && (
                        <div className="text-[11px] text-slate-500 mt-1">
                          <span className="font-semibold text-slate-700">Action:</span>{' '}
                          {k.actionPlan}
                        </div>
                      )}
                    </td>

                    <td className="border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap font-medium text-slate-700">
                      {k.wasteCategory}
                    </td>

                    <td className="border-r border-slate-200 px-2 py-2 text-center whitespace-nowrap">
                      <select
                        value={k.priority}
                        onChange={(e) =>
                          handlePriorityChange(k.id, e.target.value as KaizenBurst['priority'])
                        }
                        aria-label={`Priority for ${k.title}`}
                        className={`text-[11px] font-bold px-2 py-1 rounded border cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                          k.priority === 'high'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : k.priority === 'medium'
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </td>

                    <td className="border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap text-slate-800">
                      {k.owner || '—'}
                    </td>

                    <td className="border-r border-slate-200 px-2.5 py-2.5 text-center font-mono tabular-nums whitespace-nowrap text-slate-700">
                      {formatDateDisplay(k.targetDate)}
                    </td>

                    <td className="border-r border-slate-200 px-3 py-2.5 text-emerald-900 font-medium leading-snug">
                      {k.expectedGain || '—'}
                    </td>

                    {/* Presentation File Column */}
                    <td className="border-r border-slate-200 px-2.5 py-2 text-center whitespace-nowrap">
                      {k.presentationDataUrl ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(k)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 font-semibold transition-colors"
                          title={`Download attached presentation: ${k.presentationFileName || 'presentation.pptx'}`}
                        >
                          <FileCheck2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="max-w-[120px] truncate">
                            {k.presentationFileName || 'Presentation'}
                          </span>
                        </button>
                      ) : (
                        <span className="text-slate-400 italic">No file</span>
                      )}
                    </td>

                    <td className="border-r border-slate-200 px-2 py-2 text-center whitespace-nowrap">
                      <select
                        value={k.status}
                        onChange={(e) =>
                          handleStatusChange(k.id, e.target.value as KaizenBurst['status'])
                        }
                        aria-label={`Status for ${k.title}`}
                        className={`text-[11px] font-bold px-2 py-1 rounded border cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                          k.status === 'implemented'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : k.status === 'in-progress'
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-slate-100 border-slate-300 text-slate-700'
                        }`}
                      >
                        <option value="identified">Identified</option>
                        <option value="in-progress">In Progress</option>
                        <option value="implemented">Implemented</option>
                      </select>
                    </td>

                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(k)}
                          className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 transition-colors"
                          title="Edit Kaizen Event & Presentation"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(k.id)}
                          className="p-1.5 rounded border border-slate-200 text-slate-500 hover:bg-red-50 hover:border-red-300 hover:text-red-700 transition-colors"
                          title="Delete Kaizen Event"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Kaizen Event & Presentation Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingBurst ? 'Edit Kaizen Event & Presentation' : 'Add Kaizen Event & Presentation'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload workshop presentation files (.pptx, .pdf, .docx) for team review.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBurst} className="p-5 overflow-auto space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Kaizen Event Title
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., SMED Changeover Reduction on OP-85"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Target Station / Node
                  </label>
                  <select
                    value={formData.nodeName}
                    onChange={(e) => setFormData({ ...formData, nodeName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {map.processes.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                    <option value="Raw Materials / Supplier">Raw Materials / Supplier</option>
                    <option value="Finished Goods Warehouse">Finished Goods Warehouse</option>
                    <option value="Production Control & Scheduling">
                      Production Control &amp; Scheduling
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Waste (Muda)
                  </label>
                  <select
                    value={formData.wasteCategory}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        wasteCategory: e.target.value as WasteCategory,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {WASTE_OPTIONS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={formData.priority}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        priority: e.target.value as 'high' | 'medium' | 'low',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as KaizenBurst['status'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="identified">Identified</option>
                    <option value="in-progress">In Progress</option>
                    <option value="implemented">Implemented</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Owner</label>
                  <input
                    type="text"
                    placeholder="e.g., Production Lead"
                    value={formData.owner}
                    onChange={(e) => setFormData({ ...formData, owner: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Target Date</label>
                  <input
                    type="date"
                    value={formData.targetDate}
                    onChange={(e) => setFormData({ ...formData, targetDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Issue Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Describe the bottleneck, inventory buildup, or quality waste..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Countermeasure / Action Plan
                </label>
                <textarea
                  rows={2}
                  placeholder="Specific lean action steps to implement..."
                  value={formData.actionPlan}
                  onChange={(e) => setFormData({ ...formData, actionPlan: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Expected Gain / Target Metric
                </label>
                <input
                  type="text"
                  placeholder="e.g., Reduce C/O by 40%, cut WIP by 500 pcs"
                  value={formData.expectedGain}
                  onChange={(e) => setFormData({ ...formData, expectedGain: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Presentation File Upload Zone */}
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <label className="block font-semibold text-slate-700">
                  Kaizen Activity Presentation (.pptx, .pdf, .docx)
                </label>
                {formData.presentationFileName ? (
                  <div className="flex items-center justify-between p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900">
                    <div className="flex items-center gap-2 truncate">
                      <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="font-semibold truncate">
                        {formData.presentationFileName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer">
                        <span>Replace</span>
                        <input
                          type="file"
                          accept=".pptx,.ppt,.pdf,.docx,.doc,.xlsx"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              handleFileAttachmentChange(e.target.files[0]);
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleRemoveAttachment}
                        className="text-xs font-semibold text-red-600 hover:text-red-800"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-400 bg-slate-50 hover:bg-blue-50/40 cursor-pointer transition-colors group">
                    <div className="flex items-center gap-2 text-slate-600 group-hover:text-blue-700 font-semibold">
                      <Upload className="w-4 h-4" />
                      <span>Upload Presentation File</span>
                    </div>
                    <span className="text-[11px] text-slate-400 mt-0.5">
                      {isUploadingFile
                        ? 'Loading file...'
                        : 'Click to select PowerPoint, PDF, or Word document'}
                    </span>
                    <input
                      type="file"
                      accept=".pptx,.ppt,.pdf,.docx,.doc,.xlsx"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          handleFileAttachmentChange(e.target.files[0]);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploadingFile}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{editingBurst ? 'Save Changes' : 'Add Kaizen Event'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
