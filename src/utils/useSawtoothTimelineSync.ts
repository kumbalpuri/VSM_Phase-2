import { useMemo, useRef, useEffect } from 'react';
import {
  ValueStreamMap,
  InventoryBuffer,
  ProcessBottleneckAnalysis,
} from '../types/vsm';
import { calculateRawMaterialDays } from './vsmMath';

export interface SynchronizedStationCoord {
  id: string;
  order: number;
  name: string;
  type: 'dedicated' | 'shared';
  cycleTimeSeconds: number;
  changeoverSeconds: number;
  uptimePercent: number;
  qualityPercent: number;
  operatorsCount: number;
  notes?: string;
  x: number;
  y: number;
  centerX: number;
  centerY: number;
  autoX: number;
  vaSpanWidth: number;
  stationSlotGap: number;
}

export interface SynchronizedBufferCoord extends InventoryBuffer {
  x: number;
  y: number;
  centerX: number;
  centerY: number;
  autoX: number;
  dynamicGapWidth: number;
}

export interface SawtoothSegmentGeometry {
  processId: string;
  processName: string;
  stepOrder: number;
  cycleTimeSeconds: number;
  ctRatio: number;
  // Station physical box X bounds
  stationLeftX: number;
  stationRightX: number;
  stationCenterX: number;
  stationBottomY: number;
  // Sawtooth VA Trough bounds (horizontally & vertically scaled by Cycle Time)
  troughStartX: number;
  troughEndX: number;
  troughWidth: number;
  troughDepth: number;
  troughY: number;
  fillWidth: number;
  // Downstream NVA Peak bounds (horizontally & vertically scaled by Lead Time / Wait Days)
  hasNextStation: boolean;
  bufferId?: string;
  bufferCenterX?: number;
  bufferBottomY?: number;
  waitDays: number;
  wipQuantity: number;
  nvaStartX: number;
  nvaEndX: number;
  nvaWidth: number;
  nvaPeakHeight: number;
  nvaPeakY: number;
  // Styling flags
  isOverTakt: boolean;
  isPrimaryBottleneck: boolean;
  isNearTakt: boolean;
  rank: number;
}

export interface SawtoothTimelineSyncResult {
  stationCoords: SynchronizedStationCoord[];
  bufferCoords: SynchronizedBufferCoord[];
  rawWarehousePos: { x: number; y: number };
  finishedWarehousePos: { x: number; y: number; autoX: number };
  lastStationRightX: number;
  rightmostFlowX: number;
  canvasWidth: number;
  canvasHeight: number;
  sawtooth: {
    midY: number;
    taktDepth: number;
    taktRefY: number;
    rawDays: number;
    rawStartX: number;
    rawEndX: number;
    rawWidth: number;
    rawPeakHeight: number;
    rawPeakY: number;
    rawTriangleX: number;
    rawTriangleBottomY: number;
    fgDays: number;
    fgStartX: number;
    fgEndX: number;
    fgWidth: number;
    fgPeakHeight: number;
    fgPeakY: number;
    totalTimelineSpanPx: number;
    segments: SawtoothSegmentGeometry[];
    continuousWavePath: string;
  };
}

interface UseSawtoothTimelineSyncArgs {
  map: ValueStreamMap;
  taktTimeSeconds: number;
  totalRawMaterialUnits: number;
  procurementWaitDays: number;
  transitDays: number;
  bottleneckByProcessId: Map<string, ProcessBottleneckAnalysis>;
  highlightBottlenecks: boolean;
  stationWidth: number;
  stationHeight: number;
  defaultStationY: number;
  isDraggingNode: boolean;
  onAutoSyncPositions?: (updated: ValueStreamMap) => void;
}

/**
 * Custom hook that automatically recalculates and synchronizes the Physical Material Flow
 * and the Sawtooth Timeline horizontal spacing and vertical amplitude whenever any station's
 * cycle time (C/T, C/O, Uptime) or lead time (Raw Material, WIP Buffers, FG Hold) parameters change.
 */
