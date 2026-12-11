import React, { useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Printer,
  X,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import { SsmProject } from '../../../types/ssm';
import {
  downloadSsmKaizenPlan,
  downloadSsmProjectExcel,
} from '../excelService';
import { calculateSsmMetrics, compareSsmStates } from '../calculations';

interface SsmExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: SsmProject;
  svgElementId?: string;
}

function serializeSvgElement(svgEl: SVGSVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const innerG = clone.querySelector('g');
  // Reset zoom transform on export so full engineering sheet exports cleanly at 1:1
  if (innerG) {
    const outerRect = innerG.querySelector('rect');
    const w = Number(outerRect?.getAttribute('width') || 1440);
    const h = Number(outerRect?.getAttribute('height') || 960);
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
    innerG.setAttribute('transform', 'translate(0, 0) scale(1)');
  }
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return new XMLSerializer().serializeToString(clone);
}

export const SsmExportModal: React.FC<SsmExportModalProps> = ({
  isOpen,
  onClose,
  project,
  svgElementId = 'ssm-swimlane-svg',
}) => {
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  if (!isOpen) return null;

  const safeFile = (project.title || 'Service_SSM').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 44);
  const currentMetrics = calculateSsmMetrics(project.currentState);
  const comparison = project.futureState
    ? compareSsmStates(project.currentState, project.futureState)
    : null;

  const notify = (msg: string) => {
    setExportStatus(msg);
    setTimeout(() => setExportStatus(null), 3000);
  };

  const handleDownloadSvg = () => {
    const svgEl =
      (document.getElementById(svgElementId) as SVGSVGElement | null) ||
      (document.querySelector('svg[id^="ssm-"]') as SVGSVGElement | null);
    if (!svgEl) {
      notify('Open Step 6 or Step 7 map view first to capture SVG.');
      return;
    }
    const svgStr = serializeSvgElement(svgEl);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFile}_SSM_Map.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Downloaded SVG map.');
  };

  const handleDownloadPng = () => {
    const svgEl =
      (document.getElementById(svgElementId) as SVGSVGElement | null) ||
      (document.querySelector('svg[id^="ssm-"]') as SVGSVGElement | null);
    if (!svgEl) {
      notify('Open Step 6 or Step 7 map view first to capture PNG.');
      return;
    }
    const svgStr = serializeSvgElement(svgEl);
    const outerRect = svgEl.querySelector('g > rect');
    const w = Number(outerRect?.getAttribute('width') || 1440);
    const h = Number(outerRect?.getAttribute('height') || 960);

    const img = new Image();
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${safeFile}_SSM_Map.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        notify('Downloaded high-resolution PNG map.');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      notify('Could not render PNG in this browser; try SVG export.');
    };
    img.src = url;
  };

  const handlePrintExecutivePdf = () => {
    // Trigger native browser print-to-PDF cleanly without window.open (iFrame safe)
    onClose();
    setTimeout(() => {
      window.print();
    }, 200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 no-print">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold">Service SSM Export Deliverables</h3>
            <p className="text-[11px] text-slate-300 mt-0.5">
              #{project.trackingNumber} · {project.title} ({project.organization})
            </p>
          </div>
          <button
            type="button"
            aria-label="Close export modal"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {exportStatus && (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{exportStatus}</span>
            </div>
          )}

          {/* 1. 8-Sheet SSM Excel Workbooks */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-center gap-2 font-extrabold text-slate-900">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>1. Standardized 8-Sheet SSM Excel Workbooks (.xlsx)</span>
            </div>
            <p className="text-slate-600">
              Exports all 8 sheets (Service Profile, Roles, Steps, Handoffs, Systems, Kaizen Log, 22-col Charter, CFT Team).
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadSsmProjectExcel(project, 'current');
                  notify('Downloaded Current State SSM Excel (.xlsx).');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Current State SSM (.xlsx)</span>
              </button>
              <button
                type="button"
                disabled={!project.futureState}
                onClick={() => {
                  downloadSsmProjectExcel(project, 'future');
                  notify('Downloaded Future State SSM Excel (.xlsx).');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Future State SSM (.xlsx)</span>
              </button>
            </div>
          </div>

          {/* 2. Swimlane Map Image & Executive PDF Report */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-center gap-2 font-extrabold text-slate-900">
              <ImageIcon className="w-4 h-4 text-teal-600" />
              <span>2. Swimlane Map Image &amp; Printable Executive PDF Report</span>
            </div>
            <p className="text-slate-600">
              Current Lead Time: <strong className="font-mono">{currentMetrics.totalLeadTimeHrs}h</strong> · PCE: <strong className="font-mono">{currentMetrics.pcePct}%</strong>
              {comparison ? ` → Future: ${comparison.future.totalLeadTimeHrs}h (-${comparison.deltas.leadTimeReductionPct}%)` : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold"
              >
                <ImageIcon className="w-3.5 h-3.5 text-teal-700" />
                <span>Export Map PNG</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                <span>Export Map SVG</span>
              </button>
              <button
                type="button"
                onClick={handlePrintExecutivePdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Executive PDF Report</span>
              </button>
            </div>
          </div>

          {/* 3. Kaizen Action Plan Export */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-center gap-2 font-extrabold text-slate-900">
              <FileText className="w-4 h-4 text-amber-600" />
              <span>3. Kaizen Action Plan ({(project.futureState?.kaizenLog || project.currentState.kaizenLog).length} Actions)</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadSsmKaizenPlan(project, 'xlsx');
                  notify('Downloaded Kaizen Action Plan (.xlsx).');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Kaizen Plan (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadSsmKaizenPlan(project, 'csv');
                  notify('Downloaded Kaizen Action Plan (.csv).');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Kaizen Plan (.csv)</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
