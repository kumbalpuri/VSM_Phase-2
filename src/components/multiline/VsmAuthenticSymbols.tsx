import React from 'react';
import {
  ComputedLineMetrics,
  ComputedStationMetrics,
  InterLineFlowMode,
  MultiLineEvaluationResult,
  StationFlowMode,
} from '../../types/multiLine';
import { formatDurationSec, roundTo } from '../../utils/multiLineMath';

export const VSM_STATION_W = 240;
export const VSM_STATION_H = 204;
export const VSM_BUFFER_GAP = 104;
export const VSM_RAW_W = 164;
export const VSM_FG_W = 124;

export function truncateText(str: string, maxLen: number): string {
  const s = String(str ?? '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

/**
 * Exact VSMCanvas.tsx 240x204 Process Station Data Box
 * Includes bottleneck dashed halo, floating top callout pill, concentric operator symbol,
 * rank/status badge, 4-row data table (CT, CO, UT, Quality), and 5th-row C/T:Takt Ratio bar.
 */
export const AuthenticStationBox: React.FC<{
  station: ComputedStationMetrics;
  lineTaktSec: number;
  rank: number;
  isPrimaryBottleneck: boolean;
  x: number;
  y: number;
}> = ({ station, lineTaktSec, rank, isPrimaryBottleneck, x, y }) => {
  const safeTakt = Math.max(0.01, lineTaktSec || 1);
  const ct = roundTo(station.cycleTimeSec, 1);
  const ratio = roundTo(ct / safeTakt, 2);
  const pct = Math.round((ct / safeTakt) * 100);
  const deltaSec = roundTo(ct - safeTakt, 1);

  const isOverTakt = ct > safeTakt;
  const isNearTakt = !isOverTakt && pct >= 85;
  const isCriticalHighlight = isOverTakt;
  const isWarningHighlight = !isOverTakt && (isNearTakt || isPrimaryBottleneck);

  const barMaxWidth = VSM_STATION_W - 24;
  const taktThresholdX = Math.round(barMaxWidth * 0.8);
  const barFillWidth = Math.min(barMaxWidth, Math.max(6, Math.round(ratio * taktThresholdX)));
  const barColor = isOverTakt
    ? '#DC2626'
    : isNearTakt
    ? '#D97706'
    : isPrimaryBottleneck
    ? '#2563EB'
    : '#10B981';

  const totalProducts = station.activeProductIds.length + station.skippedProductIds.length;

  return (
    <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
      {/* Outer Bottleneck Halo Ring */}
      {isCriticalHighlight && (
        <rect
          x="-5"
          y="-5"
          width={VSM_STATION_W + 10}
          height={VSM_STATION_H + 10}
          rx="14"
          fill="none"
          stroke="#EF4444"
          strokeWidth="2.5"
          strokeDasharray="6 3"
          opacity="0.85"
        />
      )}
      {isWarningHighlight && (
        <rect
          x="-4"
          y="-4"
          width={VSM_STATION_W + 8}
          height={VSM_STATION_H + 8}
          rx="13"
          fill="none"
          stroke={isNearTakt ? '#F59E0B' : '#3B82F6'}
          strokeWidth="2"
          strokeDasharray="5 3"
          opacity="0.75"
        />
      )}

      {/* Floating Top Bottleneck Callout Pill */}
      {(isOverTakt || isPrimaryBottleneck || isNearTakt) && (
        <g transform="translate(12, -23)">
          <rect
            x="0"
            y="0"
            width={VSM_STATION_W - 24}
            height="19"
            rx="5"
            fill={isOverTakt ? '#DC2626' : isNearTakt ? '#D97706' : '#1D4ED8'}
          />
          <text
            x={(VSM_STATION_W - 24) / 2}
            y="13"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="900"
            fill="#FFFFFF"
            letterSpacing="0.03em"
          >
            {isOverTakt && isPrimaryBottleneck
              ? `⚠ #1 BOTTLENECK · ${ratio}x TAKT (${pct}%)`
              : isOverTakt
              ? `⚠ OVER TAKT (#${rank}) · ${ratio}x TAKT (${pct}%)`
              : isPrimaryBottleneck
              ? `★ #1 HIGHEST C/T:TAKT · ${ratio}x (${pct}%)`
              : `⚡ NEAR TAKT (#${rank}) · ${ratio}x (${pct}%)`}
          </text>
        </g>
      )}

      {/* Card Body */}
      <rect
        x="0"
        y="0"
        width={VSM_STATION_W}
        height={VSM_STATION_H}
        rx="10"
        fill="#FFFFFF"
        stroke={
          isCriticalHighlight
            ? '#DC2626'
            : isWarningHighlight
            ? isNearTakt
              ? '#D97706'
              : '#2563EB'
            : '#0F172A'
        }
        strokeWidth={isCriticalHighlight ? '3' : isWarningHighlight ? '2.75' : '2.25'}
      />

      {/* Process Header Band */}
      <path
        d={`M 0 10 C 0 4 4 0 10 0 L ${VSM_STATION_W - 10} 0 C ${
          VSM_STATION_W - 4
        } 0 ${VSM_STATION_W} 4 ${VSM_STATION_W} 10 L ${VSM_STATION_W} 44 L 0 44 Z`}
        fill={
          isCriticalHighlight
            ? '#FEF2F2'
            : isWarningHighlight
            ? isNearTakt
              ? '#FFFBEB'
              : '#EFF6FF'
            : '#F8FAFC'
        }
      />
      <line
        x1="0"
        y1="44"
        x2={VSM_STATION_W}
        y2="44"
        stroke={
          isCriticalHighlight
            ? '#FCA5A5'
            : isWarningHighlight
            ? isNearTakt
              ? '#FCD34D'
              : '#93C5FD'
            : '#0F172A'
        }
        strokeWidth="1.75"
      />

      <text
        x={VSM_STATION_W / 2}
        y="19"
        textAnchor="middle"
        fontSize="12.5"
        fontWeight="900"
        fill={
          isCriticalHighlight
            ? '#991B1B'
            : isWarningHighlight
            ? isNearTakt
              ? '#92400E'
              : '#1E3A8A'
            : '#0F172A'
        }
        letterSpacing="0.03em"
      >
        {truncateText(station.processName, 24).toUpperCase()}
      </text>

      {/* Concentric Operator Symbol */}
      <g transform="translate(12, 24)">
        <circle cx="6.5" cy="6.5" r="6.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.75" />
        <circle cx="6.5" cy="6.5" r="2.5" fill="#0F172A" />
        <text x="18" y="10.5" fontSize="10.5" fontWeight="800" fill="#334155">
          {roundTo(station.operators, 2)} Op
          {totalProducts > 1 ? ` · ${station.activeProductIds.length}/${totalProducts}P` : ''}
        </text>
      </g>

      {/* Header Bottleneck Rank & Status Pill */}
      {isOverTakt ? (
        <g transform={`translate(${VSM_STATION_W - 102}, 24)`}>
          <rect x="0" y="0" width="90" height="15" rx="4" fill="#DC2626" />
          <text x="45" y="10.5" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="#FFFFFF">
            {isPrimaryBottleneck ? '#1 BOTTLENECK' : `BOTTLENECK #${rank}`}
          </text>
        </g>
      ) : isNearTakt ? (
        <g transform={`translate(${VSM_STATION_W - 96}, 24)`}>
          <rect x="0" y="0" width="84" height="15" rx="4" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.25" />
          <text x="42" y="10.5" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="#92400E">
            {isPrimaryBottleneck ? '#1 NEAR TAKT' : `NEAR TAKT #${rank}`}
          </text>
        </g>
      ) : isPrimaryBottleneck ? (
        <g transform={`translate(${VSM_STATION_W - 96}, 24)`}>
          <rect x="0" y="0" width="84" height="15" rx="4" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.25" />
          <text x="42" y="10.5" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="#1D4ED8">
            #1 PACEMAKER
          </text>
        </g>
      ) : (
        <g transform={`translate(${VSM_STATION_W - 82}, 24)`}>
          <rect x="0" y="0" width="70" height="15" rx="4" fill="#ECFDF5" stroke="#10B981" strokeWidth="1.25" />
          <text x="35" y="10.5" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#047857">
            RANK #{rank} OK
          </text>
        </g>
      )}

      {/* Exact 4-Row Data Box Table + 5th Row C/T:Takt Ratio Meter */}
      <g transform="translate(0, 44)">
        <line x1="0" y1="31" x2={VSM_STATION_W} y2="31" stroke="#E2E8F0" strokeWidth="1.25" />
        <line x1="0" y1="62" x2={VSM_STATION_W} y2="62" stroke="#E2E8F0" strokeWidth="1.25" />
        <line x1="0" y1="93" x2={VSM_STATION_W} y2="93" stroke="#E2E8F0" strokeWidth="1.25" />
        <line x1="0" y1="124" x2={VSM_STATION_W} y2="124" stroke="#CBD5E1" strokeWidth="1.5" />

        <text x="12" y="20" fontSize="11.5" fontWeight="600" fill="#475569">
          Cycle Time (CT)
        </text>
        <text
          x={VSM_STATION_W - 12}
          y="20"
          textAnchor="end"
          fontSize="13.5"
          fontWeight="900"
          fill={isOverTakt ? '#DC2626' : isNearTakt ? '#B45309' : '#0F172A'}
          className="font-mono"
        >
          {ct}s ({ratio}x)
        </text>

        <text x="12" y="51" fontSize="11.5" fontWeight="600" fill="#475569">
          Changeover (CO)
        </text>
        <text
          x={VSM_STATION_W - 12}
          y="51"
          textAnchor="end"
          fontSize="12.5"
          fontWeight="800"
          fill="#1E293B"
          className="font-mono"
        >
          {roundTo(station.changeoverSec, 0)}s
        </text>

        <text x="12" y="82" fontSize="11.5" fontWeight="600" fill="#475569">
          Uptime (UT)
        </text>
        <text
          x={VSM_STATION_W - 12}
          y="82"
          textAnchor="end"
          fontSize="12.5"
          fontWeight="800"
          fill="#1E293B"
          className="font-mono"
        >
          {roundTo(station.uptimePct, 1)}%
        </text>

        <text x="12" y="113" fontSize="11.5" fontWeight="600" fill="#475569">
          Quality Rate
        </text>
        <text
          x={VSM_STATION_W - 12}
          y="113"
          textAnchor="end"
          fontSize="12.5"
          fontWeight="800"
          fill="#059669"
          className="font-mono"
        >
          {roundTo(station.qualityPct, 1)}%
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
          <rect
            x="0"
            y="16"
            width={barFillWidth}
            height="8"
            rx="4"
            fill={barColor}
          />
          {/* 1.0x Takt Reference Threshold Tick */}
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

/**
 * Exact VSMCanvas.tsx Inter-Process Inventory Triangle ('I') + Push/Pull/FIFO Arrows
 */
export const AuthenticInventoryConnector: React.FC<{
  fromX: number;
  toX: number;
  centerY: number;
  wipUnits: number;
  waitDays: number;
  flowMode: StationFlowMode;
}> = ({ fromX, toX, centerY, wipUnits, waitDays, flowMode }) => {
  const midX = (fromX + toX) / 2;
  const isPull = flowMode === 'pull';
  const isFifo = flowMode === 'fifo';
  const triLeft = midX - 32;
  const triTop = centerY - 24;

  return (
    <g>
      {/* Left Arrow: Station -> Inventory Triangle */}
      <line
        x1={fromX}
        y1={centerY}
        x2={midX - 30}
        y2={centerY}
        stroke="#0F172A"
        strokeWidth="2.5"
        markerEnd="url(#mlArrowDark)"
      />

      {/* Right Arrow: Inventory Triangle -> Next Station */}
      {isPull ? (
        <line
          x1={midX + 30}
          y1={centerY}
          x2={toX}
          y2={centerY}
          stroke="#2563EB"
          strokeWidth="2.75"
          strokeDasharray="8 5"
          markerEnd="url(#mlArrowBlue)"
        />
      ) : isFifo ? (
        <>
          <line
            x1={midX + 30}
            y1={centerY - 5}
            x2={toX - 8}
            y2={centerY - 5}
            stroke="#0F172A"
            strokeWidth="1.6"
          />
          <line
            x1={midX + 30}
            y1={centerY + 5}
            x2={toX - 8}
            y2={centerY + 5}
            stroke="#0F172A"
            strokeWidth="1.6"
          />
          <line
            x1={midX + 30}
            y1={centerY}
            x2={toX}
            y2={centerY}
            stroke="#0F172A"
            strokeWidth="2.2"
            markerEnd="url(#mlArrowDark)"
          />
        </>
      ) : (
        /* Push Striped Arrow (exact VSMCanvas.tsx style) */
        <line
          x1={midX + 30}
          y1={centerY}
          x2={toX}
          y2={centerY}
          stroke="#0F172A"
          strokeWidth="5.5"
          strokeDasharray="8 4"
          markerEnd="url(#mlArrowDark)"
        />
      )}

      {/* Standard Lean Inventory Triangle (▲) */}
      <g transform={`translate(${triLeft}, ${triTop})`} filter="url(#mlCardElevation)">
        <polygon
          points="32,0 62,48 2,48"
          fill={isPull ? '#EFF6FF' : '#FFFFFF'}
          stroke={isPull ? '#1D4ED8' : '#0F172A'}
          strokeWidth="2.5"
        />
        <text
          x="32"
          y="38"
          textAnchor="middle"
          fontSize="17"
          fontWeight="900"
          fill={isPull ? '#1D4ED8' : '#0F172A'}
        >
          I
        </text>

        {/* WIP Inventory Quantity below Triangle */}
        <text
          x="32"
          y="64"
          textAnchor="middle"
          fontSize="12"
          fontWeight="900"
          fill={isPull ? '#1D4ED8' : '#0F172A'}
          className="font-mono"
        >
          {Math.round(wipUnits).toLocaleString()} pcs
        </text>
        <text
          x="32"
          y="78"
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill="#475569"
        >
          {roundTo(waitDays, 2)}d {isPull ? '· Pull' : isFifo ? '· FIFO' : 'delay'}
        </text>
      </g>
    </g>
  );
};

/**
 * Authentic Lean Inter-Line Buffer Symbol (Supermarket shelf icon / Inventory Triangle / FIFO lane)
 * placed along connections between production lines.
 */
export const AuthenticInterLineSymbol: React.FC<{
  cx: number;
  cy: number;
  wipUnits: number;
  waitDays: number;
  flowMode: InterLineFlowMode;
  ratioLabel: string;
  isStarvationRisk: boolean;
}> = ({ cx, cy, wipUnits, waitDays, flowMode, ratioLabel, isStarvationRisk }) => {
  const isPull = flowMode === 'pull_supermarket';
  const isFifo = flowMode === 'fifo';
  const accent = isStarvationRisk ? '#DC2626' : isPull ? '#1D4ED8' : '#0F172A';

  return (
    <g transform={`translate(${cx}, ${cy})`} filter="url(#mlCardElevation)">
      {isPull ? (
        /* Lean Supermarket Shelf Symbol (open-left E-frame) + Inventory Triangle badge */
        <g transform="translate(-34, -26)">
          <rect
            x="0"
            y="0"
            width="68"
            height="48"
            rx="6"
            fill={isStarvationRisk ? '#FEF2F2' : '#EFF6FF'}
            stroke={accent}
            strokeWidth="2.2"
          />
          {/* Supermarket 3-shelf glyph inside left side */}
          <path
            d="M 10 9 L 24 9 L 24 39 L 10 39 M 10 19 L 24 19 M 10 29 L 24 29"
            fill="none"
            stroke={accent}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Mini Inventory Triangle on right side */}
          <polygon
            points="47,9 61,37 33,37"
            fill="#FFFFFF"
            stroke={accent}
            strokeWidth="1.8"
          />
          <text x="47" y="32" textAnchor="middle" fontSize="11" fontWeight="900" fill={accent}>
            I
          </text>
        </g>
      ) : (
        /* Standard Lean 'I' Triangle */
        <g transform="translate(-32, -26)">
          <polygon
            points="32,0 62,48 2,48"
            fill={isStarvationRisk ? '#FEF2F2' : '#FFFFFF'}
            stroke={accent}
            strokeWidth="2.5"
          />
          <text x="32" y="38" textAnchor="middle" fontSize="17" fontWeight="900" fill={accent}>
            I
          </text>
        </g>
      )}

      {/* Quantity, Wait Days & Connection Label pill below symbol */}
      <rect
        x="-54"
        y="25"
        width="108"
        height="34"
        rx="6"
        fill="#FFFFFF"
        stroke={isStarvationRisk ? '#FCA5A5' : '#CBD5E1'}
        strokeWidth="1.2"
      />
      <text
        x="0"
        y="39"
        textAnchor="middle"
        fontSize="11"
        fontWeight="900"
        fill={accent}
        className="font-mono"
      >
        {Math.round(wipUnits).toLocaleString()} pcs · {roundTo(waitDays, 2)}d
      </text>
      <text
        x="0"
        y="52"
        textAnchor="middle"
        fontSize="9"
        fontWeight="700"
        fill={isStarvationRisk ? '#B91C1C' : '#475569'}
      >
        {ratioLabel} · {isPull ? 'Supermarket' : isFifo ? 'FIFO' : 'Push'}
      </text>
    </g>
  );
};

/**
 * Exact VSMCanvas.tsx Production Control Dark-Header Card
 */
export const AuthenticProductionControlCard: React.FC<{
  x: number;
  y: number;
  width?: number;
  height?: number;
  title?: string;
  subtitle: string;
  channel: string;
  horizon: string;
}> = ({
  x,
  y,
  width = 276,
  height = 98,
  title = 'PRODUCTION CONTROL',
  subtitle,
  channel,
  horizon,
}) => (
  <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
    <rect
      x="0"
      y="0"
      width={width}
      height={height}
      rx="9"
      fill="#FFFFFF"
      stroke="#0F172A"
      strokeWidth="2.25"
    />
    <path
      d={`M 0 9 C 0 4 4 0 9 0 L ${width - 9} 0 C ${width - 4} 0 ${width} 4 ${width} 9 L ${width} 34 L 0 34 Z`}
      fill="#0F172A"
    />
    <text
      x={width / 2}
      y="21"
      textAnchor="middle"
      fontSize="12"
      fontWeight="900"
      fill="#FFFFFF"
      letterSpacing="0.04em"
    >
      {title}
    </text>
    <text x={width / 2} y="54" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#1E293B">
      {truncateText(subtitle, 34)}
    </text>
    <text x={width / 2} y="73" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#475569">
      {channel}
    </text>
    <text x={width / 2} y="89" textAnchor="middle" fontSize="10" fontWeight="800" fill="#2563EB">
      {horizon}
    </text>
  </g>
);

/**
 * Exact VSMCanvas.tsx Sawtooth-Roof Customer Factory Card (176x92)
 */
export const AuthenticCustomerCard: React.FC<{
  x: number;
  y: number;
  customerName: string;
  dailyDemandUnits: number;
  taktSec: number;
}> = ({ x, y, customerName, dailyDemandUnits, taktSec }) => (
  <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
    <path
      d="M 0 18 L 0 4 L 44 18 L 44 4 L 88 18 L 88 4 L 132 18 L 132 4 L 176 18 L 176 92 L 0 92 Z"
      fill="#FFFFFF"
      stroke="#0F172A"
      strokeWidth="2.25"
    />
    <line x1="0" y1="42" x2="176" y2="42" stroke="#CBD5E1" strokeWidth="1.25" />
    <text
      x="88"
      y="35"
      textAnchor="middle"
      fontSize="11.5"
      fontWeight="900"
      fill="#0F172A"
      letterSpacing="0.04em"
    >
      CUSTOMER
    </text>
    <text x="88" y="57" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#334155">
      {truncateText(customerName, 22)}
    </text>
    <text
      x="88"
      y="74"
      textAnchor="middle"
      fontSize="11.5"
      fontWeight="900"
      fill="#0369A1"
      className="font-mono"
    >
      {Math.round(dailyDemandUnits).toLocaleString()} pcs/day
    </text>
    <text x="88" y="87" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#64748B">
      Takt {roundTo(taktSec, 1)}s · Daily Ship
    </text>
  </g>
);

/**
 * Exact VSMCanvas.tsx Sawtooth-Roof Supplier Factory Box
 */
export const AuthenticSupplierCard: React.FC<{
  x: number;
  y: number;
  width?: number;
  height?: number;
  name: string;
  subLabel: string;
  isCritical?: boolean;
}> = ({ x, y, width = 136, height = 64, name, subLabel, isCritical = false }) => (
  <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
    <path
      d={`M 0 15 L 0 ${height} L ${width} ${height} L ${width} 15 L ${Math.round(
        width * 0.78
      )} 26 L ${Math.round(width * 0.78)} 15 L ${Math.round(width * 0.54)} 26 L ${Math.round(
        width * 0.54
      )} 15 L ${Math.round(width * 0.28)} 26 L ${Math.round(width * 0.28)} 15 Z`}
      fill="#FFFFFF"
      stroke={isCritical ? '#1D4ED8' : '#0F172A'}
      strokeWidth={isCritical ? '2.5' : '1.75'}
    />
    <text x={width / 2} y="39" textAnchor="middle" fontSize="10" fontWeight="900" fill="#0F172A">
      {truncateText(name, 16).toUpperCase()}
    </text>
    <text x={width / 2} y="54" textAnchor="middle" fontSize="9" fontWeight="700" fill="#475569">
      {subLabel}
    </text>
  </g>
);

/**
 * Exact VSMCanvas.tsx Raw Material Warehouse Card (164 x VSM_STATION_H)
 */
export const AuthenticRawWarehouseCard: React.FC<{
  x: number;
  y: number;
  lineName: string;
  stockUnits: number;
  agingDays: number;
  products: ComputedLineMetrics['products'];
}> = ({ x, y, lineName, stockUnits, agingDays, products }) => (
  <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
    <rect
      x="0"
      y="0"
      width={VSM_RAW_W}
      height={VSM_STATION_H}
      rx="9"
      fill="#FFFFFF"
      stroke="#0F172A"
      strokeWidth="2.25"
    />
    <line x1="0" y1="32" x2={VSM_RAW_W} y2="32" stroke="#0F172A" strokeWidth="1.75" />
    <text x={VSM_RAW_W / 2} y="21" textAnchor="middle" fontSize="10.5" fontWeight="900" fill="#0F172A">
      RAW MATERIALS ({products.length})
    </text>

    <rect
      x="8"
      y="38"
      width={VSM_RAW_W - 16}
      height="36"
      rx="5"
      fill="#F8FAFC"
      stroke="#E2E8F0"
      strokeWidth="1"
    />
    <text x="14" y="53" fontSize="9.5" fontWeight="700" fill="#475569">
      Raw Stock:
    </text>
    <text
      x={VSM_RAW_W - 14}
      y="53"
      textAnchor="end"
      fontSize="11.5"
      fontWeight="900"
      fill="#0F172A"
      className="font-mono"
    >
      {Math.round(stockUnits).toLocaleString()}
    </text>
    <text x="14" y="68" fontSize="9.5" fontWeight="700" fill="#64748B">
      Aging Buffer:
    </text>
    <text
      x={VSM_RAW_W - 14}
      y="68"
      textAnchor="end"
      fontSize="10.5"
      fontWeight="800"
      fill="#059669"
      className="font-mono"
    >
      {roundTo(agingDays, 2)}d
    </text>

    <text x="10" y="88" fontSize="8.5" fontWeight="800" fill="#64748B">
      MIX FEED · {truncateText(lineName, 14).toUpperCase()}
    </text>

    {products.slice(0, 4).map((p, idx) => {
      const rowY = 106 + idx * 21;
      return (
        <g key={p.productId}>
          <text x="10" y={rowY} fontSize="9.5" fontWeight="700" fill="#1E293B">
            • {p.productId} ({Math.round(p.mixShare * 100)}%)
          </text>
          <text
            x={VSM_RAW_W - 10}
            y={rowY}
            textAnchor="end"
            fontSize="9.5"
            fontWeight="800"
            fill="#334155"
            className="font-mono"
          >
            {Math.round(p.effectiveDailyDemandUnits).toLocaleString()}/d
          </text>
        </g>
      );
    })}
    {products.length > 4 && (
      <text x={VSM_RAW_W / 2} y="192" textAnchor="middle" fontSize="9" fontWeight="800" fill="#2563EB">
        +{products.length - 4} more variants
      </text>
    )}
  </g>
);

/**
 * Exact VSMCanvas.tsx Finished Goods Warehouse Card (124 x VSM_STATION_H)
 */
export const AuthenticFinishedWarehouseCard: React.FC<{
  x: number;
  y: number;
  units: number;
  holdDays: number;
}> = ({ x, y, units, holdDays }) => (
  <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
    <rect
      x="0"
      y="0"
      width={VSM_FG_W}
      height={VSM_STATION_H}
      rx="9"
      fill="#FFFFFF"
      stroke="#0F172A"
      strokeWidth="2.25"
    />
    <line x1="0" y1="34" x2={VSM_FG_W} y2="34" stroke="#0F172A" strokeWidth="1.75" />
    <rect x="12" y="138" width="26" height="44" fill="#F1F5F9" stroke="#0F172A" strokeWidth="1.5" />
    <text x={VSM_FG_W / 2} y="22" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#0F172A">
      WAREHOUSE
    </text>
    <text x={VSM_FG_W / 2} y="58" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#475569">
      Finished Goods
    </text>
    <text
      x={VSM_FG_W / 2}
      y="84"
      textAnchor="middle"
      fontSize="16"
      fontWeight="900"
      fill="#059669"
      className="font-mono"
    >
      {Math.round(units).toLocaleString()}
    </text>
    <text x={VSM_FG_W / 2} y="104" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#64748B">
      {roundTo(holdDays, 2)}d hold
    </text>
  </g>
);

/**
 * Exact VSMCanvas.tsx Executive Value Stream Performance Summary Scorecard (375 x 228)
 */
export const AuthenticPerformanceSummaryCard: React.FC<{
  x: number;
  y: number;
  evaluation: MultiLineEvaluationResult;
}> = ({ x, y, evaluation }) => {
  const { summary } = evaluation;
  const totalStorageDays = roundTo(
    Math.max(0, summary.combinedLeadTimeDays - summary.combinedVaSec / Math.max(1, summary.customerNetAvailableSecPerDay)),
    2
  );
  const isBalanced =
    !summary.hasStarvationRisk && summary.combinedBottleneckCtSec <= summary.customerTaktSec;

  return (
    <g transform={`translate(${x}, ${y})`} filter="url(#mlCardElevation)">
      <rect
        x="0"
        y="0"
        width="375"
        height="228"
        rx="10"
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeWidth="2.25"
      />
      <path
        d="M 0 10 C 0 4 4 0 10 0 L 365 0 C 371 0 375 4 375 10 L 375 34 L 0 34 Z"
        fill="#0F172A"
      />
      <text
        x="187"
        y="22"
        textAnchor="middle"
        fontSize="11.5"
        fontWeight="900"
        fill="#FFFFFF"
        letterSpacing="0.06em"
      >
        VALUE STREAM PERFORMANCE SUMMARY
      </text>

      <g transform="translate(18, 54)">
        <text x="0" y="0" fontSize="11" fontWeight="600" fill="#475569">
          Combined Lead Time (Critical Path):
        </text>
        <text x="338" y="0" textAnchor="end" fontSize="13" fontWeight="900" fill="#0F172A" className="font-mono">
          {roundTo(summary.combinedLeadTimeDays, 2)}d ({formatDurationSec(summary.combinedLeadTimeSec)})
        </text>

        <text x="0" y="22" fontSize="11" fontWeight="600" fill="#475569">
          Storage &amp; Inter-Line Wait (NVA):
        </text>
        <text x="338" y="22" textAnchor="end" fontSize="12.5" fontWeight="800" fill="#0F172A" className="font-mono">
          {totalStorageDays} days
        </text>

        <text x="0" y="44" fontSize="11" fontWeight="600" fill="#475569">
          Customer Takt Time (Ta ÷ Td):
        </text>
        <text x="338" y="44" textAnchor="end" fontSize="13" fontWeight="900" fill="#D97706" className="font-mono">
          {roundTo(summary.customerTaktSec, 1)} seconds
        </text>

        <text x="0" y="66" fontSize="11" fontWeight="600" fill="#475569">
          Total Value-Added Process Time:
        </text>
        <text x="338" y="66" textAnchor="end" fontSize="12.5" fontWeight="800" fill="#059669" className="font-mono">
          {roundTo(summary.combinedVaSec, 1)} seconds
        </text>

        <text x="0" y="88" fontSize="11" fontWeight="600" fill="#475569">
          System Bottleneck ({roundTo(summary.totalWeightedFte, 2)} FTE):
        </text>
        <text
          x="338"
          y="88"
          textAnchor="end"
          fontSize="12.5"
          fontWeight="900"
          fill={summary.combinedBottleneckCtSec > summary.customerTaktSec ? '#DC2626' : '#059669'}
          className="font-mono"
        >
          {roundTo(summary.combinedBottleneckCtSec, 1)}s (Eff {roundTo(summary.combinedBottleneckEffectiveCtSec, 1)}s)
        </text>

        <text x="0" y="110" fontSize="11" fontWeight="600" fill="#475569">
          Value-Added Ratio (PCE):
        </text>
        <text x="338" y="110" textAnchor="end" fontSize="12.5" fontWeight="800" fill="#2563EB" className="font-mono">
          {roundTo(summary.valueAddedRatioPct, 3)}%
        </text>

        {/* Status Callout */}
        <g transform="translate(0, 122)">
          <rect
            x="0"
            y="0"
            width="338"
            height="40"
            rx="6"
            fill={isBalanced ? '#ECFDF5' : '#FEF2F2'}
            stroke={isBalanced ? '#10B981' : '#DC2626'}
            strokeWidth="1.75"
          />
          <text
            x="169"
            y="17"
            textAnchor="middle"
            fontSize="11"
            fontWeight="900"
            fill={isBalanced ? '#047857' : '#991B1B'}
          >
            {isBalanced
              ? '✓ DEMAND MET: All Lines Synchronized to Takt'
              : '⚠ STARVATION / BOTTLENECK ALERT'}
          </text>
          <text
            x="169"
            y="32"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fill={isBalanced ? '#065F46' : '#7F1D1D'}
          >
            {truncateText(summary.systemBottleneckLabel, 44)}
          </text>
        </g>
      </g>
    </g>
  );
};