export function useSawtoothTimelineSync({
  map,
  taktTimeSeconds,
  totalRawMaterialUnits,
  procurementWaitDays,
  transitDays,
  bottleneckByProcessId,
  highlightBottlenecks,
  stationWidth,
  stationHeight,
  defaultStationY,
  isDraggingNode,
  onAutoSyncPositions,
}: UseSawtoothTimelineSyncArgs): SawtoothTimelineSyncResult {
  const { demand, supplier, processes, buffers } = map;
  const dailyDemand = Math.max(1, demand.dailyDemandUnits);
  const safeTakt = Math.max(1, taktTimeSeconds || 60);

  // Build a deterministic signature of all cycle-time and lead-time parameters
  const timingSignature = useMemo(() => {
    const procSig = processes
      .map(
        (p) =>
          `${p.id}:${p.cycleTimeSeconds}:${p.changeoverSeconds || 0}:${p.uptimePercent ?? 100}:${
            p.qualityPercent ?? 100
          }`
      )
      .join('|');
    const bufSig = buffers
      .map((b) => `${b.afterProcessId}:${b.wipQuantity || 0}:${b.calculatedDays || 0}`)
      .join('|');
    return `${map.id}::d=${dailyDemand}:t=${safeTakt}:rm=${totalRawMaterialUnits}:fg=${
      demand.shippingHoldingDays || 0
    }:up=${procurementWaitDays + transitDays}::P[${procSig}]::B[${bufSig}]`;
  }, [
    map.id,
    dailyDemand,
    safeTakt,
    totalRawMaterialUnits,
    demand.shippingHoldingDays,
    procurementWaitDays,
    transitDays,
    processes,
    buffers,
  ]);

  const prevSignatureRef = useRef<string>(timingSignature);
  const prevMapIdRef = useRef<string>(map.id);

  // When cycle time or lead time parameters change while not dragging, clear any stale horizontal X overrides
  // so that stations, buffers, and the sawtooth timeline immediately expand or contract in lockstep.
  useEffect(() => {
    if (prevMapIdRef.current !== map.id) {
      prevMapIdRef.current = map.id;
      prevSignatureRef.current = timingSignature;
      return;
    }

    if (prevSignatureRef.current !== timingSignature) {
      prevSignatureRef.current = timingSignature;

      if (!isDraggingNode && onAutoSyncPositions) {
        const hasManualHorizontalOffsets =
          processes.some((p) => p.x !== undefined) ||
          buffers.some((b) => b.x !== undefined) ||
          demand.finishedWarehouseX !== undefined;

        if (hasManualHorizontalOffsets) {
          onAutoSyncPositions({
            ...map,
            processes: processes.map((p) => ({ ...p, x: undefined })),
            buffers: buffers.map((b) => ({ ...b, x: undefined })),
            demand: {
              ...demand,
              finishedWarehouseX: undefined,
            },
          });
        }
      }
    }
  }, [
    timingSignature,
    map,
    processes,
    buffers,
    demand,
    isDraggingNode,
    onAutoSyncPositions,
  ]);

  return useMemo(() => {
    const rawWarehousePos = {
      x: supplier.rawWarehouseX ?? 38,
      y: supplier.rawWarehouseY ?? defaultStationY,
    };

    const rawDays = calculateRawMaterialDays(map.supplier, dailyDemand);
    const fgDays = Number((demand.shippingHoldingDays || 0).toFixed(2));

    // 1. Dynamic Raw Material Gap (scales horizontally with Raw Material Lead Time days)
    const rawGapWidth = Math.min(
      176,
      Math.max(82, Math.round(84 + rawDays * 8.5))
    );
    const firstStationAutoX = Math.max(255, rawWarehousePos.x + 164 + rawGapWidth);

    // 2. Normalize inter-process buffers so every consecutive station pair has a buffer record
    const normalizedInterBuffers: InventoryBuffer[] = processes
      .slice(0, -1)
      .map((proc, index) => {
        const existing = buffers.find((b) => b.afterProcessId === proc.id);
        if (existing) {
          return {
            ...existing,
            calculatedDays: Number(((existing.wipQuantity || 0) / dailyDemand).toFixed(2)),
          };
        }
        return {
          id: `buf-${proc.id}-${index}`,
          afterProcessId: proc.id,
          wipQuantity: 0,
          calculatedDays: 0,
          flowType: 'push',
        };
      });

    // 3. Compute dynamic station coordinates & VA trough widths based on each station's Cycle Time and downstream WIP Lead Time
    let cursorX = firstStationAutoX;
    const stationCoords: SynchronizedStationCoord[] = processes.map((proc, index) => {
      const ct = Math.max(1, proc.cycleTimeSeconds || 1);
      const ctRatio = ct / safeTakt;

      // VA trough width inside the sawtooth timeline dynamically expands/contracts with Cycle Time
      const vaSpanWidth = Math.min(
        stationWidth + 56,
        Math.max(
          136,
          Math.round(stationWidth * (0.62 + 0.38 * Math.min(1.8, ctRatio)))
        )
      );

      // Additional horizontal station slot expansion when station C/T is high or low
      const ctSlotDelta = Math.round(( vaSpanWidth - stationWidth ) * 0.65);

      // Downstream buffer lead time (in days) determines the horizontal gap to the next station
      const downstreamBuf = normalizedInterBuffers[index];
      const bufDays = downstreamBuf ? downstreamBuf.calculatedDays : 0;
      const dynamicBufferGap = Math.min(
        248,
        Math.max(114, Math.round(118 + bufDays * 26 + Math.max(0, ctSlotDelta)))
      );

      const autoX = cursorX;
      const x = proc.x ?? autoX;
      const y = proc.y ?? defaultStationY;

      // Advance cursorX for the next station by stationWidth + dynamicBufferGap
      cursorX = x + stationWidth + dynamicBufferGap;

      return {
        ...proc,
        x,
        y,
        centerX: x + stationWidth / 2,
        centerY: y + stationHeight / 2,
        autoX,
        vaSpanWidth,
        stationSlotGap: dynamicBufferGap,
      };
    });

    // 4. Finished Goods Warehouse dynamic horizontal spacing (scales with shippingHoldingDays + last station position)
    const lastStation = stationCoords[stationCoords.length - 1];
    const lastStationRightX = lastStation
      ? lastStation.x + stationWidth
      : firstStationAutoX + stationWidth;
    const fgGapWidth = Math.min(
      190,
      Math.max(82, Math.round(84 + fgDays * 12))
    );
    const autoFinishedWarehouseX = lastStationRightX + fgGapWidth;
    const finishedWarehousePos = {
      x: demand.finishedWarehouseX ?? autoFinishedWarehouseX,
      y: demand.finishedWarehouseY ?? defaultStationY,
      autoX: autoFinishedWarehouseX,
    };

    // 5. Compute synchronized buffer coordinates positioned in the dynamic gap between stations
    const trailingBuffers = lastStation
      ? buffers
          .filter((b) => b.afterProcessId === lastStation.id)
          .map((b) => ({
            ...b,
            calculatedDays: Number(((b.wipQuantity || 0) / dailyDemand).toFixed(2)),
          }))
      : [];

    const allBuffers = [...normalizedInterBuffers, ...trailingBuffers];

    const bufferCoords: SynchronizedBufferCoord[] = allBuffers.map((buf) => {
      const procIndex = stationCoords.findIndex((p) => p.id === buf.afterProcessId);
      const proc = stationCoords[procIndex];
      const nextProc = stationCoords[procIndex + 1];

      let autoX = firstStationAutoX + stationWidth + 32;
      let autoY = defaultStationY + stationHeight / 2 - 28;
      let dynamicGapWidth = 148;

      if (proc && nextProc) {
        dynamicGapWidth = Math.max(64, nextProc.x - (proc.x + stationWidth));
        autoX = Math.round((proc.x + stationWidth + nextProc.x) / 2 - 32);
        autoY = Math.round((proc.centerY + nextProc.centerY) / 2 - 28);
      } else if (proc) {
        dynamicGapWidth = Math.max(64, finishedWarehousePos.x - (proc.x + stationWidth));
        autoX = Math.round((proc.x + stationWidth + finishedWarehousePos.x) / 2 - 32);
        autoY = Math.round(proc.centerY - 28);
      }

      const x = buf.x ?? autoX;
      const y = buf.y ?? autoY;

      return {
        ...buf,
        x,
        y,
        centerX: x + 32,
        centerY: y + 24,
        autoX,
        dynamicGapWidth,
      };
    });

    const rightmostFlowX = Math.max(lastStationRightX, finishedWarehousePos.x + 124);
    const canvasWidth = Math.max(1760, rightmostFlowX + 415);
    const canvasHeight = 764;

    // 6. Compute Synchronized Sawtooth Timeline Geometry
    const midY = 562;
    const taktDepth = 34;
    const taktRefY = midY + taktDepth;

    const sortedStations = [...stationCoords].sort((a, b) => a.x - b.x);
    const firstSorted = sortedStations[0];
    const lastSorted = sortedStations[sortedStations.length - 1];

    // First station VA trough start X (centered around firstSorted.centerX with width firstSorted.vaSpanWidth)
    const firstTroughStartX = firstSorted
      ? Math.round(firstSorted.centerX - firstSorted.vaSpanWidth / 2)
      : firstStationAutoX;

    // Raw Material NVA Peak spans from Raw Warehouse exit to the start of Station 1's VA trough
    const rawStartX = Math.max(
      204,
      Math.min(rawWarehousePos.x + 164, firstTroughStartX - 36)
    );
    const rawEndX = Math.max(rawStartX + 28, firstTroughStartX);
    const rawWidth = rawEndX - rawStartX;
    const rawPeakHeight = Math.min(46, Math.max(14, Math.round(12 + rawDays * 3.4)));
    const rawPeakY = midY - rawPeakHeight;
    const rawTriangleX = (rawWarehousePos.x + 164 + (firstSorted?.x ?? firstStationAutoX)) / 2;
    const rawTriangleBottomY =
      (rawWarehousePos.y +
        stationHeight / 2 +
        (firstSorted?.centerY ?? defaultStationY + stationHeight / 2)) /
        2 +
      28;

    // Last station VA trough end X
    const lastTroughEndX = lastSorted
      ? Math.round(lastSorted.centerX + lastSorted.vaSpanWidth / 2)
      : lastStationRightX;

    // Finished Goods NVA Peak spans from the end of Last Station's VA trough to the Finished Goods Warehouse center
    const fgStartX = lastTroughEndX;
    const fgEndX = Math.max(fgStartX + 48, finishedWarehousePos.x + 62);
    const fgWidth = fgEndX - fgStartX;
    const fgPeakHeight = Math.min(46, Math.max(14, Math.round(12 + fgDays * 3.4)));
    const fgPeakY = midY - fgPeakHeight;

    // Build per-station VA Trough + NVA Peak segments
    const segments: SawtoothSegmentGeometry[] = sortedStations.map((coord, idx) => {
      const nextCoord = sortedStations[idx + 1];
      const buffer =
        bufferCoords.find((b) => b.afterProcessId === coord.id) || bufferCoords[idx];
      const bInfo = bottleneckByProcessId.get(coord.id);

      const isOverTakt = highlightBottlenecks && (bInfo?.isOverTakt ?? false);
      const isPrimaryBottleneck =
        highlightBottlenecks && (bInfo?.isPrimaryBottleneck ?? false);
      const isNearTakt = highlightBottlenecks && (bInfo?.isNearTakt ?? false);
      const rank = bInfo?.rank ?? idx + 1;

      const ctRatio = coord.cycleTimeSeconds / safeTakt;

      // VA trough horizontal bounds: dynamically expands/contracts around station centerX based on Cycle Time!
      const troughStartX = Math.round(coord.centerX - coord.vaSpanWidth / 2);
      const troughEndX = Math.round(coord.centerX + coord.vaSpanWidth / 2);
      const troughWidth = Math.max(40, troughEndX - troughStartX);

      // VA trough vertical depth: scales proportionally with Cycle Time vs. Takt Time
      const troughDepth = Math.min(64, Math.max(14, Math.round(ctRatio * taktDepth)));
      const troughY = midY + troughDepth;

      const fillRatio = Math.min(1, Math.max(0.1, ctRatio / 1.25));
      const fillWidth = Math.round(troughWidth * fillRatio);

      // Next station's VA trough start X (so the NVA peak bridges seamlessly from this troughEndX to nextTroughStartX)
      const nextTroughStartX = nextCoord
        ? Math.round(nextCoord.centerX - nextCoord.vaSpanWidth / 2)
        : fgEndX;

      const nvaStartX = troughEndX;
      const nvaEndX = nextCoord ? Math.max(nvaStartX + 24, nextTroughStartX) : fgEndX;
      const nvaWidth = Math.max(16, nvaEndX - nvaStartX);

      const waitDays = nextCoord ? (buffer ? buffer.calculatedDays : 0) : fgDays;
      const wipQuantity = nextCoord
        ? buffer
          ? buffer.wipQuantity
          : 0
        : Math.round(dailyDemand * fgDays);

      const nvaPeakHeight = nextCoord
        ? Math.min(48, Math.max(12, Math.round(12 + waitDays * 4.4)))
        : fgPeakHeight;
      const nvaPeakY = midY - nvaPeakHeight;

      return {
        processId: coord.id,
        processName: coord.name,
        stepOrder: idx + 1,
        cycleTimeSeconds: coord.cycleTimeSeconds,
        ctRatio: Number(ctRatio.toFixed(2)),
        stationLeftX: coord.x,
        stationRightX: coord.x + stationWidth,
        stationCenterX: coord.centerX,
        stationBottomY: coord.y + stationHeight,
        troughStartX,
        troughEndX,
        troughWidth,
        troughDepth,
        troughY,
        fillWidth,
        hasNextStation: Boolean(nextCoord),
        bufferId: buffer?.id,
        bufferCenterX: buffer?.centerX,
        bufferBottomY: buffer ? buffer.y + 52 : undefined,
        waitDays,
        wipQuantity,
        nvaStartX,
        nvaEndX,
        nvaWidth,
        nvaPeakHeight,
        nvaPeakY,
        isOverTakt,
        isPrimaryBottleneck,
        isNearTakt,
        rank,
      };
    });

    // Build a continuous SVG path tracing the entire sawtooth wave from rawStartX to fgEndX
    const pathParts: string[] = [
      `M ${rawStartX} ${midY}`,
      `L ${rawStartX} ${rawPeakY}`,
      `L ${rawEndX} ${rawPeakY}`,
      `L ${rawEndX} ${midY}`,
    ];

    segments.forEach((seg) => {
      pathParts.push(
        `L ${seg.troughStartX} ${midY}`,
        `L ${seg.troughStartX} ${seg.troughY}`,
        `L ${seg.troughEndX} ${seg.troughY}`,
        `L ${seg.troughEndX} ${midY}`,
        `L ${seg.nvaStartX} ${seg.nvaPeakY}`,
        `L ${seg.nvaEndX} ${seg.nvaPeakY}`,
        `L ${seg.nvaEndX} ${midY}`
      );
    });

    return {
      stationCoords,
      bufferCoords,
      rawWarehousePos,
      finishedWarehousePos,
      lastStationRightX,
      rightmostFlowX,
      canvasWidth,
      canvasHeight,
      sawtooth: {
        midY,
        taktDepth,
        taktRefY,
        rawDays,
        rawStartX,
        rawEndX,
        rawWidth,
        rawPeakHeight,
        rawPeakY,
        rawTriangleX,
        rawTriangleBottomY,
        fgDays,
        fgStartX,
        fgEndX,
        fgWidth,
        fgPeakHeight,
        fgPeakY,
        totalTimelineSpanPx: Math.max(0, fgEndX - rawStartX),
        segments,
        continuousWavePath: pathParts.join(' '),
      },
    };
  }, [
    supplier.rawWarehouseX,
    supplier.rawWarehouseY,
    defaultStationY,
    totalRawMaterialUnits,
    dailyDemand,
    demand.shippingHoldingDays,
    demand.finishedWarehouseX,
    demand.finishedWarehouseY,
    processes,
    buffers,
    safeTakt,
    stationWidth,
    stationHeight,
    bottleneckByProcessId,
    highlightBottlenecks,
  ]);
}
