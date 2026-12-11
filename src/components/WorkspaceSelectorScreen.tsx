import React from 'react';
import {
  Factory,
  Workflow,
  ArrowRight,
  Plus,
  Layers,
  FolderKanban,
  TrendingUp,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import { MultiLineNetwork } from '../types/multiLine';
import { SsmProject } from '../types/ssm';

export type WorkspaceMode = 'product_vsm' | 'service_ssm';

interface WorkspaceSelectorScreenProps {
  singleLineMaps: ValueStreamMap[];
  multiLineNetworks: MultiLineNetwork[];
  ssmProjects: SsmProject[];
  onEnterWorkspace: (mode: WorkspaceMode, initialAction?: 'projects' | 'new' | 'dashboard') => void;
  onQuickOpenSingleLine: (id: string) => void;
  onQuickOpenMultiLine: (id: string) => void;
  onQuickOpenSsm: (id: string) => void;
}

export const WorkspaceSelectorScreen: React.FC<WorkspaceSelectorScreenProps> = ({
  singleLineMaps,
  multiLineNetworks,
  ssmProjects,
  onEnterWorkspace,
  onQuickOpenSingleLine,
  onQuickOpenMultiLine,
  onQuickOpenSsm,
}) => {
  const currentSingleLines = singleLineMaps.filter((m) => m.stateType === 'current');
  const totalProductCount = currentSingleLines.length + multiLineNetworks.length;
  const totalProductReviews =
    currentSingleLines.reduce((acc, m) => acc + (m.reviewHistory?.length || 0), 0) +
    multiLineNetworks.reduce((acc, n) => acc + (n.reviewHistory?.length || 0), 0);

  const totalServiceCount = ssmProjects.length;
  const totalServiceReviews = ssmProjects.reduce(
    (acc, p) => acc + (p.reviewHistory?.length || 0),
    0
  );

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 flex flex-col">
      {/* Minimal Clean Top Brand Header (3-Zone Contract) */}
      <header className="w-full bg-white border-b border-slate-200 px-8 py-4 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
            <Layers className="w-4 h-4" />
          </div>
          <span className="text-base font-extrabold tracking-tight text-slate-900">
            VSM Studio
          </span>
        </div>

        <div className="text-xs text-slate-500 hidden sm:flex items-center gap-2">
          <span>Manufacturing &amp; Service Value Stream Platform</span>
          <span aria-hidden="true">·</span>
          <span>Continuous Review &amp; KPI Tracking</span>
        </div>

        <div className="text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap shrink-0">
          {totalProductCount + totalServiceCount} Total Projects
        </div>
      </header>

      {/* Main Centered Selection Workspace */}
      <main className="flex-1 flex flex-col justify-center max-w-6xl w-full mx-auto px-6 py-10">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-semibold text-slate-500 mb-2">
            Select Your Value Stream Workspace
          </p>
          <h1
            className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight"
            style={{ textWrap: 'balance' }}
          >
            Choose Product VSM or Service VSM to begin
          </h1>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">
            Product and Service value streams stay in dedicated workspaces with their own guided data input, Excel templates, review cycles, and KPI progression dashboards. You can switch workspaces at any time.
          </p>
        </div>

        {/* Two Equal-Height Commanding Workspace Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Card 1: Product VSM Workspace */}
          <section className="bg-white border border-slate-200 rounded-2xl p-7 flex flex-col justify-between shadow-xs hover:border-blue-300 transition-colors">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
                  <Factory className="w-6 h-6" />
                </div>
                <div className="text-right text-xs text-slate-500 font-mono tabular-nums">
                  <div className="font-bold text-slate-900">
                    {totalProductCount} {totalProductCount === 1 ? 'Project' : 'Projects'}
                  </div>
                  <div>
                    {currentSingleLines.length} Single · {multiLineNetworks.length} Multi-Line
                  </div>
                </div>
              </div>

              <div>
                <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                  Product VSM
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Manufacturing · Single-Line &amp; Multi-Line Production Networks
                </p>
                <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                  Map physical production lines, Takt time, cycle times, changeovers, OEE/uptime, WIP supermarkets, suppliers, and connect existing single-line VSMs into multi-line networks.
                </p>
              </div>

              {/* Recent Product VSMs Quick Access */}
              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-2.5">
                  <span className="font-semibold text-slate-700">Existing Product VSMs</span>
                  <span className="font-mono tabular-nums">
                    {totalProductReviews} Review Cycles Logged
                  </span>
                </div>
                {totalProductCount === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No Product VSMs yet. Start your first guided VSM below.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {currentSingleLines.slice(0, 2).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onQuickOpenSingleLine(m.id)}
                        className="w-full py-2 flex items-center justify-between gap-3 text-left text-xs hover:text-blue-700 transition-colors group"
                      >
                        <span className="truncate font-semibold text-slate-800 group-hover:text-blue-700">
                          <span className="font-mono text-slate-400 mr-2">
                            #{m.trackingNumber || '---'}
                          </span>
                          {m.title}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          Single-Line · Rev {m.revisionNumber || 1}
                        </span>
                      </button>
                    ))}
                    {multiLineNetworks.slice(0, 2).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => onQuickOpenMultiLine(n.id)}
                        className="w-full py-2 flex items-center justify-between gap-3 text-left text-xs hover:text-blue-700 transition-colors group"
                      >
                        <span className="truncate font-semibold text-slate-800 group-hover:text-blue-700">
                          <span className="font-mono text-slate-400 mr-2">
                            #{n.trackingNumber || 'MLN'}
                          </span>
                          {n.name}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          Multi-Line ({n.lines.length}L) · Rev {n.revisionNumber || 1}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onEnterWorkspace('product_vsm', 'projects')}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
              >
                <FolderKanban className="w-4 h-4" />
                <span>Open Product VSM</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onEnterWorkspace('product_vsm', 'new')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-blue-600" />
                <span>Create New</span>
              </button>

              <button
                type="button"
                onClick={() => onEnterWorkspace('product_vsm', 'dashboard')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <TrendingUp className="w-3.5 h-3.5 text-slate-600" />
                <span>KPIs</span>
              </button>
            </div>
          </section>

          {/* Card 2: Service VSM Workspace */}
          <section className="bg-white border border-slate-200 rounded-2xl p-7 flex flex-col justify-between shadow-xs hover:border-teal-300 transition-colors">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                  <Workflow className="w-6 h-6" />
                </div>
                <div className="text-right text-xs text-slate-500 font-mono tabular-nums">
                  <div className="font-bold text-slate-900">
                    {totalServiceCount} {totalServiceCount === 1 ? 'Project' : 'Projects'}
                  </div>
                  <div>Transactional &amp; Office Streams</div>
                </div>
              </div>

              <div>
                <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                  Service VSM
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  IT · Procurement · HR · Finance · Support · Maintenance
                </p>
                <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                  Map cross-functional service workflows across swimlanes with touch vs. wait time, %C&amp;A first-pass quality, handoffs, rework loops, role utilization, and SLA compliance.
                </p>
              </div>

              {/* Recent Service VSMs Quick Access */}
              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-2.5">
                  <span className="font-semibold text-slate-700">Existing Service VSMs</span>
                  <span className="font-mono tabular-nums">
                    {totalServiceReviews} Review Cycles Logged
                  </span>
                </div>
                {totalServiceCount === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No Service VSMs yet. Start with a preset or upload a template below.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {ssmProjects.slice(0, 4).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onQuickOpenSsm(p.id)}
                        className="w-full py-2 flex items-center justify-between gap-3 text-left text-xs hover:text-teal-700 transition-colors group"
                      >
                        <span className="truncate font-semibold text-slate-800 group-hover:text-teal-700">
                          <span className="font-mono text-slate-400 mr-2">
                            #{p.trackingNumber || 'SSM'}
                          </span>
                          {p.title}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {p.serviceFamily} · Rev {p.revisionNumber || 1}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onEnterWorkspace('service_ssm', 'projects')}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition-colors whitespace-nowrap"
              >
                <FolderKanban className="w-4 h-4" />
                <span>Open Service VSM</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onEnterWorkspace('service_ssm', 'new')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-teal-700" />
                <span>Create New</span>
              </button>

              <button
                type="button"
                onClick={() => onEnterWorkspace('service_ssm', 'dashboard')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <TrendingUp className="w-3.5 h-3.5 text-slate-600" />
                <span>KPIs</span>
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
