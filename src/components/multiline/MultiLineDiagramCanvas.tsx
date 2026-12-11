import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, ZoomBehavior } from 'd3-zoom';
import {
  AlertTriangle,
  Download,
  GitBranch,
  Layers,
  Maximize2,
  Sliders,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ComputedConnectionMetrics,
  ComputedLineMetrics,
  MultiLineEvaluationResult,
  MultiLineNetwork,
} from '../../types/multiLine';
import {
  isExternalDownstream,
  isExternalUpstream,
  normalizeBomQty,
  normalizeSplitRatio,
  roundTo,
} from '../../utils/multiLineMath';
import { TransportModeSymbol } from '../VsmTransportSymbols';
import {
  AuthenticCustomerCard,
  AuthenticFinishedWarehouseCard,
  AuthenticInterLineSymbol,
  AuthenticInventoryConnector,
  AuthenticPerformanceSummaryCard,
  AuthenticProductionControlCard,
  AuthenticRawWarehouseCard,
  AuthenticStationBox,
  AuthenticSupplierCard,
  truncateText,
  VSM_BUFFER_GAP,
  VSM_FG_W,
  VSM_RAW_W,
  VSM_STATION_H,
  VSM_STATION_W,
} from './VsmAuthenticSymbols';

interface MultiLineDiagramCanvasProps {
  network: MultiLineNetwork;
  evaluation: MultiLineEvaluationResult;
  onOpenDataInput: () => void;
  onExportExcel: () => void;
}

type DiagramDetailLevel = 'macro' | 'drilldown';

const INFO_BAND_Y = 14;
const INFO_BAND_H = 186;
const PHYS_BAND_Y = 212;
const SUMMARY_BAND_H = 264;
const SHEET_PAD_X = 40;

// Macro Line Box Dimensions (matching VSMCanvas Process Box visual weight)
const MACRO_LINE_W = 264;
const MACRO_LINE_H = 204;
const MACRO_COL_GAP = 196;
const MACRO_ROW_GAP = 54;

// Drill-Down Line Stream Dimensions (exact VSMCanvas station sizes + per-line sawtooth)
const LINE_HEADER_H = 38;
const STATION_TOP_OFFSET = 64; // leaves room for floating top bottleneck pill
const SAW_TOP_OFFSET = STATION_TOP_OFFSET + VSM_STATION_H + 22;
const SAW_MID_OFFSET = SAW_TOP_OFFSET + 54;
const LINE_STREAM_H = SAW_TOP_OFFSET + 124; // ~414px per line stream including its full sawtooth
const DRILL_ROW_GAP = 42;
const DRILL_COL_GAP = 228;

function getConnectionRatioLabel(cm: ComputedConnectionMetrics): string {
  const c = cm.connection;
  if (c.connectionType === 'parallel_split') {
    return `${Math.round(normalizeSplitRatio(c.splitRatioOrBomQty) * 100)}% Split`;
  }
  if (c.connectionType === 'converging_merge') {
    return `BOM ×${roundTo(normalizeBomQty(c.splitRatioOrBomQty), 2)}`;
  }
  return '1:1 Flow';
}

