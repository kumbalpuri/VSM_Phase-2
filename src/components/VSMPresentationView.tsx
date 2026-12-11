import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Play,
  Download,
  FileDown,
  ChevronLeft,
  ChevronRight,
  X,
  Users,
  Plus,
  Trash2,
  GitBranch,
  Sliders,
  Check,
  Loader2,
  Maximize2,
  Sparkles,
} from 'lucide-react';
import type { CftTeamMember, ProjectCharter, ValueStreamMap } from '../types/vsm';
import {
  calculatePresentationKpis,
  compareVsmStates,
  DEFAULT_CFT_DEPARTMENTS,
  getNormalizedProjectCharter,
} from '../utils/vsmMath';
import {
  buildCoverWaveBannerSvgString,
  buildDmaicWheelSvgString,
  VSMDiagramSvg,
} from './VSMDiagramSvg';
import { exportVsmPresentationToPptx } from '../services/presentationExport';

interface VSMPresentationViewProps {
  currentMap: ValueStreamMap;
  futureMap: ValueStreamMap | null;
  hasDistinctFutureMap: boolean;
  onUpdateCurrent: (updated: ValueStreamMap) => void;
  onOpenWizard: () => void;
  onGoToProjects?: () => void;
}

type SlideKey =
  | 'cover'
  | 'content'
  | 'charter'
  | 'current-vsm'
  | 'future-vsm'
  | 'savings'
  | 'disclaimer';

interface SlideDescriptor {
  key: SlideKey;
  label: string;
  shortTitle: string;
  pageNumber: number;
}

const AGENDA_ITEMS = [
  'Project Basics',
  'Define',
  'Measure',
  'Analyze',
  'Improve',
  'Control',
  'Savings summary',
  'DMAIC summary',
];

