import React, { useState, useEffect } from 'react';
import {
  X,
  RefreshCw,
  History,
  ArrowRight,
  CheckCircle2,
  Eye,
  AlertTriangle,
  Calendar,
  User,
  GitBranch,
  ArrowLeft,
} from 'lucide-react';
import { ValueStreamMap, VsmRevisionMetrics, VsmRevisionSnapshot } from '../types/vsm';
import { MultiLineNetwork } from '../types/multiLine';
import { SsmProject, SsmStateData } from '../types/ssm';
import {
  extractMultiLineRevisionMetrics,
  extractSingleLineRevisionMetrics,
  extractSsmRevisionMetrics,
  ReviewPromotionParams,
} from '../utils/vsmEvolution';
import { VSMDiagramSvg } from './VSMDiagramSvg';
import { MultiLineDiagramCanvas } from './multiline/MultiLineDiagramCanvas';
import { evaluateMultiLineNetwork } from '../utils/multiLineMath';
import { SsmCanvas } from '../modules/ssm/components/SsmCanvas';

export type ReviewTarget =
  | {
      kind: 'single';
      currentMap: ValueStreamMap;
      futureMap: ValueStreamMap | null;
    }
  | {
      kind: 'multiline';
      network: MultiLineNetwork;
    }
  | {
      kind: 'service_ssm';
      project: SsmProject;
    };

interface VsmReviewCycleModalProps {
  target: ReviewTarget | null;
  initialTab: 'promote' | 'history';
  initialSnapshotId?: string | null;
  onClose: () => void;
  onPromoteSingleLine: (
    currentMap: ValueStreamMap,
    futureMap: ValueStreamMap,
    params: ReviewPromotionParams
  ) => void;
  onPromoteMultiLine: (network: MultiLineNetwork, params: ReviewPromotionParams) => void;
  onPromoteSsm: (project: SsmProject, params: ReviewPromotionParams) => void;
  onBuildFutureFirst?: (target: ReviewTarget) => void;
}

function formatLeadTimeDisplay(metrics: VsmRevisionMetrics, isService: boolean): string {
  if (isService) {
    return `${metrics.leadTimeHours} hrs`;
  }
  return `${metrics.leadTimeDays}d`;
}