export const MultiLineDiagramCanvas: React.FC<MultiLineDiagramCanvasProps> = ({
  network,
  evaluation,
  onOpenDataInput,
  onExportExcel,
}) => {
  const [detailLevel, setDetailLevel] = useState<DiagramDetailLevel>('macro');
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [transform, setTransform] = useState<{ x: number; y: number; k: number }>({
    x: 24,
    y: 16,
    k: 0.72,
  });

  const { orderedLines, connections, summary } = evaluation;

  // Group lines into topological columns
  const columnGroups = useMemo(() => {
    const map = new Map<number, ComputedLineMetrics[]>();
    orderedLines.forEach((lm) => {
      const col = lm.topologicalColumn;
      const list = map.get(col) || [];
      list.push(lm);
      map.set(col, list);
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([colIndex, lines]) => ({ colIndex, lines }));
  }, [orderedLines]);

  // Identify incoming supplier connections & outgoing customer connections per line
  const supplierConnsByLine = useMemo(() => {
    const map = new Map<string, ComputedConnectionMetrics>();
    connections.forEach((cm) => {
      if (isExternalUpstream(cm.connection.fromLineId)) {
        map.set(cm.connection.toLineId, cm);
      }
    });
    return map;
  }, [connections]);

  const customerConnsByLine = useMemo(() => {
    const map = new Map<string, ComputedConnectionMetrics>();
    connections.forEach((cm) => {
      if (isExternalDownstream(cm.connection.toLineId)) {
        map.set(cm.connection.fromLineId, cm);
      }
    });
    return map;
  }, [connections]);

  const interLineConnections = useMemo(
    () =>
      connections.filter(
        (cm) =>
          !isExternalUpstream(cm.connection.fromLineId) &&
          !isExternalDownstream(cm.connection.toLineId)
      ),
    [connections]
  );

  // ============================================================================
  // MACRO LAYOUT (Authentic VSM 3-Band Engineering Sheet)
  // ============================================================================
  const macroLayout = useMemo(() => {
    const numCols = Math.max(1, columnGroups.length);
    const maxRows = Math.max(1, ...columnGroups.map((g) => g.lines.length));

    const hasRaw = supplierConnsByLine.size > 0;
    const rawX = SHEET_PAD_X + 12;
    const firstColX = hasRaw ? rawX + VSM_RAW_W + VSM_BUFFER_GAP : SHEET_PAD_X + 24;

    const physContentH =
      maxRows * MACRO_LINE_H + Math.max(0, maxRows - 1) * MACRO_ROW_GAP;
    const physBandH = Math.max(300, physContentH + 92);
    const physInnerTop = PHYS_BAND_Y + 56;

    const lineRects: Record<
      string,
      { x: number; y: number; w: number; h: number; cx: number; cy: number; colIdx: number }
    > = {};

    columnGroups.forEach((group, cIdx) => {
      const colX = firstColX + cIdx * (MACRO_LINE_W + MACRO_COL_GAP);
      const colH =
        group.lines.length * MACRO_LINE_H +
        Math.max(0, group.lines.length - 1) * MACRO_ROW_GAP;
      const startY = physInnerTop + (physContentH - colH) / 2;

      group.lines.forEach((lm, rIdx) => {
        const y = startY + rIdx * (MACRO_LINE_H + MACRO_ROW_GAP);
        lineRects[lm.line.lineId] = {
          x: colX,
          y,
          w: MACRO_LINE_W,
          h: MACRO_LINE_H,
          cx: colX + MACRO_LINE_W / 2,
          cy: y + MACRO_LINE_H / 2,
          colIdx: cIdx,
        };
      });
    });

    const lastColRight = firstColX + numCols * MACRO_LINE_W + (numCols - 1) * MACRO_COL_GAP;
    const fgX = lastColRight + VSM_BUFFER_GAP;
    const fgY = physInnerTop + (physContentH - MACRO_LINE_H) / 2;
    const rawY = physInnerTop + (physContentH - MACRO_LINE_H) / 2;

    const canvasW = Math.max(1460, fgX + VSM_FG_W + SHEET_PAD_X + 36);
    const summaryBandY = PHYS_BAND_Y + physBandH + 14;
    const canvasH = summaryBandY + SUMMARY_BAND_H + 18;

    return {
      canvasW,
      canvasH,
      physBandH,
      summaryBandY,
      hasRaw,
      rawX,
      rawY,
      fgX,
      fgY,
      lineRects,
      firstColX,
      lastColRight,
    };
  }, [columnGroups, supplierConnsByLine]);

  // ============================================================================
  // DRILL-DOWN LAYOUT (ALL LINES EXPANDED INTO EXACT SINGLE-LINE VSMs + CONNECTED SAWTOOTH)
  // ============================================================================
  const drillLayout = useMemo(() => {
    const colWidths: number[] = columnGroups.map((group) => {
      let maxW = VSM_STATION_W + 60;
      group.lines.forEach((lm) => {
        const n = Math.max(1, lm.stations.length);
        const hasRaw = supplierConnsByLine.has(lm.line.lineId);
        const hasFg = customerConnsByLine.has(lm.line.lineId);
        const stationsSpan = n * VSM_STATION_W + Math.max(0, n - 1) * VSM_BUFFER_GAP;
        const w =
          (hasRaw ? VSM_RAW_W + VSM_BUFFER_GAP : 0) +
          stationsSpan +
          (hasFg ? VSM_BUFFER_GAP + VSM_FG_W : 0) +
          48;
        if (w > maxW) maxW = w;
      });
      return maxW;
    });

    const colStarts: number[] = [];
    let cursorX = SHEET_PAD_X + 12;
    colWidths.forEach((w, idx) => {
      colStarts[idx] = cursorX;
      cursorX += w + (idx < colWidths.length - 1 ? DRILL_COL_GAP : 0);
    });

    const maxRows = Math.max(1, ...columnGroups.map((g) => g.lines.length));
    const physContentH =
      maxRows * LINE_STREAM_H + Math.max(0, maxRows - 1) * DRILL_ROW_GAP;
    const physBandH = Math.max(480, physContentH + 74);
    const physInnerTop = PHYS_BAND_Y + 46;

    interface StationBoxCoord {
      station: ComputedLineMetrics['stations'][number];
      x: number;
      y: number;
      w: number;
      h: number;
      centerX: number;
      centerY: number;
      rank: number;
      isPrimaryBottleneck: boolean;
    }

    interface DrillLaneCoord {
      lm: ComputedLineMetrics;
      x: number;
      y: number;
      w: number;
      h: number;
      colRight: number;
      hasRaw: boolean;
      rawX: number;
      rawY: number;
      hasFg: boolean;
      fgX: number;
      fgY: number;
      stations: StationBoxCoord[];
      stationTopY: number;
      stationMidY: number;
      sawMidY: number;
      sawStartX: number;
      sawEndX: number;
      firstStationIn: { x: number; y: number };
      lastStationOut: { x: number; y: number };
    }

    const lanes: Record<string, DrillLaneCoord> = {};

    columnGroups.forEach((group, cIdx) => {
      const colX = colStarts[cIdx];
      const colW = colWidths[cIdx];
      const colH =
        group.lines.length * LINE_STREAM_H +
        Math.max(0, group.lines.length - 1) * DRILL_ROW_GAP;
      const startY = physInnerTop + (physContentH - colH) / 2;

      group.lines.forEach((lm, rIdx) => {
        const laneY = startY + rIdx * (LINE_STREAM_H + DRILL_ROW_GAP);
        const hasRaw = supplierConnsByLine.has(lm.line.lineId);
        const hasFg = customerConnsByLine.has(lm.line.lineId);
        const stationTopY = laneY + STATION_TOP_OFFSET;
        const stationMidY = stationTopY + VSM_STATION_H / 2;
        const sawMidY = laneY + SAW_MID_OFFSET;

        // Compute station ranks by CT descending (exact VSMCanvas logic)
        const rankedIds = [...lm.stations]
          .sort((a, b) => b.cycleTimeSec - a.cycleTimeSec)
          .map((s) => s.id);
        const primaryId = rankedIds[0] || '';

        let xCursor = colX + 24;
        const rawX = xCursor;
        if (hasRaw) {
          xCursor += VSM_RAW_W + VSM_BUFFER_GAP;
        }

        const stationCoords: StationBoxCoord[] = lm.stations.map((st, sIdx) => {
          const sx = xCursor + sIdx * (VSM_STATION_W + VSM_BUFFER_GAP);
          return {
            station: st,
            x: sx,
            y: stationTopY,
            w: VSM_STATION_W,
            h: VSM_STATION_H,
            centerX: sx + VSM_STATION_W / 2,
            centerY: stationMidY,
            rank: rankedIds.indexOf(st.id) + 1,
            isPrimaryBottleneck: st.id === primaryId,
          };
        });

        const lastSt = stationCoords[stationCoords.length - 1];
        const firstSt = stationCoords[0];
        const fgX = lastSt ? lastSt.x + VSM_STATION_W + VSM_BUFFER_GAP : xCursor + VSM_STATION_W;
        const laneContentRight = hasFg
          ? fgX + VSM_FG_W + 24
          : (lastSt ? lastSt.x + VSM_STATION_W : xCursor + VSM_STATION_W) + 24;
        const laneW = Math.max(colW, laneContentRight - colX);

        const sawStartX = hasRaw
          ? rawX + VSM_RAW_W
          : firstSt
          ? firstSt.x
          : colX + 24;
        const sawEndX = hasFg
          ? fgX + VSM_FG_W * 0.5
          : lastSt
          ? lastSt.x + VSM_STATION_W
          : colX + laneW - 24;

        lanes[lm.line.lineId] = {
          lm,
          x: colX,
          y: laneY,
          w: laneW,
          h: LINE_STREAM_H,
          colRight: colX + colW,
          hasRaw,
          rawX,
          rawY: stationTopY,
          hasFg,
          fgX,
          fgY: stationTopY,
          stations: stationCoords,
          stationTopY,
          stationMidY,
          sawMidY,
          sawStartX,
          sawEndX,
          firstStationIn: {
            x: firstSt ? firstSt.x : colX + 24,
            y: stationMidY,
          },
          lastStationOut: {
            x: lastSt ? lastSt.x + VSM_STATION_W : colX + laneW - 24,
            y: stationMidY,
          },
        };
      });
    });

    const totalRight = cursorX + SHEET_PAD_X + 20;
    const canvasW = Math.max(1680, totalRight);
    const summaryBandY = PHYS_BAND_Y + physBandH + 14;
    const canvasH = summaryBandY + SUMMARY_BAND_H + 18;

    return {
      canvasW,
      canvasH,
      physBandH,
      summaryBandY,
      lanes,
    };
  }, [columnGroups, supplierConnsByLine, customerConnsByLine]);

  const activeCanvasW = detailLevel === 'macro' ? macroLayout.canvasW : drillLayout.canvasW;
  const activeCanvasH = detailLevel === 'macro' ? macroLayout.canvasH : drillLayout.canvasH;

  // ============================================================================
  // D3 ZOOM + SCREEN FIT + KEYBOARD SHORTCUTS (+, -, 0/F, Arrow Pan)
  // ============================================================================
  const applyFitToScreen = useCallback(() => {
    if (!svgRef.current || !viewportRef.current || !zoomBehaviorRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const vw = Math.max(320, rect.width);
    const vh = Math.max(240, rect.height);
    const pad = 20;
    const k = Math.min(
      1.12,
      Math.max(0.18, Math.min((vw - pad * 2) / activeCanvasW, (vh - pad * 2) / activeCanvasH))
    );
    const tx = (vw - activeCanvasW * k) / 2;
    const ty = Math.max(12, (vh - activeCanvasH * k) / 2);

    select(svgRef.current).call(
      zoomBehaviorRef.current.transform,
      zoomIdentity.translate(tx, ty).scale(k)
    );
  }, [activeCanvasW, activeCanvasH]);

  const handleStepZoom = useCallback((factor: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    select(svgRef.current).call(zoomBehaviorRef.current.scaleBy, factor);
  }, []);

  const handlePanBy = useCallback((dx: number, dy: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    select(svgRef.current).call(zoomBehaviorRef.current.translateBy, dx, dy);
  }, []);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = select(svgRef.current);
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.14, 2.8])
      .on('zoom', (event) => {
        setTransform({
          x: event.transform.x,
          y: event.transform.y,
          k: event.transform.k,
        });
      });

    zoomBehaviorRef.current = behavior;
    svg.call(behavior);
    const timer = window.setTimeout(() => applyFitToScreen(), 40);

    return () => {
      window.clearTimeout(timer);
      svg.on('.zoom', null);
    };
  }, [applyFitToScreen, network.id, detailLevel]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        handleStepZoom(1.2);
      } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        handleStepZoom(0.83);
      } else if (e.key === '0' || e.key === 'f' || e.key === 'F' || e.key === 'Escape') {
        e.preventDefault();
        applyFitToScreen();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePanBy(140, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handlePanBy(-140, 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handlePanBy(0, 140);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handlePanBy(0, -140);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStepZoom, applyFitToScreen, handlePanBy]);

  // ============================================================================
  // SHARED RENDERER: BAND 01 (INFORMATION FLOW & PRODUCTION CONTROL)
  // ============================================================================
  const renderInformationFlowBand = (
    canvasW: number,
    scheduleDropXs: number[],
    supplierTargets: Array<{
      label: string;
      leadDays: number;
      targetX: number;
      targetY: number;
      routeViaLeftMargin?: boolean;
      gutterX?: number;
    }>,
    scheduleDropY: number = PHYS_BAND_Y + 46
  ) => {
    const controlW = 276;
    const controlH = 98;
    const controlX = Math.round(canvasW / 2 - controlW / 2);
    const controlY = INFO_BAND_Y + 26;

    const customerW = 176;
    const customerX = canvasW - SHEET_PAD_X - customerW - 12;
    const customerY = INFO_BAND_Y + 30;

    const supStartX = SHEET_PAD_X + 16;
    const supY = INFO_BAND_Y + 42;
    const supW = 136;
    const supH = 64;
    const supPitch = 148;
    const visibleSuppliers =
      supplierTargets.length > 0
        ? supplierTargets.slice(0, 4)
        : [{ label: 'Raw Material', leadDays: 1.5, targetX: supStartX + 68, targetY: PHYS_BAND_Y + 56 }];

    const lastSupRight = supStartX + (visibleSuppliers.length - 1) * supPitch + supW;
    const ediMidX = (customerX + controlX + controlW) / 2;
    const forecastHubX = Math.max(lastSupRight + 18, supStartX + 160);
    const forecastMidX = (controlX + forecastHubX) / 2;
    const forecastBusY = INFO_BAND_Y + 30;
    const schedBusY = INFO_BAND_Y + 156;

    const minDropX =
      scheduleDropXs.length > 0
        ? Math.min(...scheduleDropXs, controlX + controlW / 2)
        : controlX + controlW / 2;
    const maxDropX =
      scheduleDropXs.length > 0
        ? Math.max(...scheduleDropXs, controlX + controlW / 2)
        : controlX + controlW / 2;

    return (
      <g>
        {/* Band 01 Backdrop */}
        <rect
          x="16"
          y={INFO_BAND_Y}
          width={canvasW - 32}
          height={INFO_BAND_H}
          rx="12"
          fill="rgba(248, 250, 252, 0.72)"
          stroke="#E2E8F0"
          strokeWidth="1"
        />
        <text
          x="32"
          y={INFO_BAND_Y + 18}
          fontSize="11"
          fontWeight="800"
          fill="#64748B"
          letterSpacing="0.08em"
        >
          01 · INFORMATION FLOW &amp; PRODUCTION CONTROL
        </text>

        {/* Electronic Info: Customer -> Production Control (⚡ EDI Orders) */}
        <path
          d={`M ${customerX} ${customerY + 46} L ${ediMidX + 16} ${customerY + 46} L ${
            ediMidX - 16
          } ${controlY + 32} L ${controlX + controlW} ${controlY + 48}`}
          fill="none"
          stroke="#2563EB"
          strokeWidth="2.25"
          markerEnd="url(#mlArrowBlue)"
        />
        <g transform={`translate(${ediMidX - 66}, ${controlY + 6})`}>
          <rect
            x="0"
            y="0"
            width="132"
            height="24"
            rx="6"
            fill="#EFF6FF"
            stroke="#93C5FD"
            strokeWidth="1.25"
          />
          <text x="66" y="16" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1D4ED8">
            ⚡ EDI Orders
          </text>
        </g>

        {/* Forecast & MRP Schedule: Production Control -> Supplier Bus */}
        <path
          d={`M ${controlX} ${controlY + 48} L ${forecastMidX + 14} ${controlY + 48} L ${
            forecastMidX - 14
          } ${forecastBusY + 12} L ${forecastHubX} ${forecastBusY} L ${
            supStartX + supW / 2
          } ${forecastBusY}`}
          fill="none"
          stroke="#2563EB"
          strokeWidth="2"
        />
        <g transform={`translate(${forecastMidX - 88}, ${controlY + 6})`}>
          <rect
            x="0"
            y="0"
            width="176"
            height="24"
            rx="6"
            fill="#EFF6FF"
            stroke="#93C5FD"
            strokeWidth="1.25"
          />
          <text x="88" y="16" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#1D4ED8">
            MRP Forecast · Takt Sync ({roundTo(summary.customerTaktSec, 1)}s)
          </text>
        </g>

        {/* Production Schedule Bus Line down to Floor */}
        <line
          x1={controlX + controlW / 2}
          y1={controlY + controlH}
          x2={controlX + controlW / 2}
          y2={schedBusY}
          stroke="#0F172A"
          strokeWidth="2"
        />
        <line
          x1={minDropX}
          y1={schedBusY}
          x2={maxDropX}
          y2={schedBusY}
          stroke="#0F172A"
          strokeWidth="2"
        />
        {scheduleDropXs.map((dx, idx) => (
          <g key={`sched-drop-${idx}`}>
            <line
              x1={dx}
              y1={schedBusY}
              x2={dx}
              y2={scheduleDropY}
              stroke="#475569"
              strokeWidth="1.75"
              strokeDasharray="6 4"
              markerEnd="url(#mlArrowDark)"
            />
            <circle cx={dx} cy={schedBusY} r="4" fill="#2563EB" />
          </g>
        ))}

        {/* Supplier Sawtooth Factory Boxes + Delivery Arrows & Truck Symbols */}
        {visibleSuppliers.map((sup, idx) => {
          const sx = supStartX + idx * supPitch;
          const startX = sx + supW / 2;
          const startY = supY + supH;

          // Clean orthogonal routing when delivering to stacked lower rows in Drill-Down
          let deliveryPath: string;
          let truckCx: number;
          let truckCy: number;

          if (sup.routeViaLeftMargin) {
            const gx = sup.gutterX ?? 24;
            const corridorY = PHYS_BAND_Y - 8 - (idx % 2) * 8;
            deliveryPath = `M ${startX} ${startY} L ${startX} ${corridorY} L ${gx} ${corridorY} L ${gx} ${sup.targetY} L ${sup.targetX} ${sup.targetY}`;
            truckCx = startX;
            truckCy = Math.round((startY + corridorY) / 2);
          } else {
            deliveryPath = `M ${startX} ${startY} L ${sup.targetX} ${sup.targetY}`;
            truckCx = (startX + sup.targetX) / 2;
            truckCy = Math.min(PHYS_BAND_Y + 28, (startY + sup.targetY) / 2);
          }

          return (
            <g key={`sup-${idx}`}>
              <line
                x1={startX}
                y1={forecastBusY}
                x2={startX}
                y2={supY + 10}
                stroke="#2563EB"
                strokeWidth="1.6"
                strokeDasharray="4 3"
                markerEnd="url(#mlArrowBlue)"
              />
              <AuthenticSupplierCard
                x={sx}
                y={supY}
                width={supW}
                height={supH}
                name={sup.label}
                subLabel={`${roundTo(sup.leadDays, 1)}d · TRUCK`}
                isCritical={idx === 0}
              />
              <path
                d={deliveryPath}
                fill="none"
                stroke="#0F172A"
                strokeWidth="2"
                markerEnd="url(#mlArrowDark)"
              />
              <TransportModeSymbol
                mode="truck"
                leadTimeDays={roundTo(sup.leadDays, 1)}
                cx={truckCx}
                cy={truckCy}
                scale={0.76}
              />
            </g>
          );
        })}

        {/* Production Control Dark-Header Card */}
        <AuthenticProductionControlCard
          x={controlX}
          y={controlY}
          width={controlW}
          height={controlH}
          title="PRODUCTION CONTROL"
          subtitle={`${network.name}`}
          channel="Electronic EDI / Mixed-Model MRP"
          horizon={`${orderedLines.length} Lines · Takt ${roundTo(summary.customerTaktSec, 1)}s`}
        />

        {/* Customer Sawtooth Factory Card */}
        <AuthenticCustomerCard
          x={customerX}
          y={customerY}
          customerName={network.facility || 'OEM Customer'}
          dailyDemandUnits={summary.customerDailyDemand}
          taktSec={summary.customerTaktSec}
        />
      </g>
    );
  };

  // ============================================================================
  // SHARED RENDERER: BAND 03 (COMBINED SAWTOOTH TIMELINE & PERFORMANCE SUMMARY)
  // ============================================================================
  const renderCombinedSummaryBand = (canvasW: number, summaryBandY: number) => {
    const legendX = 36;
    const legendY = summaryBandY + 50;
    const cardW = 375;
    const cardX = canvasW - cardW - 28;
    const cardY = summaryBandY + 18;

    const waveStartX = legendX + 182;
    const waveEndX = cardX - 30;
    const waveSpan = Math.max(360, waveEndX - waveStartX);
    const midY = summaryBandY + 132;
    const taktLineY = midY + 42;

    // Build authentic critical-path sawtooth segments (NVA peaks & VA troughs)
    const criticalLines = orderedLines.filter((lm) => lm.isOnCriticalPath);
    const displayLines = criticalLines.length > 0 ? criticalLines : orderedLines;

    type SummarySeg = {
      kind: 'nva' | 'va';
      label: string;
      subLabel?: string;
      isBottleneck?: boolean;
      color?: string;
    };
    const segs: SummarySeg[] = [];

    // Initial raw material wait (from first supplier edge)
    const firstSup = supplierConnsByLine.get(displayLines[0]?.line.lineId || '');
    if (firstSup) {
      segs.push({
        kind: 'nva',
        label: `${roundTo(firstSup.totalEdgeLeadTimeDays, 2)}d`,
        subLabel: 'Raw Mat',
      });
    }

    displayLines.forEach((lm, idx) => {
      segs.push({
        kind: 'va',
        label: `${roundTo(lm.totalVaSec, 1)} sec`,
        subLabel: `${lm.line.lineId} (VA)`,
        isBottleneck: lm.status === 'over_takt',
      });
      if (lm.totalWipWaitDays > 0) {
        segs.push({
          kind: 'nva',
          label: `${roundTo(lm.totalWipWaitDays, 2)}d`,
          subLabel: `${lm.line.lineId} WIP`,
        });
      }
      if (idx < displayLines.length - 1) {
        const nextLine = displayLines[idx + 1];
        const edge = interLineConnections.find(
          (c) =>
            c.connection.fromLineId === lm.line.lineId &&
            c.connection.toLineId === nextLine.line.lineId
        );
        if (edge) {
          segs.push({
            kind: 'nva',
            label: `${roundTo(edge.totalEdgeLeadTimeDays, 2)}d`,
            subLabel: 'Supermarket',
          });
        }
      }
    });

    const lastCust = customerConnsByLine.get(
      displayLines[displayLines.length - 1]?.line.lineId || ''
    );
    if (lastCust) {
      segs.push({
        kind: 'nva',
        label: `${roundTo(lastCust.totalEdgeLeadTimeDays, 2)}d`,
        subLabel: 'FG Hold',
        color: '#DBEAFE',
      });
    }

    const segW = waveSpan / Math.max(1, segs.length);
    const wavePts: string[] = [];

    return (
      <g>
        <rect
          x="16"
          y={summaryBandY}
          width={canvasW - 32}
          height={SUMMARY_BAND_H}
          rx="12"
          fill="rgba(248, 250, 252, 0.75)"
          stroke="#E2E8F0"
          strokeWidth="1"
        />
        <text
          x="32"
          y={summaryBandY + 22}
          fontSize="12"
          fontWeight="800"
          fill="#64748B"
          letterSpacing="0.08em"
        >
          03 · COMBINED VALUE-ADDED VS. NON-VALUE-ADDED SAWTOOTH TIMELINE (CRITICAL PATH:{' '}
          {summary.criticalPathLineIds.join(' → ') || 'ALL LINES'})
        </text>

        {/* Exact VSMCanvas Legend Block (Left) */}
        <g transform={`translate(${legendX}, ${legendY})`}>
          <rect
            x="0"
            y="0"
            width="160"
            height="42"
            rx="6"
            fill="#FFFFFF"
            stroke="#0F172A"
            strokeWidth="1.75"
          />
          <text x="80" y="18" textAnchor="middle" fontSize="11" fontWeight="900" fill="#0F172A">
            NON-VALUE ADDED
          </text>
          <text x="80" y="33" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#64748B">
            Inventory &amp; Wait (Days)
          </text>

          <rect
            x="0"
            y="48"
            width="160"
            height="42"
            rx="6"
            fill="#ECFDF5"
            stroke="#059669"
            strokeWidth="1.75"
          />
          <text x="80" y="66" textAnchor="middle" fontSize="11" fontWeight="900" fill="#047857">
            VALUE ADDED
          </text>
          <text x="80" y="81" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#059669">
            Process Time (Seconds)
          </text>
        </g>

        {/* Continuous Baseline & Takt Reference Line */}
        <line
          x1={waveStartX}
          y1={midY}
          x2={waveEndX}
          y2={midY}
          stroke="#CBD5E1"
          strokeWidth="1.25"
          strokeDasharray="3 3"
        />
        <line
          x1={waveStartX}
          y1={taktLineY}
          x2={waveEndX}
          y2={taktLineY}
          stroke="#F59E0B"
          strokeWidth="1.25"
          strokeDasharray="5 4"
          opacity="0.75"
        />
        <text
          x={waveStartX + 4}
          y={taktLineY - 4}
          fontSize="8.5"
          fontWeight="800"
          fill="#B45309"
          className="font-mono"
        >
          SYSTEM TAKT ({roundTo(summary.customerTaktSec, 1)}s)
        </text>

        {/* Connected Sawtooth Peaks & Troughs */}
        {segs.map((seg, idx) => {
          const x1 = waveStartX + idx * segW;
          const x2 = x1 + segW;
          const cx = (x1 + x2) / 2;
          const peakH = 44;
          const troughD = 48;

          if (seg.kind === 'nva') {
            const topY = midY - peakH;
            wavePts.push(idx === 0 ? `M ${x1} ${midY}` : `L ${x1} ${midY}`);
            wavePts.push(`L ${x1} ${topY} L ${x2} ${topY} L ${x2} ${midY}`);
            return (
              <g key={`sum-seg-${idx}`}>
                <rect
                  x={x1}
                  y={topY}
                  width={segW}
                  height={peakH}
                  fill={seg.color || '#FEF3C7'}
                  opacity="0.54"
                />
                <path
                  d={`M ${x1} ${midY} L ${x1} ${topY} L ${x2} ${topY} L ${x2} ${midY}`}
                  stroke="#0F172A"
                  strokeWidth="2.75"
                  fill="none"
                />
                <text
                  x={cx}
                  y={topY - 7}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="900"
                  fill="#0F172A"
                  className="font-mono"
                >
                  {seg.label}
                </text>
                {seg.subLabel && (
                  <text
                    x={cx}
                    y={topY + 18}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="700"
                    fill="#64748B"
                  >
                    {seg.subLabel}
                  </text>
                )}
              </g>
            );
          }

          const botY = midY + troughD;
          const strokeCol = seg.isBottleneck ? '#DC2626' : '#059669';
          const fillCol = seg.isBottleneck ? '#FEE2E2' : '#D1FAE5';
          wavePts.push(idx === 0 ? `M ${x1} ${midY}` : `L ${x1} ${midY}`);
          wavePts.push(`L ${x1} ${botY} L ${x2} ${botY} L ${x2} ${midY}`);

          return (
            <g key={`sum-seg-${idx}`}>
              <rect x={x1} y={midY} width={segW} height={troughD} fill={fillCol} opacity="0.6" />
              <rect x={x1} y={botY - 5} width={segW} height={5} fill={strokeCol} opacity="0.45" />
              <path
                d={`M ${x1} ${midY} L ${x1} ${botY} L ${x2} ${botY} L ${x2} ${midY}`}
                stroke={strokeCol}
                strokeWidth="3.5"
                fill="none"
              />
              <text
                x={cx}
                y={botY + 17}
                textAnchor="middle"
                fontSize="12.5"
                fontWeight="900"
                fill={seg.isBottleneck ? '#DC2626' : '#047857'}
                className="font-mono"
              >
                {seg.label}
              </text>
              {seg.subLabel && (
                <text
                  x={cx}
                  y={botY + 31}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="800"
                  fill="#475569"
                  className="font-mono"
                >
                  {seg.subLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Exact Executive Value Stream Performance Summary Scorecard (Bottom Right) */}
        <AuthenticPerformanceSummaryCard x={cardX} y={cardY} evaluation={evaluation} />
      </g>
    );
  };

  // ============================================================================
  // MACRO LINE DATA BOX (Exact VSMCanvas.tsx Process Box aesthetic for Macro View)
  // ============================================================================
  const renderMacroLineCard = (
    lm: ComputedLineMetrics,
    rect: { x: number; y: number; w: number; h: number }
  ) => {
    const safeTakt = Math.max(0.01, lm.taktTimeSec || 1);
    const ct = roundTo(lm.bottleneckCtSec, 1);
    const ratio = roundTo(ct / safeTakt, 2);
    const pct = Math.round((ct / safeTakt) * 100);
    const deltaSec = roundTo(ct - safeTakt, 1);

    const isOverTakt = lm.status === 'over_takt';
    const isNearTakt = lm.status === 'near_takt';
    const barMaxWidth = rect.w - 24;
    const taktThresholdX = Math.round(barMaxWidth * 0.8);
    const barFillWidth = Math.min(barMaxWidth, Math.max(6, Math.round(ratio * taktThresholdX)));
    const barColor = isOverTakt ? '#DC2626' : isNearTakt ? '#D97706' : '#10B981';

    return (
      <g
        key={`macro-line-${lm.line.lineId}`}
        transform={`translate(${rect.x}, ${rect.y})`}
        filter="url(#mlCardElevation)"
      >
        {(isOverTakt || lm.isOnCriticalPath) && (
          <rect
            x="-5"
            y="-5"
            width={rect.w + 10}
            height={rect.h + 10}
            rx="14"
            fill="none"
            stroke={isOverTakt ? '#EF4444' : '#2563EB'}
            strokeWidth="2.4"
            strokeDasharray="6 3"
            opacity="0.85"
          />
        )}

        {/* Top Callout Pill */}
        {(isOverTakt || lm.isOnCriticalPath) && (
          <g transform="translate(12, -23)">
            <rect
              x="0"
              y="0"
              width={rect.w - 24}
              height="19"
              rx="5"
              fill={isOverTakt ? '#DC2626' : '#1D4ED8'}
            />
            <text
              x={(rect.w - 24) / 2}
              y="13"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="900"
              fill="#FFFFFF"
              letterSpacing="0.03em"
            >
              {isOverTakt
                ? `⚠ OVER TAKT · ${ratio}x TAKT (${pct}%)`
                : `★ CRITICAL PATH · ${lm.stations.length} STATIONS`}
            </text>
          </g>
        )}

        {/* Card Body */}
        <rect
          x="0"
          y="0"
          width={rect.w}
          height={rect.h}
          rx="10"
          fill="#FFFFFF"
          stroke={isOverTakt ? '#DC2626' : lm.isOnCriticalPath ? '#2563EB' : '#0F172A'}
          strokeWidth={isOverTakt || lm.isOnCriticalPath ? '2.75' : '2.25'}
        />

        {/* Header */}
        <path
          d={`M 0 10 C 0 4 4 0 10 0 L ${rect.w - 10} 0 C ${rect.w - 4} 0 ${rect.w} 4 ${
            rect.w
          } 10 L ${rect.w} 44 L 0 44 Z`}
          fill={isOverTakt ? '#FEF2F2' : lm.isOnCriticalPath ? '#EFF6FF' : '#F8FAFC'}
        />
        <line
          x1="0"
          y1="44"
          x2={rect.w}
          y2="44"
          stroke={isOverTakt ? '#FCA5A5' : lm.isOnCriticalPath ? '#93C5FD' : '#0F172A'}
          strokeWidth="1.75"
        />

        <text
          x={rect.w / 2}
          y="19"
          textAnchor="middle"
          fontSize="13"
          fontWeight="900"
          fill={isOverTakt ? '#991B1B' : '#0F172A'}
          letterSpacing="0.03em"
        >
          {truncateText(`${lm.line.lineId}: ${lm.line.lineName}`, 26).toUpperCase()}
        </text>

        {/* Concentric Operator Symbol */}
        <g transform="translate(12, 24)">
          <circle cx="6.5" cy="6.5" r="6.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.75" />
          <circle cx="6.5" cy="6.5" r="2.5" fill="#0F172A" />
          <text x="18" y="10.5" fontSize="10.5" fontWeight="800" fill="#334155">
            {roundTo(lm.totalWeightedFte, 2)} FTE · {lm.stations.length} Stn
          </text>
        </g>

        {/* Line Type Badge */}
        <g transform={`translate(${rect.w - 94}, 24)`}>
          <rect
            x="0"
            y="0"
            width="82"
            height="15"
            rx="4"
            fill={isOverTakt ? '#DC2626' : '#ECFDF5'}
            stroke={isOverTakt ? '#DC2626' : '#10B981'}
            strokeWidth="1.2"
          />
          <text
            x="41"
            y="10.5"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="900"
            fill={isOverTakt ? '#FFFFFF' : '#047857'}
          >
            {lm.line.lineType === 'feeder_subassembly'
              ? 'FEEDER LINE'
              : lm.line.lineType === 'parallel_sister'
              ? 'PARALLEL'
              : 'MAIN ASSY'}
          </text>
        </g>

        {/* 4 Data Rows + 5th Takt Ratio Bar */}
        <g transform="translate(0, 44)">
          <line x1="0" y1="31" x2={rect.w} y2="31" stroke="#E2E8F0" strokeWidth="1.25" />
          <line x1="0" y1="62" x2={rect.w} y2="62" stroke="#E2E8F0" strokeWidth="1.25" />
          <line x1="0" y1="93" x2={rect.w} y2="93" stroke="#E2E8F0" strokeWidth="1.25" />
          <line x1="0" y1="124" x2={rect.w} y2="124" stroke="#CBD5E1" strokeWidth="1.5" />

          <text x="12" y="20" fontSize="11.5" fontWeight="600" fill="#475569">
            Bottleneck CT
          </text>
          <text
            x={rect.w - 12}
            y="20"
            textAnchor="end"
            fontSize="13"
            fontWeight="900"
            fill={isOverTakt ? '#DC2626' : '#0F172A'}
            className="font-mono"
          >
            {ct}s (Eff {roundTo(lm.bottleneckEffectiveCtSec, 1)}s)
          </text>

          <text x="12" y="51" fontSize="11.5" fontWeight="600" fill="#475569">
            Line Takt / Demand
          </text>
          <text
            x={rect.w - 12}
            y="51"
            textAnchor="end"
            fontSize="12"
            fontWeight="800"
            fill="#1D4ED8"
            className="font-mono"
          >
            {roundTo(lm.taktTimeSec, 1)}s · {Math.round(lm.effectiveDailyDemand).toLocaleString()}/d
          </text>

          <text x="12" y="82" fontSize="11.5" fontWeight="600" fill="#475569">
            Line VA / Lead Time
          </text>
          <text
            x={rect.w - 12}
            y="82"
            textAnchor="end"
            fontSize="12"
            fontWeight="800"
            fill="#0F172A"
            className="font-mono"
          >
            {roundTo(lm.totalVaSec, 0)}s · {roundTo(lm.totalLeadTimeDays, 2)}d
          </text>

          <text x="12" y="113" fontSize="11.5" fontWeight="600" fill="#475569">
            Rolled FPY / Shifts
          </text>
          <text
            x={rect.w - 12}
            y="113"
            textAnchor="end"
            fontSize="12"
            fontWeight="800"
            fill="#059669"
            className="font-mono"
          >
            {roundTo(lm.firstPassYieldPct, 1)}% · {lm.line.shiftsPerDay}sh
          </text>

          {/* 5th Row: C/T : TAKT RATIO Progress Bar */}
          <g transform="translate(12, 129)">
            <text x="0" y="11" fontSize="9.5" fontWeight="800" fill="#475569">
              C/T : TAKT RATIO
            </text>
            <text
              x={barMaxWidth}
              y="11"
              textAnchor="end"
              fontSize="10"
              fontWeight="900"
              fill={barColor}
              className="font-mono"
            >
              {pct}% ({deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`})
            </text>
            <rect
              x="0"
              y="16"
              width={barMaxWidth}
              height="8"
              rx="4"
              fill="#F1F5F9"
              stroke="#CBD5E1"
              strokeWidth="0.75"
            />
            <rect x="0" y="16" width={barFillWidth} height="8" rx="4" fill={barColor} />
            <line
              x1={taktThresholdX}
              y1="14"
              x2={taktThresholdX}
              y2="26"
              stroke="#0F172A"
              strokeWidth="1.75"
            />
          </g>
        </g>
      </g>
    );
  };

  // ============================================================================
  // RENDER COMPONENT
  // ============================================================================
  const customerPosX = activeCanvasW - SHEET_PAD_X - 176 - 12;
  const customerPosY = INFO_BAND_Y + 30;

  return (
    <div className="w-full h-full flex flex-col overflow-hidden bg-slate-100 select-none">
      {/* SINGLE COMPACT TOP BAR (No KPI card strips or extra rows) */}
      <div className="px-4 py-1.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0 no-print">
        {/* Left: View Level Switcher + Data Input / Export */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Multi-Line Diagram Detail Level"
            className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={detailLevel === 'macro'}
              onClick={() => setDetailLevel('macro')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                detailLevel === 'macro'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Macro View</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailLevel === 'drilldown'}
              onClick={() => setDetailLevel('drilldown')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                detailLevel === 'drilldown'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Drill Down (All Stations)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenDataInput}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sliders className="w-3.5 h-3.5 text-blue-600" />
            <span>Edit Data</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Export Multi-Line Workbook (.xlsx)"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>Export (.xlsx)</span>
          </button>
        </div>

        {/* Center: Compact Inline VSM Metrics Readout */}
        <div className="hidden lg:flex items-center gap-3 px-3 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 tabular-nums truncate">
          <span>
            Takt: <strong className="text-slate-900">{roundTo(summary.customerTaktSec, 1)}s</strong>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Lead Time:{' '}
            <strong className="text-slate-900">{roundTo(summary.combinedLeadTimeDays, 2)}d</strong>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            VA: <strong className="text-emerald-700">{roundTo(summary.combinedVaSec, 1)}s</strong>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            PCE:{' '}
            <strong className="text-blue-700">{roundTo(summary.valueAddedRatioPct, 3)}%</strong>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            FTE: <strong className="text-slate-900">{roundTo(summary.totalWeightedFte, 2)}</strong>
          </span>
          {summary.hasStarvationRisk && (
            <>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1 font-sans font-bold text-red-600">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Starvation Risk</span>
              </span>
            </>
          )}
        </div>

        {/* Right: Zoom Controls */}
        <div className="flex items-center gap-1 bg-slate-100 rounded-lg border border-slate-200 p-0.5 shrink-0">
          <button
            type="button"
            onClick={applyFitToScreen}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white rounded-md transition-colors whitespace-nowrap"
            title="Screen Fit (Keyboard: 0 or F)"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Screen Fit</span>
          </button>
          <button
            type="button"
            onClick={() => handleStepZoom(0.83)}
            aria-label="Zoom out"
            className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded"
            title="Zoom Out (Keyboard: -)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span
            data-testid="ml-zoom-percent"
            className="font-mono text-[11px] font-bold text-slate-700 px-1.5 min-w-[40px] text-center tabular-nums"
          >
            {Math.round(transform.k * 100)}%
          </span>
          <button
            type="button"
            onClick={() => handleStepZoom(1.2)}
            aria-label="Zoom in"
            className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded"
            title="Zoom In (Keyboard: +)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* FULL-SCREEN INTERACTIVE VSM SVG VIEWPORT */}
      <div
        ref={viewportRef}
        className="flex-1 w-full h-full overflow-hidden relative cursor-grab active:cursor-grabbing bg-white"
      >
        <svg
          ref={svgRef}
          data-testid="multiline-vsm-svg"
          width="100%"
          height="100%"
          className="w-full h-full block bg-white"
        >
          <defs>
            {/* Exact VSMCanvas Engineering Grid (Minor 24px + Major 96px) */}
            <pattern id="mlMinorGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#E2E8F0" strokeWidth="0.75" />
            </pattern>
            <pattern id="mlEngGrid" width="96" height="96" patternUnits="userSpaceOnUse">
              <rect width="96" height="96" fill="url(#mlMinorGrid)" />
              <path d="M 96 0 L 0 0 0 96" fill="none" stroke="#CBD5E1" strokeWidth="1.25" />
            </pattern>

            <marker
              id="mlArrowDark"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0F172A" />
            </marker>
            <marker
              id="mlArrowBlue"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#2563EB" />
            </marker>
            <marker
              id="mlArrowRed"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#DC2626" />
            </marker>

            <filter id="mlCardElevation" x="-8%" y="-8%" width="116%" height="120%">
              <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0F172A" floodOpacity="0.07" />
            </filter>
          </defs>

          <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
            {/* Outer VSM Engineering Sheet */}
            <rect
              x="0"
              y="0"
              width={activeCanvasW}
              height={activeCanvasH}
              rx="12"
              fill="#FFFFFF"
              stroke="#CBD5E1"
              strokeWidth="1.5"
            />
            <rect
              x="0"
              y="0"
              width={activeCanvasW}
              height={activeCanvasH}
              rx="12"
              fill="url(#mlEngGrid)"
              pointerEvents="none"
            />

            {/* ============================================================== */}
            {/* MACRO VIEW (AUTHENTIC 3-BAND VSM DIAGRAM)                      */}
            {/* ============================================================== */}
            {detailLevel === 'macro' && (() => {
              const scheduleDropXs = columnGroups.map((g) => {
                const firstLine = g.lines[0];
                return firstLine ? macroLayout.lineRects[firstLine.line.lineId].cx : 400;
              });

              const supTargets = Array.from(supplierConnsByLine.entries()).map(([lineId, cm]) => {
                const lm = evaluation.linesById[lineId];
                return {
                  label: lm ? `${lm.line.lineId} Sup.` : 'Raw Mat Sup.',
                  leadDays: cm.totalEdgeLeadTimeDays,
                  targetX: macroLayout.rawX + VSM_RAW_W / 2,
                  targetY: macroLayout.rawY,
                };
              });

              const totalRawStock = Array.from(supplierConnsByLine.values()).reduce(
                (acc, c) => acc + c.connection.interLineWipUnits,
                0
              );
              const maxRawDays = Math.max(
                0,
                ...Array.from(supplierConnsByLine.values()).map((c) => c.totalEdgeLeadTimeDays)
              );
              const entryLines = columnGroups[0]?.lines || [];
              const terminalLines = columnGroups[columnGroups.length - 1]?.lines || [];
              const totalFgStock = Array.from(customerConnsByLine.values()).reduce(
                (acc, c) => acc + c.connection.interLineWipUnits,
                0
              );
              const maxFgDays = Math.max(
                0,
                ...Array.from(customerConnsByLine.values()).map((c) => c.totalEdgeLeadTimeDays)
              );

              return (
                <g>
                  {/* Band 02 Backdrop painted FIRST so Band 01 trucks & arrows sit crisply on top */}
                  <rect
                    x="16"
                    y={PHYS_BAND_Y}
                    width={macroLayout.canvasW - 32}
                    height={macroLayout.physBandH}
                    rx="12"
                    fill="rgba(255, 255, 255, 0.72)"
                    stroke="#E2E8F0"
                    strokeWidth="1"
                  />
                  <text
                    x="32"
                    y={PHYS_BAND_Y + 22}
                    fontSize="12"
                    fontWeight="800"
                    fill="#64748B"
                    letterSpacing="0.08em"
                  >
                    02 · PHYSICAL MATERIAL FLOW &amp; PRODUCTION LINES (MACRO VIEW — CLICK DRILL DOWN FOR ALL STATIONS)
                  </text>

                  {/* Band 01 (painted after Band 02 backdrop so delivery trucks & arrows stay 100% sharp) */}
                  {renderInformationFlowBand(
                    macroLayout.canvasW,
                    scheduleDropXs,
                    supTargets,
                    PHYS_BAND_Y + 54
                  )}

                  {/* Parallel Load-Sharing Frame (if any) */}
                  {summary.parallelGroups.map((pg) => {
                    const rects = pg.memberLineIds
                      .map((id) => macroLayout.lineRects[id])
                      .filter(Boolean);
                    if (rects.length < 2) return null;
                    const minX = Math.min(...rects.map((r) => r.x)) - 16;
                    const minY = Math.min(...rects.map((r) => r.y)) - 34;
                    const maxX = Math.max(...rects.map((r) => r.x + r.w)) + 16;
                    const maxY = Math.max(...rects.map((r) => r.y + r.h)) + 16;
                    return (
                      <g key={`pg-macro-${pg.groupId}`}>
                        <rect
                          x={minX}
                          y={minY}
                          width={maxX - minX}
                          height={maxY - minY}
                          rx="12"
                          fill="#EFF6FF"
                          fillOpacity="0.45"
                          stroke="#3B82F6"
                          strokeWidth="1.5"
                          strokeDasharray="6 4"
                        />
                        <text
                          x={minX + 12}
                          y={minY - 6}
                          fontSize="10"
                          fontWeight="800"
                          fill="#1D4ED8"
                          letterSpacing="0.05em"
                        >
                          PARALLEL LOAD-SHARING (COMBINED CT {roundTo(pg.combinedParallelCtSec, 1)}s)
                        </text>
                      </g>
                    );
                  })}

                  {/* Incoming Raw Material Warehouse + Connectors to Entry Lines */}
                  {macroLayout.hasRaw && (
                    <>
                      <AuthenticRawWarehouseCard
                        x={macroLayout.rawX}
                        y={macroLayout.rawY}
                        lineName={network.name}
                        stockUnits={totalRawStock}
                        agingDays={maxRawDays}
                        products={entryLines[0]?.products || []}
                      />
                      {entryLines.map((lm) => {
                        const r = macroLayout.lineRects[lm.line.lineId];
                        const cm = supplierConnsByLine.get(lm.line.lineId);
                        if (!r) return null;
                        const sx = macroLayout.rawX + VSM_RAW_W;
                        const sy = macroLayout.rawY + MACRO_LINE_H / 2;
                        const busX = sx + 22;
                        const triCx = Math.round((busX + r.x) / 2);
                        return (
                          <g key={`macro-raw-conn-${lm.line.lineId}`}>
                            <path
                              d={`M ${sx} ${sy} L ${busX} ${sy} L ${busX} ${r.cy} L ${
                                cm ? triCx - 28 : r.x
                              } ${r.cy}`}
                              fill="none"
                              stroke="#0F172A"
                              strokeWidth="2.5"
                              markerEnd={cm ? undefined : 'url(#mlArrowDark)'}
                            />
                            {cm && (
                              <>
                                <line
                                  x1={triCx + 28}
                                  y1={r.cy}
                                  x2={r.x - 2}
                                  y2={r.cy}
                                  stroke="#0F172A"
                                  strokeWidth="2.5"
                                  markerEnd="url(#mlArrowDark)"
                                />
                                <g transform={`translate(${triCx - 28}, ${r.cy - 22})`}>
                                  <polygon
                                    points="28,0 56,42 0,42"
                                    fill="#FFFFFF"
                                    stroke="#0F172A"
                                    strokeWidth="2.2"
                                  />
                                  <text
                                    x="28"
                                    y="33"
                                    textAnchor="middle"
                                    fontSize="15"
                                    fontWeight="900"
                                    fill="#0F172A"
                                  >
                                    I
                                  </text>
                                  <text
                                    x="28"
                                    y="57"
                                    textAnchor="middle"
                                    fontSize="10.5"
                                    fontWeight="900"
                                    fill="#0F172A"
                                    className="font-mono"
                                  >
                                    {Math.round(cm.connection.interLineWipUnits).toLocaleString()}
                                  </text>
                                  <text
                                    x="28"
                                    y="69"
                                    textAnchor="middle"
                                    fontSize="9.5"
                                    fontWeight="700"
                                    fill="#475569"
                                  >
                                    {roundTo(cm.totalEdgeLeadTimeDays, 2)}d RM
                                  </text>
                                </g>
                              </>
                            )}
                          </g>
                        );
                      })}
                    </>
                  )}

                  {/* Inter-Line Connections & Authentic Supermarket / I Triangles */}
                  {interLineConnections.map((cm) => {
                    const fromR = macroLayout.lineRects[cm.connection.fromLineId];
                    const toR = macroLayout.lineRects[cm.connection.toLineId];
                    if (!fromR || !toR) return null;
                    const sx = fromR.x + fromR.w;
                    const sy = fromR.cy;
                    const ex = toR.x;
                    const ey = toR.cy;
                    const midX = (sx + ex) / 2;
                    const isPull = cm.connection.interLineFlowMode === 'pull_supermarket';
                    const strokeCol = cm.isStarvationRisk
                      ? '#DC2626'
                      : isPull
                      ? '#2563EB'
                      : '#0F172A';
                    const marker = cm.isStarvationRisk
                      ? 'url(#mlArrowRed)'
                      : isPull
                      ? 'url(#mlArrowBlue)'
                      : 'url(#mlArrowDark)';

                    return (
                      <g key={`macro-edge-${cm.connection.id}`}>
                        <path
                          d={`M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ey} L ${ex} ${ey}`}
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth={isPull ? '2.75' : '4.5'}
                          strokeDasharray={isPull ? '8 5' : cm.connection.interLineFlowMode === 'push' ? '8 4' : undefined}
                          markerEnd={marker}
                        />
                        <AuthenticInterLineSymbol
                          cx={midX}
                          cy={sy}
                          wipUnits={cm.connection.interLineWipUnits}
                          waitDays={cm.totalEdgeLeadTimeDays}
                          flowMode={cm.connection.interLineFlowMode}
                          ratioLabel={getConnectionRatioLabel(cm)}
                          isStarvationRisk={cm.isStarvationRisk}
                        />
                      </g>
                    );
                  })}

                  {/* Production Line VSM Cards */}
                  {orderedLines.map((lm) => {
                    const r = macroLayout.lineRects[lm.line.lineId];
                    if (!r) return null;
                    return renderMacroLineCard(lm, r);
                  })}

                  {/* Terminal Line(s) -> Finished Goods Warehouse -> Delivery Truck -> Customer */}
                  {terminalLines.map((lm) => {
                    const r = macroLayout.lineRects[lm.line.lineId];
                    if (!r) return null;
                    const sx = r.x + r.w;
                    const sy = r.cy;
                    const ex = macroLayout.fgX;
                    const ey = macroLayout.fgY + MACRO_LINE_H / 2;
                    const midX = (sx + ex) / 2;
                    return (
                      <g key={`macro-fg-conn-${lm.line.lineId}`}>
                        <path
                          d={`M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ey} L ${ex} ${ey}`}
                          fill="none"
                          stroke="#0F172A"
                          strokeWidth="2.5"
                          markerEnd="url(#mlArrowDark)"
                        />
                      </g>
                    );
                  })}

                  <AuthenticFinishedWarehouseCard
                    x={macroLayout.fgX}
                    y={macroLayout.fgY}
                    units={totalFgStock}
                    holdDays={maxFgDays}
                  />

                  {/* Outbound Shipment Arrow & Truck up to Customer */}
                  {(() => {
                    const x1 = macroLayout.fgX + VSM_FG_W / 2;
                    const y1 = macroLayout.fgY;
                    const x2 = customerPosX + 88;
                    const y2 = customerPosY + 92;
                    const tx = Math.round((x1 + x2) / 2 - 44);
                    const ty = Math.round((y1 + y2) / 2 - 15);
                    return (
                      <g>
                        <path
                          d={`M ${x1} ${y1} L ${x2} ${y2}`}
                          fill="none"
                          stroke="#0F172A"
                          strokeWidth="2.25"
                          markerEnd="url(#mlArrowDark)"
                        />
                        <g transform={`translate(${tx}, ${ty})`} filter="url(#mlCardElevation)">
                          <rect
                            x="0"
                            y="0"
                            width="88"
                            height="30"
                            rx="6"
                            fill="#FFFFFF"
                            stroke="#0F172A"
                            strokeWidth="1.75"
                          />
                          <rect
                            x="62"
                            y="7"
                            width="19"
                            height="16"
                            rx="2"
                            fill="#D1FAE5"
                            stroke="#0F172A"
                            strokeWidth="1.25"
                          />
                          <circle cx="20" cy="30" r="4.5" fill="#0F172A" />
                          <circle cx="68" cy="30" r="4.5" fill="#0F172A" />
                          <text
                            x="31"
                            y="19"
                            textAnchor="middle"
                            fontSize="10.5"
                            fontWeight="900"
                            fill="#0F172A"
                            className="font-mono"
                          >
                            {roundTo(maxFgDays, 1)} DAYS
                          </text>
                        </g>
                      </g>
                    );
                  })()}

                  {/* Band 03: Combined Sawtooth Timeline & Performance Summary */}
                  {renderCombinedSummaryBand(macroLayout.canvasW, macroLayout.summaryBandY)}
                </g>
              );
            })()}

            {/* ============================================================== */}
            {/* DRILL-DOWN VIEW (EXACT SINGLE-LINE VSMs FOR ALL LINES +        */}
            {/* CONNECTED INTER-LINE SUPERMARKETS & CONNECTED SAWTOOTH)        */}
            {/* ============================================================== */}
            {detailLevel === 'drilldown' && (() => {
              // Schedule drop arrows directly into every station of top-row lines across all columns
              const scheduleDropXs: number[] = [];
              columnGroups.forEach((group) => {
                const topLine = group.lines[0];
                const lane = topLine ? drillLayout.lanes[topLine.line.lineId] : null;
                if (lane) {
                  lane.stations.forEach((st) => scheduleDropXs.push(st.centerX));
                }
              });

              const supTargets = Array.from(supplierConnsByLine.entries()).map(([lineId, cm], sIdx) => {
                const lane = drillLayout.lanes[lineId];
                const isLowerRow = Boolean(lane && lane.y > PHYS_BAND_Y + 120);
                return {
                  label: lane ? `${lane.lm.line.lineId} Sup.` : 'Supplier',
                  leadDays: cm.totalEdgeLeadTimeDays,
                  targetX: lane
                    ? isLowerRow
                      ? lane.rawX
                      : lane.rawX + VSM_RAW_W / 2
                    : 120,
                  targetY: lane
                    ? isLowerRow
                      ? lane.rawY + VSM_STATION_H / 2
                      : lane.rawY
                    : PHYS_BAND_Y + 80,
                  routeViaLeftMargin: isLowerRow,
                  gutterX: 24 + (sIdx % 2) * 8,
                };
              });

              return (
                <g>
                  {/* Band 02 Backdrop painted FIRST so Band 01 supplier trucks & arrows render cleanly above */}
                  <rect
                    x="16"
                    y={PHYS_BAND_Y}
                    width={drillLayout.canvasW - 32}
                    height={drillLayout.physBandH}
                    rx="12"
                    fill="rgba(255, 255, 255, 0.72)"
                    stroke="#E2E8F0"
                    strokeWidth="1"
                  />
                  <text
                    x="32"
                    y={PHYS_BAND_Y + 22}
                    fontSize="12"
                    fontWeight="800"
                    fill="#64748B"
                    letterSpacing="0.08em"
                  >
                    02 · PHYSICAL MATERIAL FLOW, STATION DATA BOXES &amp; CONNECTED SAWTOOTH TIMELINES (ALL {orderedLines.length} LINES EXPANDED)
                  </text>

                  {/* Band 01: Information Flow & Production Control */}
                  {renderInformationFlowBand(
                    drillLayout.canvasW,
                    scheduleDropXs,
                    supTargets,
                    PHYS_BAND_Y + 46
                  )}

                  {/* Render Each Line Stream as a Full Authentic Single-Line VSM + Connected Sawtooth */}
                  {orderedLines.map((lm) => {
                    const lane = drillLayout.lanes[lm.line.lineId];
                    if (!lane) return null;

                    const supConn = supplierConnsByLine.get(lm.line.lineId);
                    const custConn = customerConnsByLine.get(lm.line.lineId);
                    const isOverTakt = lm.status === 'over_takt';
                    const sawMidY = lane.sawMidY;
                    const taktLineY = sawMidY + 34;

                    return (
                      <g key={`drill-lane-${lm.line.lineId}`}>
                        {/* Subtle Line Stream Framing Enclosure */}
                        <rect
                          x={lane.x}
                          y={lane.y}
                          width={lane.w}
                          height={lane.h}
                          rx="12"
                          fill={isOverTakt ? 'rgba(254, 242, 242, 0.4)' : 'rgba(248, 250, 252, 0.55)'}
                          stroke={isOverTakt ? '#FCA5A5' : lm.isOnCriticalPath ? '#93C5FD' : '#CBD5E1'}
                          strokeWidth={isOverTakt || lm.isOnCriticalPath ? '2' : '1.4'}
                        />

                        {/* Line Stream Header Strip */}
                        <path
                          d={`M ${lane.x} ${lane.y + 12} C ${lane.x} ${lane.y + 5} ${
                            lane.x + 5
                          } ${lane.y} ${lane.x + 12} ${lane.y} L ${lane.x + lane.w - 12} ${
                            lane.y
                          } C ${lane.x + lane.w - 5} ${lane.y} ${lane.x + lane.w} ${
                            lane.y + 5
                          } ${lane.x + lane.w} ${lane.y + 12} L ${lane.x + lane.w} ${
                            lane.y + LINE_HEADER_H
                          } L ${lane.x} ${lane.y + LINE_HEADER_H} Z`}
                          fill={isOverTakt ? '#FEE2E2' : lm.isOnCriticalPath ? '#EFF6FF' : '#F1F5F9'}
                        />
                        <line
                          x1={lane.x}
                          y1={lane.y + LINE_HEADER_H}
                          x2={lane.x + lane.w}
                          y2={lane.y + LINE_HEADER_H}
                          stroke={isOverTakt ? '#FCA5A5' : '#CBD5E1'}
                          strokeWidth="1.25"
                        />

                        <text
                          x={lane.x + 18}
                          y={lane.y + 24}
                          fontSize="13"
                          fontWeight="900"
                          fill={isOverTakt ? '#991B1B' : '#0F172A'}
                          letterSpacing="0.03em"
                        >
                          {lm.line.lineId} · {lm.line.lineName.toUpperCase()}
                        </text>
                        <text
                          x={lane.x + lane.w - 18}
                          y={lane.y + 24}
                          textAnchor="end"
                          fontSize="11"
                          fontWeight="800"
                          fill={isOverTakt ? '#DC2626' : '#334155'}
                          className="font-mono"
                        >
                          Takt {roundTo(lm.taktTimeSec, 1)}s · Demand{' '}
                          {Math.round(lm.effectiveDailyDemand).toLocaleString()} u/d ·{' '}
                          {lm.line.shiftsPerDay}sh · {roundTo(lm.totalWeightedFte, 2)} FTE · Line VA{' '}
                          {roundTo(lm.totalVaSec, 0)}s · Line LT {roundTo(lm.totalLeadTimeDays, 2)}d
                          {isOverTakt ? ' · ⚠ OVER TAKT' : lm.isOnCriticalPath ? ' · ★ CRITICAL PATH' : ''}
                        </text>

                        {/* 1. Incoming Raw Material Warehouse + Raw Inventory 'I' Triangle (Entry Lines) */}
                        {lane.hasRaw && supConn && lane.stations[0] && (
                          <>
                            <AuthenticRawWarehouseCard
                              x={lane.rawX}
                              y={lane.rawY}
                              lineName={lm.line.lineName}
                              stockUnits={supConn.connection.interLineWipUnits}
                              agingDays={supConn.totalEdgeLeadTimeDays}
                              products={lm.products}
                            />
                            <AuthenticInventoryConnector
                              fromX={lane.rawX + VSM_RAW_W}
                              toX={lane.stations[0].x}
                              centerY={lane.stationMidY}
                              wipUnits={supConn.connection.interLineWipUnits}
                              waitDays={supConn.totalEdgeLeadTimeDays}
                              flowMode={
                                supConn.connection.interLineFlowMode === 'pull_supermarket'
                                  ? 'pull'
                                  : supConn.connection.interLineFlowMode
                              }
                            />
                          </>
                        )}

                        {/* 2. Exact VSMCanvas Station Data Boxes & Inter-Station Inventory Triangles */}
                        {lane.stations.map((stCoord, sIdx) => {
                          const nextSt = lane.stations[sIdx + 1];
                          return (
                            <g key={`drill-st-${stCoord.station.id}`}>
                              {nextSt && (
                                <AuthenticInventoryConnector
                                  fromX={stCoord.x + VSM_STATION_W}
                                  toX={nextSt.x}
                                  centerY={lane.stationMidY}
                                  wipUnits={stCoord.station.wipAfterStepUnits}
                                  waitDays={stCoord.station.wipWaitDays}
                                  flowMode={stCoord.station.flowMode}
                                />
                              )}
                              <AuthenticStationBox
                                station={stCoord.station}
                                lineTaktSec={lm.taktTimeSec}
                                rank={stCoord.rank}
                                isPrimaryBottleneck={stCoord.isPrimaryBottleneck}
                                x={stCoord.x}
                                y={stCoord.y}
                              />
                            </g>
                          );
                        })}

                        {/* 3. Terminal Finished Goods Warehouse + Outbound Truck to Customer */}
                        {lane.hasFg && custConn && lane.stations.length > 0 && (() => {
                          const lastSt = lane.stations[lane.stations.length - 1];
                          const x1 = lane.fgX + VSM_FG_W / 2;
                          const y1 = lane.fgY;
                          const x2 = customerPosX + 88;
                          const y2 = customerPosY + 92;
                          const tx = Math.round((x1 + x2) / 2 - 44);
                          const ty = Math.round((y1 + y2) / 2 - 15);
                          return (
                            <>
                              <AuthenticInventoryConnector
                                fromX={lastSt.x + VSM_STATION_W}
                                toX={lane.fgX}
                                centerY={lane.stationMidY}
                                wipUnits={custConn.connection.interLineWipUnits}
                                waitDays={custConn.totalEdgeLeadTimeDays}
                                flowMode={
                                  custConn.connection.interLineFlowMode === 'pull_supermarket'
                                    ? 'pull'
                                    : custConn.connection.interLineFlowMode
                                }
                              />
                              <AuthenticFinishedWarehouseCard
                                x={lane.fgX}
                                y={lane.fgY}
                                units={custConn.connection.interLineWipUnits}
                                holdDays={custConn.totalEdgeLeadTimeDays}
                              />
                              {/* Outbound Shipment Arrow & Truck up to Customer */}
                              <path
                                d={`M ${x1} ${y1} L ${x1} ${PHYS_BAND_Y - 12} L ${x2} ${
                                  PHYS_BAND_Y - 12
                                } L ${x2} ${y2}`}
                                fill="none"
                                stroke="#0F172A"
                                strokeWidth="2.25"
                                markerEnd="url(#mlArrowDark)"
                              />
                              <g
                                transform={`translate(${tx}, ${Math.min(ty, PHYS_BAND_Y - 28)})`}
                                filter="url(#mlCardElevation)"
                              >
                                <rect
                                  x="0"
                                  y="0"
                                  width="88"
                                  height="30"
                                  rx="6"
                                  fill="#FFFFFF"
                                  stroke="#0F172A"
                                  strokeWidth="1.75"
                                />
                                <rect
                                  x="62"
                                  y="7"
                                  width="19"
                                  height="16"
                                  rx="2"
                                  fill="#D1FAE5"
                                  stroke="#0F172A"
                                  strokeWidth="1.25"
                                />
                                <circle cx="20" cy="30" r="4.5" fill="#0F172A" />
                                <circle cx="68" cy="30" r="4.5" fill="#0F172A" />
                                <text
                                  x="31"
                                  y="19"
                                  textAnchor="middle"
                                  fontSize="10.5"
                                  fontWeight="900"
                                  fill="#0F172A"
                                  className="font-mono"
                                >
                                  {roundTo(custConn.totalEdgeLeadTimeDays, 1)} DAYS
                                </text>
                              </g>
                            </>
                          );
                        })()}

                        {/* 4. EXACT CONNECTED SAWTOOTH TIMELINE ALIGNED UNDER EVERY STATION & WIP TRIANGLE */}
                        <g>
                          {/* Compact NVA / VA Legend Badges at left of entry line sawtooth */}
                          {lane.hasRaw && (
                            <g transform={`translate(${lane.rawX + 6}, ${sawMidY - 36})`}>
                              <rect
                                x="0"
                                y="0"
                                width="144"
                                height="32"
                                rx="5"
                                fill="#FFFFFF"
                                stroke="#0F172A"
                                strokeWidth="1.5"
                              />
                              <text
                                x="72"
                                y="14"
                                textAnchor="middle"
                                fontSize="9.5"
                                fontWeight="900"
                                fill="#0F172A"
                              >
                                NON-VALUE ADDED
                              </text>
                              <text
                                x="72"
                                y="26"
                                textAnchor="middle"
                                fontSize="8.5"
                                fontWeight="700"
                                fill="#64748B"
                              >
                                Inventory &amp; Wait (Days)
                              </text>

                              <rect
                                x="0"
                                y="38"
                                width="144"
                                height="32"
                                rx="5"
                                fill="#ECFDF5"
                                stroke="#059669"
                                strokeWidth="1.5"
                              />
                              <text
                                x="72"
                                y="52"
                                textAnchor="middle"
                                fontSize="9.5"
                                fontWeight="900"
                                fill="#047857"
                              >
                                VALUE ADDED
                              </text>
                              <text
                                x="72"
                                y="64"
                                textAnchor="middle"
                                fontSize="8.5"
                                fontWeight="700"
                                fill="#059669"
                              >
                                Process Time (Seconds)
                              </text>
                            </g>
                          )}

                          {/* Horizontal Sawtooth Baseline & Takt Reference Line */}
                          <line
                            x1={lane.sawStartX}
                            y1={sawMidY}
                            x2={lane.sawEndX}
                            y2={sawMidY}
                            stroke="#CBD5E1"
                            strokeWidth="1.25"
                            strokeDasharray="3 3"
                          />
                          <line
                            x1={lane.sawStartX}
                            y1={taktLineY}
                            x2={lane.sawEndX}
                            y2={taktLineY}
                            stroke="#F59E0B"
                            strokeWidth="1.2"
                            strokeDasharray="5 4"
                            opacity="0.7"
                          />
                          <text
                            x={lane.sawStartX + 4}
                            y={taktLineY - 3}
                            fontSize="8.5"
                            fontWeight="800"
                            fill="#B45309"
                            className="font-mono"
                          >
                            TAKT ({roundTo(lm.taktTimeSec, 1)}s)
                          </text>

                          {/* Raw Material NVA Peak */}
                          {lane.hasRaw && supConn && lane.stations[0] && (() => {
                            const x1 = lane.rawX + VSM_RAW_W;
                            const x2 = lane.stations[0].x;
                            const peakH = 34;
                            const topY = sawMidY - peakH;
                            const cx = (x1 + x2) / 2;
                            return (
                              <g>
                                <line
                                  x1={cx}
                                  y1={lane.stationMidY + 54}
                                  x2={cx}
                                  y2={topY}
                                  stroke="#CBD5E1"
                                  strokeWidth="1.2"
                                  strokeDasharray="4 4"
                                />
                                <rect
                                  x={x1}
                                  y={topY}
                                  width={x2 - x1}
                                  height={peakH}
                                  fill="#FEF3C7"
                                  opacity="0.52"
                                />
                                <path
                                  d={`M ${x1} ${sawMidY} L ${x1} ${topY} L ${x2} ${topY} L ${x2} ${sawMidY}`}
                                  stroke="#0F172A"
                                  strokeWidth="2.6"
                                  fill="none"
                                />
                                <text
                                  x={cx}
                                  y={topY - 6}
                                  textAnchor="middle"
                                  fontSize="11.5"
                                  fontWeight="900"
                                  fill="#0F172A"
                                  className="font-mono"
                                >
                                  {roundTo(supConn.totalEdgeLeadTimeDays, 2)}d RM
                                </text>
                              </g>
                            );
                          })()}

                          {/* Station VA Troughs & Inter-Station NVA Peaks */}
                          {lane.stations.map((stCoord, sIdx) => {
                            const nextSt = lane.stations[sIdx + 1];
                            const safeTakt = Math.max(0.01, lm.taktTimeSec || 1);
                            const ct = roundTo(stCoord.station.cycleTimeSec, 1);
                            const ratio = roundTo(ct / safeTakt, 2);
                            const isOver = ct > safeTakt;
                            const isPrimary = stCoord.isPrimaryBottleneck;

                            const strokeCol = isOver
                              ? '#DC2626'
                              : isPrimary
                              ? '#D97706'
                              : '#059669';
                            const fillCol = isOver
                              ? '#FEE2E2'
                              : isPrimary
                              ? '#FEF3C7'
                              : '#D1FAE5';

                            const troughD = Math.min(44, Math.max(24, Math.round(ratio * 34)));
                            const botY = sawMidY + troughD;
                            const tX1 = stCoord.x;
                            const tX2 = stCoord.x + VSM_STATION_W;

                            return (
                              <g key={`saw-st-${stCoord.station.id}`}>
                                {/* Dashed Vertical Alignment Guides from Station Box Corners to VA Trough */}
                                <line
                                  x1={tX1}
                                  y1={stCoord.y + VSM_STATION_H}
                                  x2={tX1}
                                  y2={botY}
                                  stroke="#CBD5E1"
                                  strokeWidth="1.2"
                                  strokeDasharray="4 4"
                                />
                                <line
                                  x1={tX2}
                                  y1={stCoord.y + VSM_STATION_H}
                                  x2={tX2}
                                  y2={botY}
                                  stroke="#CBD5E1"
                                  strokeWidth="1.2"
                                  strokeDasharray="4 4"
                                />

                                {/* VA Trough Shaded Area + Bottom Bar + Bold Stroke */}
                                <rect
                                  x={tX1}
                                  y={sawMidY}
                                  width={VSM_STATION_W}
                                  height={troughD}
                                  fill={fillCol}
                                  opacity="0.58"
                                />
                                <rect
                                  x={tX1}
                                  y={botY - 5}
                                  width={Math.min(VSM_STATION_W, Math.max(24, VSM_STATION_W * Math.min(1, ratio)))}
                                  height={5}
                                  fill={strokeCol}
                                  opacity="0.45"
                                />
                                <path
                                  d={`M ${tX1} ${sawMidY} L ${tX1} ${botY} L ${tX2} ${botY} L ${tX2} ${sawMidY}`}
                                  stroke={strokeCol}
                                  strokeWidth={isOver || isPrimary ? '4' : '3.25'}
                                  fill="none"
                                />
                                <text
                                  x={stCoord.centerX}
                                  y={botY + 15}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fontWeight="900"
                                  fill={isOver ? '#DC2626' : isPrimary ? '#B45309' : '#047857'}
                                  className="font-mono"
                                >
                                  {ct} sec
                                </text>
                                <text
                                  x={stCoord.centerX}
                                  y={botY + 28}
                                  textAnchor="middle"
                                  fontSize="9.5"
                                  fontWeight="800"
                                  fill={isOver ? '#DC2626' : isPrimary ? '#B45309' : '#64748B'}
                                  className="font-mono"
                                >
                                  {ratio}x Takt (#{stCoord.rank})
                                </text>

                                {/* Inter-Station WIP NVA Peak */}
                                {nextSt && (() => {
                                  const nvaX1 = tX2;
                                  const nvaX2 = nextSt.x;
                                  const nvaMidX = (nvaX1 + nvaX2) / 2;
                                  const peakH = stCoord.station.wipWaitDays > 0 ? 30 : 12;
                                  const topY = sawMidY - peakH;
                                  return (
                                    <g>
                                      <line
                                        x1={nvaMidX}
                                        y1={lane.stationMidY + 54}
                                        x2={nvaMidX}
                                        y2={topY}
                                        stroke="#CBD5E1"
                                        strokeWidth="1.2"
                                        strokeDasharray="4 4"
                                      />
                                      <rect
                                        x={nvaX1}
                                        y={topY}
                                        width={nvaX2 - nvaX1}
                                        height={peakH}
                                        fill="#FEF3C7"
                                        opacity="0.54"
                                      />
                                      <path
                                        d={`M ${nvaX1} ${sawMidY} L ${nvaX1} ${topY} L ${nvaX2} ${topY} L ${nvaX2} ${sawMidY}`}
                                        stroke="#0F172A"
                                        strokeWidth="2.5"
                                        fill="none"
                                      />
                                      <text
                                        x={nvaMidX}
                                        y={topY - 6}
                                        textAnchor="middle"
                                        fontSize="11.5"
                                        fontWeight="900"
                                        fill="#0F172A"
                                        className="font-mono"
                                      >
                                        {roundTo(stCoord.station.wipWaitDays, 2)}d
                                      </text>
                                    </g>
                                  );
                                })()}
                              </g>
                            );
                          })}

                          {/* Finished Goods NVA Peak on Terminal Line */}
                          {lane.hasFg && custConn && lane.stations.length > 0 && (() => {
                            const lastSt = lane.stations[lane.stations.length - 1];
                            const fgX1 = lastSt.x + VSM_STATION_W;
                            const fgX2 = lane.fgX + VSM_FG_W * 0.5;
                            const fgMidX = (fgX1 + fgX2) / 2;
                            const peakH = 34;
                            const topY = sawMidY - peakH;
                            return (
                              <g>
                                <line
                                  x1={lane.fgX + VSM_FG_W / 2}
                                  y1={lane.fgY + VSM_STATION_H}
                                  x2={fgX2}
                                  y2={topY}
                                  stroke="#CBD5E1"
                                  strokeWidth="1.2"
                                  strokeDasharray="4 4"
                                />
                                <rect
                                  x={fgX1}
                                  y={topY}
                                  width={fgX2 - fgX1}
                                  height={peakH}
                                  fill="#DBEAFE"
                                  opacity="0.54"
                                />
                                <path
                                  d={`M ${fgX1} ${sawMidY} L ${fgX1} ${topY} L ${fgX2} ${topY} L ${fgX2} ${sawMidY}`}
                                  stroke="#0F172A"
                                  strokeWidth="2.6"
                                  fill="none"
                                />
                                <text
                                  x={fgMidX}
                                  y={topY - 6}
                                  textAnchor="middle"
                                  fontSize="11.5"
                                  fontWeight="900"
                                  fill="#0F172A"
                                  className="font-mono"
                                >
                                  {roundTo(custConn.totalEdgeLeadTimeDays, 2)}d FG
                                </text>
                              </g>
                            );
                          })()}
                        </g>
                      </g>
                    );
                  })}

                  {/* INTER-LINE PHYSICAL FLOW + CONNECTED SAWTOOTH BRIDGES */}
                  {interLineConnections.map((cm) => {
                    const fromLane = drillLayout.lanes[cm.connection.fromLineId];
                    const toLane = drillLayout.lanes[cm.connection.toLineId];
                    if (!fromLane || !toLane) return null;

                    const sx = fromLane.lastStationOut.x;
                    const sy = fromLane.lastStationOut.y;
                    const ex = toLane.firstStationIn.x;
                    const ey = toLane.firstStationIn.y;

                    const chanLeft = fromLane.colRight + 14;
                    const chanRight = toLane.x - 14;
                    const chanMidX = (chanLeft + chanRight) / 2;

                    const isPull = cm.connection.interLineFlowMode === 'pull_supermarket';
                    const isPush = cm.connection.interLineFlowMode === 'push';
                    const strokeCol = cm.isStarvationRisk
                      ? '#DC2626'
                      : isPull
                      ? '#2563EB'
                      : '#0F172A';
                    const marker = cm.isStarvationRisk
                      ? 'url(#mlArrowRed)'
                      : isPull
                      ? 'url(#mlArrowBlue)'
                      : 'url(#mlArrowDark)';

                    // Connected Sawtooth Bridge Coordinates (from upstream sawtooth end -> Inter-Line NVA Peak -> downstream sawtooth start)
                    const sawFromX = fromLane.sawEndX;
                    const sawFromY = fromLane.sawMidY;
                    const sawToX = toLane.sawStartX;
                    const sawToY = toLane.sawMidY;
                    const peakW = 92;
                    const peakX1 = chanMidX - peakW / 2;
                    const peakX2 = chanMidX + peakW / 2;
                    const peakH = 34;
                    const peakTopY = sawFromY - peakH;
                    const physMergeBusX = chanRight - 6;
                    const sawMergeBusX = chanRight - 22;

                    return (
                      <g key={`drill-inter-edge-${cm.connection.id}`}>
                        {/* 1. Physical Material Flow Path (Last Station -> Inter-Line Supermarket/I Triangle -> First Station) */}
                        <path
                          d={`M ${sx} ${sy} L ${chanMidX} ${sy} L ${physMergeBusX} ${sy} L ${physMergeBusX} ${ey} L ${ex} ${ey}`}
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth={isPush ? '4.5' : '2.75'}
                          strokeDasharray={isPull ? '8 5' : isPush ? '8 4' : undefined}
                          markerEnd={marker}
                        />
                        <AuthenticInterLineSymbol
                          cx={chanMidX}
                          cy={sy}
                          wipUnits={cm.connection.interLineWipUnits}
                          waitDays={cm.totalEdgeLeadTimeDays}
                          flowMode={cm.connection.interLineFlowMode}
                          ratioLabel={getConnectionRatioLabel(cm)}
                          isStarvationRisk={cm.isStarvationRisk}
                        />

                        {/* 2. Connected Sawtooth Bridge (Upstream Sawtooth -> Inter-Line Buffer NVA Peak -> Downstream Sawtooth) */}
                        <line
                          x1={chanMidX}
                          y1={sy + 60}
                          x2={chanMidX}
                          y2={peakTopY}
                          stroke="#CBD5E1"
                          strokeWidth="1.25"
                          strokeDasharray="4 4"
                        />
                        <rect
                          x={peakX1}
                          y={peakTopY}
                          width={peakW}
                          height={peakH}
                          fill={cm.isStarvationRisk ? '#FEE2E2' : '#FEF3C7'}
                          opacity="0.6"
                        />
                        <path
                          d={`M ${sawFromX} ${sawFromY} L ${peakX1} ${sawFromY} L ${peakX1} ${peakTopY} L ${peakX2} ${peakTopY} L ${peakX2} ${sawFromY} L ${sawMergeBusX} ${sawFromY} L ${sawMergeBusX} ${sawToY} L ${sawToX} ${sawToY}`}
                          fill="none"
                          stroke={cm.isOnCriticalPath ? '#0F172A' : '#475569'}
                          strokeWidth={cm.isOnCriticalPath ? '2.75' : '2'}
                          strokeDasharray={cm.isOnCriticalPath ? undefined : '6 3'}
                        />
                        <circle
                          cx={sawToX}
                          cy={sawToY}
                          r="4"
                          fill={cm.isOnCriticalPath ? '#0F172A' : '#475569'}
                        />
                        <text
                          x={chanMidX}
                          y={peakTopY - 6}
                          textAnchor="middle"
                          fontSize="11.5"
                          fontWeight="900"
                          fill={cm.isStarvationRisk ? '#DC2626' : '#0F172A'}
                          className="font-mono"
                        >
                          +{roundTo(cm.totalEdgeLeadTimeDays, 2)}d
                        </text>
                        <text
                          x={chanMidX}
                          y={peakTopY + 21}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="800"
                          fill="#475569"
                        >
                          {isPull ? 'SUPERMARKET' : cm.connection.interLineFlowMode.toUpperCase()}
                        </text>
                      </g>
                    );
                  })}

                  {/* Band 03: Combined Critical Path Sawtooth Roll-Up & Value Stream Performance Summary */}
                  {renderCombinedSummaryBand(drillLayout.canvasW, drillLayout.summaryBandY)}
                </g>
              );
            })()}
          </g>
        </svg>

        {/* Subtle Keyboard Shortcut Hint */}
        <div className="absolute bottom-3 right-3 px-2.5 py-1 bg-white/90 border border-slate-200 rounded-lg text-[10.5px] font-mono text-slate-500 pointer-events-none no-print">
          Zoom: <strong className="text-slate-700">+</strong> /{' '}
          <strong className="text-slate-700">-</strong> · Fit:{' '}
          <strong className="text-slate-700">0</strong> · Pan: Drag / Arrows
        </div>
      </div>
    </div>
  );
};