export const VSMPresentationView: React.FC<VSMPresentationViewProps> = ({
  currentMap,
  futureMap,
  hasDistinctFutureMap,
  onUpdateCurrent,
  onOpenWizard,
  onGoToProjects,
}) => {
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [includeSavingsSlide, setIncludeSavingsSlide] = useState<boolean>(true);
  const [isSlideshowOpen, setIsSlideshowOpen] = useState<boolean>(false);
  const [isCharterDrawerOpen, setIsCharterDrawerOpen] = useState<boolean>(false);
  const [isExportingPptx, setIsExportingPptx] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const charter = useMemo(() => getNormalizedProjectCharter(currentMap), [currentMap]);
  const orgName = charter.disclaimerOrg || currentMap.organization || 'Enterprise Operations';
  const validFutureMap = hasDistinctFutureMap && futureMap ? futureMap : null;
  const currentKpis = useMemo(() => calculatePresentationKpis(currentMap), [currentMap]);
  const futureKpis = useMemo(
    () => (validFutureMap ? calculatePresentationKpis(validFutureMap) : null),
    [validFutureMap]
  );
  const comparison = useMemo(
    () => (validFutureMap ? compareVsmStates(currentMap, validFutureMap) : null),
    [currentMap, validFutureMap]
  );

  const coverBannerSvg = useMemo(() => buildCoverWaveBannerSvgString(), []);
  const dmaicWheelSvg = useMemo(() => buildDmaicWheelSvgString(), []);

  const slides: SlideDescriptor[] = useMemo(() => {
    const base: Array<{ key: SlideKey; label: string; shortTitle: string }> = [
      { key: 'cover', label: 'Cover Slide', shortTitle: 'Title & Cover' },
      { key: 'content', label: 'Content (DMAIC)', shortTitle: 'Agenda & DMAIC' },
      { key: 'charter', label: 'Project Details & CFT', shortTitle: 'Charter & CFT Team' },
      { key: 'current-vsm', label: 'VSM Current State', shortTitle: 'Current Dock-to-Dock' },
      { key: 'future-vsm', label: 'VSM Future State', shortTitle: 'Future Dock-to-Dock' },
    ];
    if (includeSavingsSlide) {
      base.push({
        key: 'savings',
        label: 'Kaizen & Savings',
        shortTitle: 'Savings & Action Plan',
      });
    }
    base.push({ key: 'disclaimer', label: 'Disclaimer', shortTitle: 'Confidentiality' });
    return base.map((item, idx) => ({ ...item, pageNumber: idx + 1 }));
  }, [includeSavingsSlide]);

  // Keep active index within bounds when toggling optional slide
  useEffect(() => {
    if (activeSlideIndex >= slides.length) {
      setActiveSlideIndex(Math.max(0, slides.length - 1));
    }
  }, [slides.length, activeSlideIndex]);

  const goPrev = useCallback(() => {
    setActiveSlideIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setActiveSlideIndex((prev) => Math.min(slides.length - 1, prev + 1));
  }, [slides.length]);

  // Keyboard navigation in slideshow or focused deck
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditingInput) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (isSlideshowOpen && e.key === ' ')) {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Escape' && isSlideshowOpen) {
        e.preventDefault();
        setIsSlideshowOpen(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSlideshowOpen, goNext, goPrev]);

  const handleOpenSlideshow = () => {
    setIsSlideshowOpen(true);
    try {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {
      // Fullscreen may be restricted inside an iframe; modal overlay still fills viewport cleanly
    }
  };

  const handleCloseSlideshow = () => {
    setIsSlideshowOpen(false);
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const handleDownloadPptx = async () => {
    setExportError(null);
    setIsExportingPptx(true);
    try {
      await exportVsmPresentationToPptx({
        currentMap,
        futureMap: hasDistinctFutureMap ? futureMap : null,
        includeSavingsSlide,
      });
    } catch (err: unknown) {
      setExportError(
        `PowerPoint export failed: ${(err as Error)?.message || 'Unexpected error'}`
      );
    } finally {
      setIsExportingPptx(false);
    }
  };

  const handleDownloadPdf = () => {
    setExportError(null);
    document.body.classList.add('vsm-printing-slides');

    const cleanup = () => {
      document.body.classList.remove('vsm-printing-slides');
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
    }, 80);
    // Fallback cleanup in case afterprint doesn't fire
    window.setTimeout(cleanup, 15000);
  };

  // Charter & CFT Team live update helpers (auto-saved directly to Excel/VSM_Database.xlsx)
  const updateCharter = (patch: Partial<ProjectCharter>) => {
    const nextCharter: ProjectCharter = {
      ...charter,
      ...patch,
    };
    onUpdateCurrent({
      ...currentMap,
      projectCharter: nextCharter,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUpdateCftMember = (id: string, patch: Partial<CftTeamMember>) => {
    const nextTeam = charter.cftTeam.map((m) => (m.id === id ? { ...m, ...patch } : m));
    updateCharter({ cftTeam: nextTeam });
  };

  const handleAddCftMember = (department = '') => {
    const newMember: CftTeamMember = {
      id: `cft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      department: department || 'Function',
      memberNames: '',
      role: 'Core Member',
    };
    updateCharter({ cftTeam: [...charter.cftTeam, newMember] });
  };

  const handleRemoveCftMember = (id: string) => {
    updateCharter({ cftTeam: charter.cftTeam.filter((m) => m.id !== id) });
  };

  // ============================================================================
  // SHARED SLIDE HEADER & FOOTER CHROME (MATCHING CORPORATE PDF TEMPLATE)
  // ============================================================================
  const renderSlideChrome = (
    pageNumber: number,
    runningHeader: string,
    children: React.ReactNode
  ) => (
    <div className="w-full h-full bg-white text-slate-900 flex flex-col justify-between relative overflow-hidden select-none">
      {/* Top Running Header */}
      <div className="flex items-center justify-between px-[3.5%] pt-[2.2%] pb-[0.8%] shrink-0">
        <div className="text-[clamp(8px,0.95vw,12px)] text-slate-500 font-medium truncate max-w-[70%]">
          {runningHeader}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-2 h-4 bg-[#0088CE] rounded-[1px]" />
          <span className="text-[clamp(9px,1.05vw,13px)] font-extrabold tracking-wide text-slate-900 uppercase">
            {orgName}
          </span>
        </div>
      </div>

      {/* Main Slide Body */}
      <div className="flex-1 px-[3.5%] pb-[1%] flex flex-col min-h-0 overflow-hidden">
        {children}
      </div>

      {/* Bottom Dotted Blue Footer */}
      <div className="shrink-0">
        <div className="w-full border-t-[1.5px] border-dotted border-[#004677]" />
        <div className="flex items-center justify-between px-[3.5%] py-[1%] text-[clamp(8px,0.85vw,11px)] text-slate-500">
          <span>© {orgName}</span>
          <span className="font-mono font-semibold text-slate-600">{pageNumber}</span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // SLIDE CONTENT RENDERER
  // ============================================================================
  const renderSlideByDescriptor = (desc: SlideDescriptor, isPrintMode = false) => {
    const year = new Date().getFullYear();

    switch (desc.key) {
      case 'cover':
        return (
          <div className="w-full h-full bg-white text-slate-900 flex flex-col justify-between overflow-hidden">
            {/* Top Geometric Navy Wave Banner (~60% height) */}
            <div
              className="w-full h-[59%] shrink-0 overflow-hidden [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
              dangerouslySetInnerHTML={{ __html: coverBannerSvg }}
            />

            {/* Lower White Title Region */}
            <div className="flex-1 px-[5%] pt-[3.5%] pb-[2.5%] flex flex-col justify-between">
              <div>
                <h1 className="text-[clamp(18px,2.5vw,36px)] font-extrabold text-slate-950 tracking-tight leading-tight">
                  Project Title : {currentMap.title}
                </h1>
                <p className="mt-1.5 text-[clamp(10px,1.15vw,15px)] text-slate-600 font-medium">
                  {currentMap.trackingNumber ? `Tracking #${currentMap.trackingNumber}  |  ` : ''}
                  {currentMap.productFamily || 'Value Stream Transformation'}
                  {charter.workshopDate ? `  |  ${charter.workshopDate}` : ''}
                </p>
              </div>

              <div className="flex items-end justify-between">
                <div className="text-[clamp(9px,0.9vw,12px)] text-slate-500 font-medium">
                  Process Owner:{' '}
                  <span className="font-bold text-slate-800">{charter.processOwner}</span>
                </div>
                <div className="text-[clamp(8px,0.9vw,11px)] font-bold tracking-[0.22em] text-[#004677] uppercase">
                  Lean Operational Excellence
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-6 bg-[#0088CE] rounded-[1px]" />
                  <span className="text-[clamp(11px,1.35vw,18px)] font-extrabold tracking-wide text-slate-900 uppercase">
                    {orgName}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );

      case 'content':
        return renderSlideChrome(
          desc.pageNumber,
          currentMap.title,
          <div className="flex-1 flex flex-col min-h-0">
            <h2 className="text-[clamp(16px,2.1vw,28px)] font-extrabold text-slate-950 mb-[2%]">
              Content
            </h2>
            <div className="flex-1 grid grid-cols-12 gap-6 items-center min-h-0">
              {/* Left Ruled Agenda List */}
              <div className="col-span-7 flex flex-col justify-center">
                <div className="border-t border-b border-slate-800 py-[3.5%] px-[4%] space-y-[2.2%]">
                  {AGENDA_ITEMS.map((item) => (
                    <div
                      key={item}
                      className="text-[clamp(11px,1.3vw,18px)] font-medium text-slate-900 leading-snug"
                    >
                      {item}
                    </div>
                  ))}
                </div>
              </div>

              {/* Right 5-Segment DMAIC Wheel */}
              <div className="col-span-5 flex items-center justify-center h-full max-h-[90%]">
                <div
                  className="w-[78%] aspect-square [&>svg]:w-full [&>svg]:h-full"
                  dangerouslySetInnerHTML={{ __html: dmaicWheelSvg }}
                />
              </div>
            </div>
          </div>
        );

      case 'charter':
        return renderSlideChrome(
          desc.pageNumber,
          currentMap.title,
          <div className="flex-1 flex flex-col min-h-0">
            <h2 className="text-[clamp(15px,1.9vw,25px)] font-extrabold text-slate-950 mb-[1.5%] truncate">
              {charter.workshopTitle || `VSM workshop : ${orgName} ${charter.workshopDate || ''}`}
            </h2>

            {/* Corporate Project Details & CFT Table */}
            <div className="flex-1 flex flex-col border border-white overflow-hidden">
              <div className="bg-[#004677] text-white text-center font-bold py-[0.8%] text-[clamp(10px,1.15vw,15px)] tracking-wide shrink-0">
                Project Details
              </div>

              <div className="flex-1 grid grid-rows-[auto_auto_auto_auto_1fr] divide-y divide-white text-[clamp(9px,1.02vw,13.5px)] min-h-0">
                {/* Row 1: Project Description */}
                <div className="grid grid-cols-12 bg-[#D9DDE4]">
                  <div className="col-span-3 px-3 py-[1.1%] font-semibold text-slate-900 border-r border-white">
                    Project Description
                  </div>
                  <div className="col-span-9 px-3 py-[1.1%] text-slate-900 leading-snug">
                    {charter.projectDescription || '-'}
                  </div>
                </div>

                {/* Row 2: Problem Statement */}
                <div className="grid grid-cols-12 bg-[#ECEFF4]">
                  <div className="col-span-3 px-3 py-[1.1%] font-semibold text-slate-900 border-r border-white">
                    Problem Statement
                  </div>
                  <div className="col-span-9 px-3 py-[1.1%] text-slate-900 leading-snug">
                    {charter.problemStatement || '-'}
                  </div>
                </div>

                {/* Row 3: Process Owner */}
                <div className="grid grid-cols-12 bg-[#D9DDE4]">
                  <div className="col-span-3 px-3 py-[1.1%] font-semibold text-slate-900 border-r border-white">
                    Process Owner
                  </div>
                  <div className="col-span-9 px-3 py-[1.1%] font-semibold text-slate-900">
                    {charter.processOwner || '-'}
                  </div>
                </div>

                {/* Row 4: Expected Business Results */}
                <div className="grid grid-cols-12 bg-[#ECEFF4]">
                  <div className="col-span-3 px-3 py-[1.1%] font-semibold text-slate-900 border-r border-white">
                    Expected Business Results
                  </div>
                  <div className="col-span-9 px-3 py-[1.1%] text-slate-900 leading-snug">
                    {charter.expectedBusinessResults || '-'}
                  </div>
                </div>

                {/* Row 5: Team (CFT) */}
                <div className="grid grid-cols-12 bg-[#D9DDE4] min-h-0 overflow-hidden">
                  <div className="col-span-3 px-3 py-[1.2%] font-semibold text-slate-900 border-r border-white">
                    Team (CFT)
                  </div>
                  <div className="col-span-9 px-3 py-[1.1%] text-slate-900 overflow-hidden">
                    {charter.cftTeam.length === 0 ? (
                      <span className="text-slate-500 italic">No CFT members added yet.</span>
                    ) : (
                      <div
                        className={`grid gap-x-6 gap-y-0.5 ${
                          charter.cftTeam.length > 7 ? 'grid-cols-2' : 'grid-cols-1'
                        }`}
                      >
                        {charter.cftTeam.map((member) => (
                          <div
                            key={member.id}
                            className="flex items-baseline gap-2 leading-snug font-mono text-[clamp(8.5px,0.96vw,13px)]"
                          >
                            <span className="w-[105px] shrink-0 font-bold text-slate-900 truncate">
                              {member.department || 'Function'}
                            </span>
                            <span className="text-slate-600">-</span>
                            <span className="font-sans font-medium text-slate-900 truncate">
                              {member.memberNames?.trim() || 'TBD'}
                              {member.role && member.role !== 'Core Member' ? (
                                <span className="text-slate-600 text-[0.88em]">
                                  {' '}
                                  ({member.role})
                                </span>
                              ) : null}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );

      case 'current-vsm':
        return renderSlideChrome(
          desc.pageNumber,
          currentMap.title,
          <div className="flex-1 flex flex-col min-h-0">
            <h2 className="text-[clamp(14px,1.8vw,24px)] font-extrabold text-slate-950 mb-[0.8%] truncate">
              VSM Current State {currentMap.title} ( Dock-to-Dock)
            </h2>

            {/* Executive Dock-to-Dock KPI Summary Block */}
            <div className="grid grid-cols-12 gap-y-0.5 text-[clamp(8.5px,0.98vw,13px)] text-slate-900 mb-[1%] shrink-0">
              <div className="col-span-3 font-medium text-slate-700">Customer T/T :</div>
              <div className="col-span-9 font-bold tabular-nums">
                {currentKpis.taktTimeSeconds} sec ({year}) , CT : {currentKpis.maxCycleTimeSeconds}{' '}
                sec , OEE {currentKpis.avgOeePercent}%
              </div>

              <div className="col-span-3 font-medium text-slate-700">Lead Time:</div>
              <div className="col-span-9 font-bold tabular-nums">
                {currentKpis.leadTimeDays} days
              </div>

              <div className="col-span-3 font-medium text-slate-700">Highest Inventory:</div>
              <div className="col-span-9 font-medium tabular-nums">
                {currentKpis.highestInventoryLabel}{' '}
                <span className="font-bold ml-1.5">
                  {currentKpis.highestInventoryUnits.toLocaleString()} pcs (
                  {currentKpis.highestInventoryDays} days)
                </span>
              </div>

              <div className="col-span-3 font-medium text-slate-700">Processing Time:</div>
              <div className="col-span-9 font-medium tabular-nums">
                {currentKpis.totalProcessTimeSeconds} seconds
              </div>

              <div className="col-span-3 font-medium text-slate-700">FPY:</div>
              <div className="col-span-9 font-medium tabular-nums">
                {currentKpis.rolledFpyPercent}%
              </div>
            </div>

            {/* Framed Dock-to-Dock VSM Diagram */}
            <div className="flex-1 min-h-0 w-full flex items-center justify-center [&>div>svg]:w-full [&>div>svg]:h-full [&>div>svg]:max-h-full">
              <VSMDiagramSvg map={currentMap} />
            </div>
          </div>
        );

      case 'future-vsm':
        return renderSlideChrome(
          desc.pageNumber,
          currentMap.title,
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-3 mb-[0.8%] shrink-0">
              <h2 className="text-[clamp(14px,1.8vw,24px)] font-extrabold text-slate-950 truncate">
                VSM Future State {validFutureMap ? validFutureMap.title : currentMap.title} ( Dock-to-Dock)
              </h2>
            </div>

            {validFutureMap && futureKpis && comparison ? (
              <>
                {/* Executive Dock-to-Dock KPI Summary Block */}
                <div className="grid grid-cols-12 gap-y-0.5 text-[clamp(8.5px,0.98vw,13px)] text-slate-900 mb-[1%] shrink-0">
                  <div className="col-span-3 font-medium text-slate-700">Customer T/T :</div>
                  <div className="col-span-9 font-bold tabular-nums">
                    {futureKpis.taktTimeSeconds} sec ({year}) , CT :{' '}
                    {futureKpis.maxCycleTimeSeconds} sec , OEE {futureKpis.avgOeePercent}%
                  </div>

                  <div className="col-span-3 font-medium text-slate-700">Lead Time:</div>
                  <div className="col-span-9 font-bold tabular-nums text-emerald-800">
                    {futureKpis.leadTimeDays} days
                    {comparison.deltas.leadTimeReductionPercent > 0 && (
                      <span className="ml-2 text-emerald-700 font-semibold">
                        (-{comparison.deltas.leadTimeReductionPercent}% vs Current)
                      </span>
                    )}
                  </div>

                  <div className="col-span-3 font-medium text-slate-700">Highest Inventory:</div>
                  <div className="col-span-9 font-medium tabular-nums">
                    {futureKpis.highestInventoryLabel}{' '}
                    <span className="font-bold ml-1.5">
                      {futureKpis.highestInventoryUnits.toLocaleString()} pcs (
                      {futureKpis.highestInventoryDays} days)
                    </span>
                  </div>

                  <div className="col-span-3 font-medium text-slate-700">Processing Time:</div>
                  <div className="col-span-9 font-medium tabular-nums">
                    {futureKpis.totalProcessTimeSeconds} seconds
                  </div>

                  <div className="col-span-3 font-medium text-slate-700">FPY:</div>
                  <div className="col-span-9 font-medium tabular-nums">
                    {futureKpis.rolledFpyPercent}%
                  </div>
                </div>

                {/* Framed Future State Dock-to-Dock VSM Diagram */}
                <div className="flex-1 min-h-0 w-full flex items-center justify-center [&>div>svg]:w-full [&>div>svg]:h-full [&>div>svg]:max-h-full">
                  <VSMDiagramSvg map={validFutureMap} />
                </div>
              </>
            ) : (
              <div className="flex-1 min-h-0 flex items-center justify-center">
                <div className="max-w-lg w-full rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/90 px-8 py-10 text-center space-y-3">
                  <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                    <GitBranch className="w-6 h-6" />
                  </div>
                  {currentMap.trackingNumber && (
                    <div className="inline-flex items-center px-2.5 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-extrabold tracking-wider">
                      Tracking #{currentMap.trackingNumber}
                    </div>
                  )}
                  <h3 className="text-[clamp(15px,1.7vw,22px)] font-extrabold text-slate-900">
                    Future state not available
                  </h3>
                  <p className="text-[clamp(10px,1.05vw,13.5px)] text-slate-600 leading-relaxed">
                    A linked Future State VSM has not yet been built for &ldquo;{currentMap.title}&rdquo;. Create or upload the Future State from the Projects list to include it in this presentation.
                  </p>
                  {!isPrintMode && !isSlideshowOpen && onGoToProjects && (
                    <div className="pt-2 no-print">
                      <button
                        type="button"
                        onClick={onGoToProjects}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004677] hover:bg-[#00355b] text-white text-xs font-bold shadow-xs transition-colors"
                      >
                        <span>Go to Projects List</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );

      case 'savings': {
        const allKaizens = [
          ...currentMap.kaizenBursts,
          ...(validFutureMap
            ? validFutureMap.kaizenBursts.filter(
                (fk) => !currentMap.kaizenBursts.some((ck) => ck.id === fk.id)
              )
            : []),
        ];
        const kaizenList = allKaizens.slice(0, 8);
        return renderSlideChrome(
          desc.pageNumber,
          currentMap.title,
          <div className="flex-1 flex flex-col min-h-0">
            <h2 className="text-[clamp(14px,1.8vw,24px)] font-extrabold text-slate-950 mb-[1.5%] truncate">
              Kaizen Action Plan &amp; Savings Summary (Improve / Control)
            </h2>

            {/* 4 Executive Impact Metric Cards */}
            <div className="grid grid-cols-4 gap-3 mb-[1.8%] shrink-0">
              <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                <div className="text-[clamp(7.5px,0.75vw,10px)] font-bold uppercase tracking-wider text-slate-500">
                  Lead Time Reduction
                </div>
                {comparison ? (
                  <>
                    <div className="text-[clamp(13px,1.5vw,21px)] font-extrabold text-[#004677] tabular-nums mt-0.5">
                      {comparison.deltas.leadTimeDaysReduction >= 0 ? '-' : '+'}
                      {Math.abs(comparison.deltas.leadTimeDaysReduction)} days
                    </div>
                    <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                      {comparison.current.leadTimeDays}d → {comparison.future.leadTimeDays}d (
                      {comparison.deltas.leadTimeReductionPercent}%)
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[clamp(11px,1.15vw,15px)] font-extrabold text-amber-700 mt-1">
                      Future state not available
                    </div>
                    <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                      Current: {currentKpis.leadTimeDays} days
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                <div className="text-[clamp(7.5px,0.75vw,10px)] font-bold uppercase tracking-wider text-slate-500">
                  WIP Inventory Reduction
                </div>
                {comparison ? (
                  <>
                    <div className="text-[clamp(13px,1.5vw,21px)] font-extrabold text-[#004677] tabular-nums mt-0.5">
                      {comparison.deltas.wipUnitsReduction.toLocaleString()} pcs
                    </div>
                    <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                      {comparison.current.totalWipUnits.toLocaleString()} →{' '}
                      {comparison.future.totalWipUnits.toLocaleString()} (
                      {comparison.deltas.wipReductionPercent}%)
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[clamp(11px,1.15vw,15px)] font-extrabold text-amber-700 mt-1">
                      Future state not available
                    </div>
                    <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                      Pending Future State VSM
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                <div className="text-[clamp(7.5px,0.75vw,10px)] font-bold uppercase tracking-wider text-slate-500">
                  Flow Efficiency (PCE)
                </div>
                {comparison ? (
                  <>
                    <div className="text-[clamp(13px,1.5vw,21px)] font-extrabold text-[#004677] tabular-nums mt-0.5">
                      {comparison.future.flowEfficiencyPercent}%
                    </div>
                    <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                      Gain: +{comparison.deltas.flowEfficiencyGainPercent}% vs Current (
                      {comparison.current.flowEfficiencyPercent}%)
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[clamp(11px,1.15vw,15px)] font-extrabold text-amber-700 mt-1">
                      Future state not available
                    </div>
                    <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                      Pending Future State VSM
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                <div className="text-[clamp(7.5px,0.75vw,10px)] font-bold uppercase tracking-wider text-slate-500">
                  Kaizen Events Tracked
                </div>
                <div className="text-[clamp(13px,1.5vw,21px)] font-extrabold text-[#004677] tabular-nums mt-0.5">
                  {allKaizens.length}
                </div>
                <div className="text-[clamp(7.5px,0.78vw,10.5px)] text-slate-600 tabular-nums">
                  {allKaizens.filter((k) => k.status === 'implemented').length}{' '}
                  Implemented ·{' '}
                  {allKaizens.filter((k) => k.status !== 'implemented').length} Active
                </div>
              </div>
            </div>

            {/* Kaizen Action Plan Table */}
            <div className="flex-1 min-h-0 overflow-hidden border border-slate-300 rounded-md">
              <table className="w-full text-left border-collapse text-[clamp(8px,0.88vw,11.5px)]">
                <thead>
                  <tr className="bg-[#004677] text-white font-bold">
                    <th className="py-1.5 px-2 text-center w-8">#</th>
                    <th className="py-1.5 px-2">Station / Node</th>
                    <th className="py-1.5 px-2">Kaizen Improvement</th>
                    <th className="py-1.5 px-2">Waste</th>
                    <th className="py-1.5 px-2">Owner</th>
                    <th className="py-1.5 px-2">Expected Gain</th>
                    <th className="py-1.5 px-2 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {kaizenList.length === 0 ? (
                    <tr className="bg-[#ECEFF4]">
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No Kaizen events recorded yet. Add Kaizen bursts from the Diagram Canvas or
                        Kaizen Board.
                      </td>
                    </tr>
                  ) : (
                    kaizenList.map((k, idx) => (
                      <tr key={k.id} className={idx % 2 === 0 ? 'bg-[#ECEFF4]' : 'bg-white'}>
                        <td className="py-1.5 px-2 text-center font-mono text-slate-600">
                          {idx + 1}
                        </td>
                        <td className="py-1.5 px-2 font-bold text-slate-900">
                          {k.nodeName || '-'}
                        </td>
                        <td className="py-1.5 px-2 text-slate-800">{k.title || '-'}</td>
                        <td className="py-1.5 px-2 text-slate-700">{k.wasteCategory || '-'}</td>
                        <td className="py-1.5 px-2 text-slate-700">{k.owner || '-'}</td>
                        <td className="py-1.5 px-2 text-slate-800">{k.expectedGain || '-'}</td>
                        <td className="py-1.5 px-2 text-center font-bold uppercase text-[#004677]">
                          {k.status}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      }

      case 'disclaimer':
        return renderSlideChrome(
          desc.pageNumber,
          `${currentMap.title} | ${new Date().toLocaleDateString()}`,
          <div className="flex-1 flex flex-col justify-start pt-[5%] max-w-[92%]">
            <h2 className="text-[clamp(16px,2.1vw,28px)] font-extrabold text-slate-950 mb-[3%]">
              Disclaimer
            </h2>
            <p className="text-[clamp(11px,1.35vw,18px)] text-slate-900 leading-relaxed mb-[2.5%]">
              The contents of this document are to be considered confidential information, and may
              not be published, reproduced, copied, or disclosed to any unauthorized person.
            </p>
            <p className="text-[clamp(11px,1.35vw,18px)] text-slate-900 leading-relaxed">
              {orgName} does not guarantee the accuracy or completeness of the information contained
              in this document, nor of that contained in any other document provided at any other
              time. While this information has been prepared in good faith, no representation or
              warranty, express or implied, is or will be made, and no responsibility or liability
              is or will be accepted.
            </p>
          </div>
        );
    }
  };

  const activeSlide = slides[activeSlideIndex] || slides[0];

  return (
    <>
      {/* ================= INTERACTIVE ON-SCREEN PRESENTATION STUDIO ================= */}
      <div className="flex flex-col h-full w-full bg-slate-100 overflow-hidden no-print">
        {/* Top Presentation Studio Toolbar */}
        <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#004677] text-white flex items-center justify-center font-extrabold text-xs shrink-0">
              VSM
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-slate-900 truncate flex items-center gap-2">
                {currentMap.trackingNumber && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[11px] font-extrabold tracking-wider shrink-0">
                    #{currentMap.trackingNumber}
                  </span>
                )}
                <span className="truncate">
                  Executive VSM Presentation — {currentMap.title}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 flex items-center gap-2">
                <span>
                  Slide {activeSlideIndex + 1} of {slides.length} ({activeSlide.label})
                </span>
                <span>·</span>
                <span>{charter.cftTeam.length} CFT Functions</span>
                <span>·</span>
                <span className={validFutureMap ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {validFutureMap
                    ? `Paired Future: ${validFutureMap.title}`
                    : 'Future state not available'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Toggle Optional Slide 6 */}
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/70 text-xs font-semibold text-slate-700 cursor-pointer select-none transition-colors">
              <input
                type="checkbox"
                checked={includeSavingsSlide}
                onChange={(e) => setIncludeSavingsSlide(e.target.checked)}
                className="rounded border-slate-300 text-[#004677] focus:ring-[#004677]"
              />
              <span>Kaizen &amp; Savings Slide</span>
            </label>

            {/* Quick Live Charter & CFT Editor Drawer */}
            <button
              type="button"
              onClick={() => {
                setIsCharterDrawerOpen((prev) => !prev);
                const charterIdx = slides.findIndex((s) => s.key === 'charter');
                if (!isCharterDrawerOpen && charterIdx >= 0) {
                  setActiveSlideIndex(charterIdx);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                isCharterDrawerOpen
                  ? 'bg-[#004677] text-white border-[#004677]'
                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Edit CFT &amp; Charter</span>
            </button>

            {/* Start Fullscreen Slideshow */}
            <button
              type="button"
              onClick={handleOpenSlideshow}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Present Slideshow</span>
            </button>

            {/* Download PDF (Multi-page 16:9 Landscape) */}
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors"
              title="Export all slides as a multi-page 16:9 landscape PDF (select Save as PDF in print dialog)"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>

            {/* Download Editable PowerPoint (.pptx) */}
            <button
              type="button"
              onClick={handleDownloadPptx}
              disabled={isExportingPptx}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#004677] hover:bg-[#00355b] disabled:opacity-60 text-white shadow-xs transition-colors"
              title="Download editable Microsoft PowerPoint (.pptx) presentation with embedded VSM diagrams"
            >
              {isExportingPptx ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{isExportingPptx ? 'Generating PPTX...' : 'Download PPTX'}</span>
            </button>
          </div>
        </div>

        {exportError && (
          <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs font-semibold text-rose-700 flex items-center justify-between shrink-0">
            <span>{exportError}</span>
            <button
              type="button"
              onClick={() => setExportError(null)}
              className="text-rose-500 hover:text-rose-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main 3-Pane Deck Body: Left Filmstrip | Center 16:9 Stage | Optional Right CFT Drawer */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Slide Filmstrip Navigator */}
          <aside className="w-52 bg-slate-900 text-slate-200 border-r border-slate-800 flex flex-col shrink-0 overflow-y-auto p-2.5 space-y-2">
            <div className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between">
              <span>Slide Deck ({slides.length})</span>
              <span className="font-mono">16:9</span>
            </div>

            {slides.map((s, idx) => {
              const isSelected = idx === activeSlideIndex;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setActiveSlideIndex(idx)}
                  className={`w-full text-left rounded-lg p-2 transition-all border ${
                    isSelected
                      ? 'bg-[#004677]/35 border-[#38bdf8] ring-1 ring-[#38bdf8]/50'
                      : 'bg-slate-800/60 border-slate-700/70 hover:bg-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                        isSelected
                          ? 'bg-[#0088CE] text-white'
                          : 'bg-slate-950/70 text-slate-400'
                      }`}
                    >
                      {String(s.pageNumber).padStart(2, '0')}
                    </span>
                    <span className="text-[10px] font-bold text-slate-300 truncate ml-1.5">
                      {s.shortTitle}
                    </span>
                  </div>

                  {/* Mini schematic preview */}
                  <div className="aspect-[16/9] w-full rounded bg-white overflow-hidden border border-slate-700/40 relative flex flex-col justify-between p-1.5">
                    {s.key === 'cover' ? (
                      <>
                        <div className="h-[58%] w-full rounded-[2px] bg-gradient-to-r from-[#001b3a] via-[#004a87] to-[#0088ce]" />
                        <div className="space-y-0.5">
                          <div className="h-1.5 w-3/4 bg-slate-800 rounded-full" />
                          <div className="h-1 w-1/2 bg-slate-300 rounded-full" />
                        </div>
                      </>
                    ) : s.key === 'content' ? (
                      <div className="flex items-center justify-between h-full gap-1.5 px-0.5">
                        <div className="w-3/5 space-y-1 border-y border-slate-400 py-1">
                          <div className="h-1 w-4/5 bg-slate-700 rounded-full" />
                          <div className="h-1 w-3/5 bg-slate-400 rounded-full" />
                          <div className="h-1 w-4/5 bg-slate-400 rounded-full" />
                        </div>
                        <div className="w-7 h-7 rounded-full border-[4px] border-[#1e3e6e] shrink-0" />
                      </div>
                    ) : s.key === 'charter' ? (
                      <div className="flex flex-col h-full justify-between">
                        <div className="h-2 w-full bg-[#004677] rounded-[1px]" />
                        <div className="h-1.5 w-full bg-[#D9DDE4]" />
                        <div className="h-1.5 w-full bg-[#ECEFF4]" />
                        <div className="h-3.5 w-full bg-[#D9DDE4]" />
                      </div>
                    ) : s.key === 'current-vsm' || s.key === 'future-vsm' ? (
                      <div className="flex flex-col h-full justify-between">
                        <div className="space-y-0.5">
                          <div className="h-1.5 w-3/5 bg-slate-800 rounded-full" />
                          <div className="h-1 w-2/3 bg-slate-300 rounded-full" />
                        </div>
                        <div className="flex-1 mt-1 border border-slate-300 rounded-[1px] bg-slate-50 flex items-center justify-around px-1">
                          <div className="w-3 h-3 bg-emerald-600/80 rounded-[1px]" />
                          <div className="w-3 h-3 bg-[#004677] rounded-[1px]" />
                          <div className="w-3 h-3 bg-[#004677] rounded-[1px]" />
                          <div className="w-3 h-3 bg-slate-700 rounded-[1px]" />
                        </div>
                      </div>
                    ) : s.key === 'savings' ? (
                      <div className="flex flex-col h-full justify-between">
                        <div className="grid grid-cols-4 gap-0.5">
                          <div className="h-2.5 bg-sky-100 border border-sky-300 rounded-[1px]" />
                          <div className="h-2.5 bg-sky-100 border border-sky-300 rounded-[1px]" />
                          <div className="h-2.5 bg-sky-100 border border-sky-300 rounded-[1px]" />
                          <div className="h-2.5 bg-sky-100 border border-sky-300 rounded-[1px]" />
                        </div>
                        <div className="h-5 w-full bg-slate-200 rounded-[1px]" />
                      </div>
                    ) : (
                      <div className="space-y-1 pt-1">
                        <div className="h-1.5 w-1/3 bg-slate-800 rounded-full" />
                        <div className="h-1 w-full bg-slate-300 rounded-full" />
                        <div className="h-1 w-5/6 bg-slate-300 rounded-full" />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}

            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <button
                type="button"
                onClick={onOpenWizard}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
              >
                <Sliders className="w-3.5 h-3.5 text-sky-400" />
                <span>Open Full Data Wizard</span>
              </button>
            </div>
          </aside>

          {/* Center 16:9 Slide Stage */}
          <div className="flex-1 flex flex-col items-center justify-center p-5 min-w-0 overflow-hidden relative bg-slate-200/80">
            <div className="w-full max-w-[1160px] aspect-[16/9] max-h-full bg-white shadow-2xl rounded-md border border-slate-300 overflow-hidden">
              {renderSlideByDescriptor(activeSlide, false)}
            </div>

            {/* Bottom Stage Navigation Bar */}
            <div className="mt-3 flex items-center gap-3 bg-white border border-slate-200 rounded-full px-3 py-1.5 shadow-sm">
              <button
                type="button"
                onClick={goPrev}
                disabled={activeSlideIndex === 0}
                className="p-1 rounded-full hover:bg-slate-100 disabled:opacity-30 text-slate-700 transition-colors"
                title="Previous Slide (Left Arrow)"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="text-xs font-bold text-slate-800 tabular-nums px-1">
                Slide {activeSlideIndex + 1} / {slides.length}
              </span>

              <button
                type="button"
                onClick={goNext}
                disabled={activeSlideIndex === slides.length - 1}
                className="p-1 rounded-full hover:bg-slate-100 disabled:opacity-30 text-slate-700 transition-colors"
                title="Next Slide (Right Arrow)"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="h-4 w-px bg-slate-200 mx-0.5" />

              <button
                type="button"
                onClick={handleOpenSlideshow}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#004677] hover:text-blue-700 px-1.5"
                title="Launch Fullscreen Slideshow"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Fullscreen</span>
              </button>
            </div>
          </div>

          {/* Right Live Charter & CFT Team Editor Drawer */}
          {isCharterDrawerOpen && (
            <aside className="w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 overflow-hidden shadow-lg">
              <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-400" />
                  <div>
                    <h3 className="text-xs font-extrabold">Project Charter &amp; CFT Team</h3>
                    <p className="text-[10px] text-slate-400">
                      Auto-saves directly to Excel/VSM_Database.xlsx
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCharterDrawerOpen(false)}
                  className="p-1 rounded hover:bg-slate-800 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Workshop Heading (Slide 3)
                  </label>
                  <input
                    type="text"
                    value={charter.workshopTitle}
                    onChange={(e) => updateCharter({ workshopTitle: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Workshop Date</label>
                    <input
                      type="text"
                      value={charter.workshopDate}
                      onChange={(e) => updateCharter({ workshopDate: e.target.value })}
                      placeholder="e.g., March 2025"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Process Owner</label>
                    <input
                      type="text"
                      value={charter.processOwner}
                      onChange={(e) => updateCharter({ processOwner: e.target.value })}
                      placeholder="e.g., Santhosh PV"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Organization / Brand Name (Header &amp; Disclaimer)
                  </label>
                  <input
                    type="text"
                    value={charter.disclaimerOrg}
                    onChange={(e) => updateCharter({ disclaimerOrg: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Project Description
                  </label>
                  <textarea
                    rows={2}
                    value={charter.projectDescription}
                    onChange={(e) => updateCharter({ projectDescription: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Problem Statement</label>
                  <textarea
                    rows={2}
                    value={charter.problemStatement}
                    onChange={(e) => updateCharter({ problemStatement: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Expected Business Results
                  </label>
                  <textarea
                    rows={3}
                    value={charter.expectedBusinessResults}
                    onChange={(e) => updateCharter({ expectedBusinessResults: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#004677]"
                  />
                </div>

                {/* CFT Team Members Table */}
                <div className="pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#004677]" />
                      <span>CFT Team Formation ({charter.cftTeam.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddCftMember('')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#004677] hover:bg-[#00355b] text-white text-[11px] font-bold transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Row</span>
                    </button>
                  </div>

                  {/* Quick Add Standard Functions */}
                  <div className="flex flex-wrap gap-1 mb-2.5">
                    {DEFAULT_CFT_DEPARTMENTS.map((dept) => (
                      <button
                        key={dept}
                        type="button"
                        onClick={() => handleAddCftMember(dept)}
                        className="px-2 py-0.5 rounded bg-slate-100 hover:bg-sky-50 hover:text-[#004677] border border-slate-200 text-[10px] font-semibold text-slate-600 transition-colors"
                      >
                        + {dept}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {charter.cftTeam.map((member) => (
                      <div
                        key={member.id}
                        className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={member.department}
                            onChange={(e) =>
                              handleUpdateCftMember(member.id, { department: e.target.value })
                            }
                            placeholder="Dept (e.g., Production)"
                            className="w-28 px-2 py-1 rounded border border-slate-300 bg-white font-bold text-slate-900 text-[11px]"
                          />
                          <input
                            type="text"
                            value={member.memberNames}
                            onChange={(e) =>
                              handleUpdateCftMember(member.id, { memberNames: e.target.value })
                            }
                            placeholder="Member Name(s)"
                            className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-900 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveCftMember(member.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded"
                            title="Remove CFT member"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="px-4 py-2.5 bg-emerald-50 border-t border-emerald-200 text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5 shrink-0">
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Changes sync live to Slide 3 &amp; Excel DB</span>
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* ================= FULLSCREEN SLIDESHOW OVERLAY ================= */}
      {isSlideshowOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center p-4 sm:p-6 no-print">
          {/* Top Floating Controls */}
          <div className="w-full max-w-[1440px] flex items-center justify-between text-slate-300 text-xs mb-3 px-1">
            <div className="flex items-center gap-2 font-semibold">
              <span className="px-2 py-0.5 rounded bg-[#004677] text-white font-mono">
                {activeSlideIndex + 1} / {slides.length}
              </span>
              <span className="text-white font-bold">{currentMap.title}</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">{activeSlide.label}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
              >
                <FileDown className="w-3.5 h-3.5 text-rose-400" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPptx}
                disabled={isExportingPptx}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>PPTX</span>
              </button>
              <button
                type="button"
                onClick={handleCloseSlideshow}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-bold transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Exit (Esc)</span>
              </button>
            </div>
          </div>

          {/* 16:9 Presentation Stage */}
          <div className="flex-1 w-full max-w-[1440px] flex items-center justify-center min-h-0">
            <div className="w-full max-h-full aspect-[16/9] bg-white shadow-2xl rounded-sm overflow-hidden">
              {renderSlideByDescriptor(activeSlide, false)}
            </div>
          </div>

          {/* Bottom Slideshow Controls */}
          <div className="mt-4 flex items-center gap-4">
            <button
              type="button"
              onClick={goPrev}
              disabled={activeSlideIndex === 0}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-white text-xs font-bold transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <div className="flex items-center gap-1.5">
              {slides.map((s, idx) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setActiveSlideIndex(idx)}
                  title={`${s.pageNumber}. ${s.label}`}
                  className={`h-2 rounded-full transition-all ${
                    idx === activeSlideIndex
                      ? 'w-7 bg-[#0088CE]'
                      : 'w-2 bg-slate-600 hover:bg-slate-400'
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={goNext}
              disabled={activeSlideIndex === slides.length - 1}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[#004677] hover:bg-[#005b99] disabled:opacity-30 text-white text-xs font-bold transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================= MULTI-PAGE 16:9 PRINT / PDF DECK ================= */}
      <div className="vsm-presentation-print-deck hidden">
        {slides.map((s) => (
          <div key={`print-${s.key}`} className="vsm-print-slide">
            {renderSlideByDescriptor(s, true)}
          </div>
        ))}
      </div>
    </>
  );
};