export const VsmReviewCycleModal: React.FC<VsmReviewCycleModalProps> = ({
  target,
  initialTab,
  initialSnapshotId = null,
  onClose,
  onPromoteSingleLine,
  onPromoteMultiLine,
  onPromoteSsm,
  onBuildFutureFirst,
}) => {
  const [activeTab, setActiveTab] = useState<'promote' | 'history'>(initialTab);
  const [cycleLabel, setCycleLabel] = useState('');
  const [reviewer, setReviewer] = useState('Value Stream Lead');
  const [reviewNotes, setReviewNotes] = useState('');
  const [initializeNextFuture, setInitializeNextFuture] = useState(true);
  const [previewSnapshotId, setPreviewSnapshotId] = useState<string | null>(initialSnapshotId);

  useEffect(() => {
    if (!target) return;
    setActiveTab(initialTab);
    setPreviewSnapshotId(initialSnapshotId || null);
    const rev =
      target.kind === 'single'
        ? target.currentMap.revisionNumber || 1
        : target.kind === 'multiline'
        ? target.network.revisionNumber || 1
        : target.project.revisionNumber || 1;
    setCycleLabel(`Cycle ${rev} Review (${new Date().toISOString().slice(0, 10)})`);
    setReviewer(
      target.kind === 'single'
        ? target.currentMap.author || 'Value Stream Lead'
        : target.kind === 'service_ssm'
        ? target.project.tracking?.projectLeader || 'Service Excellence Lead'
        : 'Plant Operations Lead'
    );
    setReviewNotes('');
    setInitializeNextFuture(true);
  }, [target, initialTab, initialSnapshotId]);

  if (!target) return null;

  const isService = target.kind === 'service_ssm';
  const projectTitle =
    target.kind === 'single'
      ? target.currentMap.title
      : target.kind === 'multiline'
      ? target.network.name
      : target.project.title;
  const trackingNumber =
    target.kind === 'single'
      ? target.currentMap.trackingNumber || '---'
      : target.kind === 'multiline'
      ? target.network.trackingNumber || 'MLN'
      : target.project.trackingNumber || 'SSM';
  const currentRevision =
    target.kind === 'single'
      ? target.currentMap.revisionNumber || 1
      : target.kind === 'multiline'
      ? target.network.revisionNumber || 1
      : target.project.revisionNumber || 1;

  const hasFuture =
    target.kind === 'single'
      ? Boolean(target.futureMap)
      : target.kind === 'multiline'
      ? Boolean(target.network.futureNetwork)
      : Boolean(target.project.futureState);

  const currentMetrics: VsmRevisionMetrics =
    target.kind === 'single'
      ? extractSingleLineRevisionMetrics(target.currentMap)
      : target.kind === 'multiline'
      ? extractMultiLineRevisionMetrics(target.network)
      : extractSsmRevisionMetrics(target.project.currentState);

  const futureMetrics: VsmRevisionMetrics | null =
    target.kind === 'single'
      ? target.futureMap
        ? extractSingleLineRevisionMetrics(target.futureMap)
        : null
      : target.kind === 'multiline'
      ? target.network.futureNetwork
        ? extractMultiLineRevisionMetrics(target.network.futureNetwork)
        : null
      : target.project.futureState
      ? extractSsmRevisionMetrics(target.project.futureState)
      : null;

  const historyList: VsmRevisionSnapshot<unknown>[] =
    target.kind === 'single'
      ? target.currentMap.reviewHistory || []
      : target.kind === 'multiline'
      ? target.network.reviewHistory || []
      : target.project.reviewHistory || [];

  const previewSnapshot = previewSnapshotId
    ? historyList.find((h) => h.id === previewSnapshotId) || null
    : null;

  const handleConfirmPromote = (e: React.FormEvent) => {
    e.preventDefault();
    const params: ReviewPromotionParams = {
      cycleLabel: cycleLabel.trim() || `Cycle ${currentRevision} Review`,
      reviewer: reviewer.trim() || 'Value Stream Lead',
      reviewNotes: reviewNotes.trim() || 'Promoted Future State to Current State on review.',
      initializeNextFuture,
    };

    if (target.kind === 'single' && target.futureMap) {
      onPromoteSingleLine(target.currentMap, target.futureMap, params);
    } else if (target.kind === 'multiline' && target.network.futureNetwork) {
      onPromoteMultiLine(target.network, params);
    } else if (target.kind === 'service_ssm' && target.project.futureState) {
      onPromoteSsm(target.project, params);
    }
    onClose();
  };

  const ltDeltaPct =
    futureMetrics && currentMetrics.leadTimeHours > 0
      ? Number(
          (
            ((currentMetrics.leadTimeHours - futureMetrics.leadTimeHours) /
              currentMetrics.leadTimeHours) *
            100
          ).toFixed(1)
        )
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vsm-review-modal-title"
    >
      <div
        className={`bg-white border border-slate-200 rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden ${
          previewSnapshot ? 'max-w-[94vw] h-[90vh]' : 'max-w-3xl max-h-[88vh]'
        }`}
      >
        {/* Header */}
        <div
          className={`px-6 py-4 flex items-center justify-between gap-4 shrink-0 ${
            isService ? 'bg-teal-950 text-white' : 'bg-slate-900 text-white'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-mono text-slate-300 flex items-center gap-2">
              <span>#{trackingNumber}</span>
              <span aria-hidden="true">·</span>
              <span>Current Revision: Rev {currentRevision}</span>
              <span aria-hidden="true">·</span>
              <span>{historyList.length} Archived VSM{historyList.length !== 1 ? 's' : ''}</span>
            </div>
            <h2 id="vsm-review-modal-title" className="text-base font-extrabold truncate mt-0.5">
              {projectTitle}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Review & History Modal"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Bar */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => {
                setPreviewSnapshotId(null);
                setActiveTab('promote');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold transition-colors ${
                activeTab === 'promote'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
              <span>Conduct Review &amp; Promote</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold transition-colors ${
                activeTab === 'history'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5 text-blue-600" />
              <span>Complete VSM History ({historyList.length + 1})</span>
            </button>
          </div>

          {previewSnapshot && (
            <button
              type="button"
              onClick={() => setPreviewSnapshotId(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Revision Timeline</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* ============================================================== */}
          {/* TAB 1: CONDUCT REVIEW & PROMOTE FUTURE -> CURRENT              */}
          {/* ============================================================== */}
          {activeTab === 'promote' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-slate-800 space-y-1">
                <div className="font-extrabold text-blue-950 text-sm">
                  Continuous Improvement Review Cycle
                </div>
                <p className="text-slate-700 leading-relaxed">
                  When a review is completed, your current <strong>Rev {currentRevision} Current State</strong> is preserved permanently in the Historical VSM Archive, your achieved <strong>Future State becomes Rev {currentRevision + 1} Current State</strong>, and a fresh Next Future State can be initialized for the next improvement wave.
                </p>
              </div>

              {!hasFuture || !futureMetrics ? (
                <div className="p-6 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 text-center space-y-3">
                  <AlertTriangle className="w-7 h-7 text-amber-600 mx-auto" />
                  <div className="text-sm font-extrabold text-slate-900">
                    Future State Required Before Review Promotion
                  </div>
                  <p className="text-slate-600 max-w-md mx-auto">
                    Build or simulate a Future State for this VSM first so it can be promoted into the next Current State during review.
                  </p>
                  {onBuildFutureFirst && (
                    <button
                      type="button"
                      onClick={() => {
                        onBuildFutureFirst(target);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    >
                      <GitBranch className="w-4 h-4" />
                      <span>Create Future State Now</span>
                    </button>
                  )}
                </div>
              ) : (
                <form id="vsm-review-promote-form" onSubmit={handleConfirmPromote} className="space-y-5">
                  {/* Side-by-side KPI Impact Preview */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                      <div className="text-[11px] font-bold text-slate-500">Lead Time Shift</div>
                      <div className="mt-1 flex items-center gap-2 font-mono tabular-nums">
                        <span className="text-slate-500">
                          {formatLeadTimeDisplay(currentMetrics, isService)}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-base font-extrabold text-slate-900">
                          {formatLeadTimeDisplay(futureMetrics, isService)}
                        </span>
                      </div>
                      <div
                        className={`mt-1 text-[11px] font-mono font-bold ${
                          ltDeltaPct >= 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {ltDeltaPct >= 0 ? `-${ltDeltaPct}% reduction` : `+${Math.abs(ltDeltaPct)}%`}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                      <div className="text-[11px] font-bold text-slate-500">PCE / VA Ratio</div>
                      <div className="mt-1 flex items-center gap-2 font-mono tabular-nums">
                        <span className="text-slate-500">{currentMetrics.pcePct}%</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-base font-extrabold text-slate-900">
                          {futureMetrics.pcePct}%
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] font-mono font-bold text-emerald-700">
                        {futureMetrics.pcePct - currentMetrics.pcePct >= 0 ? '+' : ''}
                        {(futureMetrics.pcePct - currentMetrics.pcePct).toFixed(2)} pts
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                      <div className="text-[11px] font-bold text-slate-500">
                        {isService ? 'Rolled %C&A' : 'Value-Added Time'}
                      </div>
                      <div className="mt-1 flex items-center gap-2 font-mono tabular-nums">
                        {isService ? (
                          <>
                            <span className="text-slate-500">
                              {currentMetrics.rolledCaPct ?? 0}%
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                            <span className="text-base font-extrabold text-slate-900">
                              {futureMetrics.rolledCaPct ?? 0}%
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-slate-500">{currentMetrics.vaTimeSec}s</span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                            <span className="text-base font-extrabold text-slate-900">
                              {futureMetrics.vaTimeSec}s
                            </span>
                          </>
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Rev {currentRevision} → Rev {currentRevision + 1}
                      </div>
                    </div>
                  </div>

                  {/* Review Metadata Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block">
                      <span className="font-bold text-slate-700">Review Cycle Label *</span>
                      <input
                        type="text"
                        required
                        value={cycleLabel}
                        onChange={(e) => setCycleLabel(e.target.value)}
                        placeholder="e.g., Q2 Plant Review — Cycle 1"
                        className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </label>
                    <label className="block">
                      <span className="font-bold text-slate-700">Reviewer / Process Owner *</span>
                      <input
                        type="text"
                        required
                        value={reviewer}
                        onChange={(e) => setReviewer(e.target.value)}
                        className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="font-bold text-slate-700">
                        Review Summary &amp; Key Achievements
                      </span>
                      <textarea
                        rows={3}
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="Document implemented Kaizen actions, inventory reductions, or SLA improvements validated during this review..."
                        className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </label>
                  </div>

                  <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={initializeNextFuture}
                      onChange={(e) => setInitializeNextFuture(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
                    />
                    <div>
                      <div className="font-bold text-slate-900">
                        Automatically initialize Next Future State (for Cycle {currentRevision + 1})
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Creates a fresh Future State baseline from the newly promoted Current State so your team can immediately plan the next wave of improvements.
                      </div>
                    </div>
                  </label>
                </form>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: COMPLETE HISTORICAL VSM ARCHIVE + FULL DIAGRAM PREVIEW  */}
          {/* ============================================================== */}
          {activeTab === 'history' && !previewSnapshot && (
            <div className="space-y-4 text-xs">
              <p className="text-slate-600">
                Full chronological lineage of every Current State revision archived during past reviews, alongside your active Current State and Target Future State. Click <strong>View Old VSM</strong> on any archived revision to inspect its full diagram.
              </p>

              <div className="space-y-3">
                {/* Historical Archived Revisions */}
                {historyList.map((snap) => (
                  <div
                    key={snap.id}
                    className="p-4 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-[240px] flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-extrabold text-slate-900">
                          Rev {snap.revisionNumber}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-bold text-slate-800">{snap.cycleLabel}</span>
                        <span className="text-slate-400">Archived Current State</span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {snap.reviewedAt.slice(0, 10)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3 h-3" />
                          {snap.reviewer}
                        </span>
                      </div>
                      {snap.reviewNotes && (
                        <p className="text-[11px] text-slate-600 pt-0.5">{snap.reviewNotes}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-5 font-mono tabular-nums text-right">
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Lead Time</div>
                        <div className="font-extrabold text-slate-900">
                          {formatLeadTimeDisplay(snap.metrics, isService)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">PCE %</div>
                        <div className="font-extrabold text-blue-700">{snap.metrics.pcePct}%</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewSnapshotId(snap.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-sans font-bold"
                      >
                        <Eye className="w-3.5 h-3.5 text-blue-600" />
                        <span>View Old VSM</span>
                      </button>
                    </div>
                  </div>
                ))}

                {/* Active Current State */}
                <div className="p-4 rounded-xl border-2 border-blue-200 bg-blue-50/40 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-extrabold text-blue-900">
                        Rev {currentRevision}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-extrabold text-slate-900">Active Current State</span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Live operational baseline currently tracked in the workspace.
                    </p>
                  </div>
                  <div className="flex items-center gap-5 font-mono tabular-nums text-right">
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">Lead Time</div>
                      <div className="font-extrabold text-slate-900">
                        {formatLeadTimeDisplay(currentMetrics, isService)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">PCE %</div>
                      <div className="font-extrabold text-blue-700">{currentMetrics.pcePct}%</div>
                    </div>
                  </div>
                </div>

                {/* Target Future State */}
                {futureMetrics ? (
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-extrabold text-emerald-800">
                          Next Target
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-extrabold text-slate-900">Active Future State</span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Ready to promote into Rev {currentRevision + 1} Current State at your next review.
                      </p>
                    </div>
                    <div className="flex items-center gap-5 font-mono tabular-nums text-right">
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Target Lead Time</div>
                        <div className="font-extrabold text-emerald-800">
                          {formatLeadTimeDisplay(futureMetrics, isService)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Target PCE %</div>
                        <div className="font-extrabold text-emerald-700">
                          {futureMetrics.pcePct}%
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500">
                    No active Future State built yet for Rev {currentRevision}.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* READ-ONLY FULL DIAGRAM PREVIEW OF ARCHIVED OLD VSM             */}
          {/* ============================================================== */}
          {activeTab === 'history' && previewSnapshot && (
            <div className="h-full flex flex-col gap-3">
              <div className="px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
                <div>
                  <span className="font-mono font-extrabold text-slate-900 mr-2">
                    Archived Rev {previewSnapshot.revisionNumber}
                  </span>
                  <span className="font-bold text-slate-800">{previewSnapshot.cycleLabel}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span className="text-slate-600">
                    Reviewed {previewSnapshot.reviewedAt.slice(0, 10)} by {previewSnapshot.reviewer}
                  </span>
                </div>
                <div className="font-mono tabular-nums text-slate-700 font-bold">
                  Lead Time: {formatLeadTimeDisplay(previewSnapshot.metrics, isService)} · PCE:{' '}
                  {previewSnapshot.metrics.pcePct}%
                </div>
              </div>

              <div className="flex-1 min-h-[460px] rounded-xl border border-slate-200 bg-white overflow-auto p-3">
                {target.kind === 'single' && (
                  <VSMDiagramSvg
                    map={previewSnapshot.snapshotData as ValueStreamMap}
                  />
                )}
                {target.kind === 'multiline' && (
                  <div className="h-[540px]">
                    <MultiLineDiagramCanvas
                      network={previewSnapshot.snapshotData as MultiLineNetwork}
                      evaluation={evaluateMultiLineNetwork(
                        previewSnapshot.snapshotData as MultiLineNetwork
                      )}
                      onOpenDataInput={() => {}}
                      onExportExcel={() => {}}
                    />
                  </div>
                )}
                {target.kind === 'service_ssm' && (
                  <SsmCanvas
                    state={previewSnapshot.snapshotData as SsmStateData}
                    onUpdateState={() => {}}
                    canvasSvgId={`ssm-history-preview-${previewSnapshot.id}`}
                    compactHeight={true}
                    stateLabel={`Archived Rev ${previewSnapshot.revisionNumber} — ${previewSnapshot.cycleLabel}`}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-200/70 text-xs font-semibold"
          >
            Close
          </button>

          {activeTab === 'promote' && hasFuture && futureMetrics && (
            <button
              type="submit"
              form="vsm-review-promote-form"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Archive Rev {currentRevision} &amp; Promote Future to Current</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
