import React from 'react';
import {
  Layers,
  Printer,
  Plus,
  Presentation,
  Sliders,
  LayoutGrid,
  FolderKanban,
  TableProperties,
  Flame,
  BellRing,
  BarChart3,
  ArrowLeftRight,
  Factory,
  Workflow,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import { MultiLineNetwork } from '../types/multiLine';
import { SsmProject } from '../types/ssm';
import { WorkspaceMode } from './WorkspaceSelectorScreen';

export type ActiveTab =
  | 'canvas'
  | 'wizard'
  | 'compare'
  | 'kaizen'
  | 'archive'
  | 'presentation'
  | 'tracker'
  | 'dashboard';

interface NavbarProps {
  workspaceMode: WorkspaceMode;
  onSwitchWorkspace: () => void;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  activeProjectKind: 'single' | 'multiline' | 'service_ssm';
  activeMap: ValueStreamMap | null;
  maps: ValueStreamMap[];
  onSelectMap: (id: string) => void;
  multiLineNetworks?: MultiLineNetwork[];
  activeMultiLineNetworkId?: string;
  onSelectMultiLineNetwork?: (id: string) => void;
  ssmProjects?: SsmProject[];
  activeSsmProjectId?: string;
  onSelectSsmProject?: (id: string) => void;
  onNewMap: () => void;
  dueReviewCount?: number;
  onOpenReviewReminders?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  workspaceMode,
  onSwitchWorkspace,
  activeTab,
  onSelectTab,
  activeProjectKind,
  activeMap,
  maps,
  onSelectMap,
  multiLineNetworks = [],
  activeMultiLineNetworkId = '',
  onSelectMultiLineNetwork,
  ssmProjects = [],
  activeSsmProjectId = '',
  onSelectSsmProject,
  onNewMap,
  dueReviewCount = 0,
  onOpenReviewReminders,
}) => {
  const isProductWorkspace = workspaceMode === 'product_vsm';

  const activeSsmProject =
    ssmProjects.find((p) => p.id === activeSsmProjectId) || ssmProjects[0] || null;

  const hasAnyActiveProject = isProductWorkspace
    ? activeProjectKind === 'multiline'
      ? multiLineNetworks.some((n) => n.id === activeMultiLineNetworkId)
      : Boolean(activeMap)
    : Boolean(activeSsmProject);

  const handlePrint = () => {
    if (!hasAnyActiveProject) return;
    if (!isProductWorkspace) {
      if (activeTab !== 'canvas') {
        onSelectTab('canvas');
        setTimeout(() => window.print(), 140);
      } else {
        window.print();
      }
      return;
    }
    if (activeTab !== 'canvas') {
      onSelectTab('canvas');
      setTimeout(() => {
        if (activeProjectKind === 'multiline') {
          window.print();
        } else {
          window.dispatchEvent(new CustomEvent('vsm-trigger-print'));
        }
      }, 120);
    } else if (activeProjectKind === 'multiline') {
      window.print();
    } else {
      window.dispatchEvent(new CustomEvent('vsm-trigger-print'));
    }
  };

  const currentProjectCount = isProductWorkspace
    ? maps.filter((m) => m.stateType === 'current').length + multiLineNetworks.length
    : ssmProjects.length;

  const getMapOptionLabel = (m: ValueStreamMap): string => {
    if (m.stateType === 'current') {
      return `${m.trackingNumber ? `[#${m.trackingNumber}] ` : ''}${m.title} (Current · Rev ${m.revisionNumber || 1})`;
    }
    const parent = m.parentMapId
      ? maps.find((p) => p.id === m.parentMapId && p.stateType === 'current')
      : null;
    const parentTag = parent?.trackingNumber ? `[#${parent.trackingNumber}] ` : '';
    return `${parentTag}${m.title} (Future)`;
  };

  const selectValue = !isProductWorkspace
    ? activeSsmProject
      ? `ssm:${activeSsmProject.id}`
      : ''
    : activeProjectKind === 'multiline' && activeMultiLineNetworkId
    ? `multi:${activeMultiLineNetworkId}`
    : activeMap
    ? `single:${activeMap.id}`
    : '';

  const handleProjectDropdownChange = (val: string) => {
    if (val.startsWith('ssm:')) {
      onSelectSsmProject?.(val.slice('ssm:'.length));
    } else if (val.startsWith('multi:')) {
      onSelectMultiLineNetwork?.(val.slice('multi:'.length));
    } else if (val.startsWith('single:')) {
      onSelectMap(val.slice('single:'.length));
    }
  };

  const hasDropdownItems = isProductWorkspace
    ? maps.length > 0 || multiLineNetworks.length > 0
    : ssmProjects.length > 0;

  return (
    <header className="flex items-center justify-between gap-2.5 px-4 py-2.5 bg-white border-b border-slate-200 shrink-0 no-print">
      {/* Left: Brand + Workspace Switcher + Active Project Selector */}
      <div className="flex items-center gap-2 shrink-0">
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('archive');
          }}
          className="text-sm font-extrabold tracking-tight text-slate-900 flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center text-white shadow-xs ${
              isProductWorkspace ? 'bg-blue-600' : 'bg-teal-700'
            }`}
          >
            {isProductWorkspace ? (
              <Factory className="w-4 h-4" />
            ) : (
              <Workflow className="w-4 h-4" />
            )}
          </div>
          <span>{isProductWorkspace ? 'Product VSM' : 'Service VSM'}</span>
        </a>

        <button
          type="button"
          onClick={onSwitchWorkspace}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors whitespace-nowrap shrink-0"
          title="Switch between Product VSM and Service VSM workspaces"
        >
          <ArrowLeftRight className="w-3 h-3" />
          <span>Switch</span>
        </button>

        <div className="h-4 w-px bg-slate-200" />

        {hasDropdownItems ? (
          <select
            aria-label="Switch Active Value Stream Project"
            value={selectValue}
            onChange={(e) => handleProjectDropdownChange(e.target.value)}
            className="text-xs font-bold text-slate-900 bg-slate-100 hover:bg-slate-200/70 border border-slate-200 py-1.5 px-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors cursor-pointer max-w-[165px] 2xl:max-w-[230px] truncate"
          >
            {isProductWorkspace ? (
              <>
                {maps.length > 0 && (
                  <optgroup label="Single-Line Product VSM">
                    {maps.map((m) => (
                      <option key={m.id} value={`single:${m.id}`}>
                        {getMapOptionLabel(m)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {multiLineNetworks.length > 0 && (
                  <optgroup label="Multi-Line Product VSM">
                    {multiLineNetworks.map((n) => (
                      <option key={n.id} value={`multi:${n.id}`}>
                        [Multi-Line] {n.trackingNumber ? `#${n.trackingNumber} ` : ''}
                        {n.name} ({n.lines.length}L)
                      </option>
                    ))}
                  </optgroup>
                )}
              </>
            ) : (
              <optgroup label="Service VSM Projects">
                {ssmProjects.map((p) => (
                  <option key={p.id} value={`ssm:${p.id}`}>
                    {p.trackingNumber ? `[#${p.trackingNumber}] ` : ''}
                    {p.title} (Rev {p.revisionNumber || 1})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        ) : (
          <span className="text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200 py-1.5 px-2.5 rounded-lg whitespace-nowrap">
            No Projects Yet
          </span>
        )}
      </div>

      {/* Center: Focused Workspace Navigation */}
      <nav className="flex items-center gap-0.5 bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-semibold shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('archive')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'archive'
              ? 'bg-white text-slate-900 font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FolderKanban className={`w-3.5 h-3.5 ${isProductWorkspace ? 'text-blue-600' : 'text-teal-700'}`} />
          <span>Projects ({currentProjectCount})</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'dashboard'
              ? 'bg-white text-slate-900 font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <BarChart3 className={`w-3.5 h-3.5 ${isProductWorkspace ? 'text-blue-600' : 'text-teal-700'}`} />
          <span>KPI Dashboard</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('tracker')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'tracker'
              ? 'bg-white text-slate-900 font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <TableProperties className={`w-3.5 h-3.5 ${isProductWorkspace ? 'text-blue-600' : 'text-teal-700'}`} />
          <span>Tracker</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('wizard')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'wizard'
              ? 'bg-white text-slate-900 font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Sliders className={`w-3.5 h-3.5 ${isProductWorkspace ? 'text-blue-600' : 'text-teal-700'}`} />
          <span>Data Input</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('canvas')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'canvas'
              ? 'bg-white text-slate-900 font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <LayoutGrid className={`w-3.5 h-3.5 ${isProductWorkspace ? 'text-blue-600' : 'text-teal-700'}`} />
          <span>{isProductWorkspace ? 'Diagram' : 'Swimlane Map'}</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('kaizen')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'kaizen'
              ? 'bg-white text-slate-900 font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Flame className="w-3.5 h-3.5 text-amber-600" />
          <span>Kaizen</span>
          {isProductWorkspace && activeProjectKind === 'single' && activeMap && activeMap.kaizenBursts.length > 0 && (
            <span className="text-[10px] font-mono font-bold px-1 rounded bg-amber-100 text-amber-800">
              {activeMap.kaizenBursts.length}
            </span>
          )}
          {!isProductWorkspace && activeSsmProject && activeSsmProject.currentState.kaizenLog.length > 0 && (
            <span className="text-[10px] font-mono font-bold px-1 rounded bg-amber-100 text-amber-800">
              {activeSsmProject.currentState.kaizenLog.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('presentation')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
            activeTab === 'presentation'
              ? isProductWorkspace
                ? 'bg-[#004677] text-white font-bold shadow-2xs'
                : 'bg-teal-700 text-white font-bold shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Presentation className="w-3.5 h-3.5" />
          <span>{isProductWorkspace ? 'Presentation' : 'Future & Export'}</span>
        </button>
      </nav>

      {/* Right: Primary Workspace CTA + Review Reminder + Print */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isProductWorkspace && dueReviewCount > 0 && onOpenReviewReminders && (
          <button
            type="button"
            onClick={onOpenReviewReminders}
            className="flex items-center gap-1 px-2 py-1.5 text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors whitespace-nowrap"
            title="VSM review due within 10 days"
          >
            <BellRing className="w-3.5 h-3.5 text-amber-700" />
            <span>Due ({dueReviewCount})</span>
          </button>
        )}

        <button
          type="button"
          onClick={onNewMap}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-white rounded-lg transition-colors whitespace-nowrap shadow-2xs ${
            isProductWorkspace
              ? 'bg-blue-600 hover:bg-blue-700'
              : 'bg-teal-700 hover:bg-teal-800'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isProductWorkspace ? 'New Product VSM' : 'New Service VSM'}</span>
        </button>

        <button
          type="button"
          onClick={handlePrint}
          disabled={!hasAnyActiveProject}
          className="flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          title="Print Diagram to PDF"
        >
          <Printer className="w-3.5 h-3.5 text-slate-700" />
          <span className="hidden 2xl:inline">Print</span>
        </button>
      </div>
    </header>
  );
};
