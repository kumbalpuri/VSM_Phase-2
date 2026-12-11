import React from 'react';
import type { VendorItem } from '../types/vsm';

export type TransportMode = VendorItem['transportMode'];

export function getTransportModeLabel(mode: TransportMode): string {
  switch (mode) {
    case 'air':
      return 'AIR';
    case 'ship':
      return 'SHIP';
    case 'train':
      return 'RAIL';
    case 'truck':
    default:
      return 'TRUCK';
  }
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface TransportModeSymbolProps {
  mode: TransportMode;
  leadTimeDays: number;
  cx?: number;
  cy?: number;
  scale?: number;
  strokeColor?: string;
  labelOverride?: string;
}

/**
 * Renders an authentic Lean VSM external transport mode symbol
 * (Airplane for Air, Delivery Truck for Road/Truck, Cargo Ship for Ocean, Railcar for Train)
 * centered around (cx, cy).
 */
export const TransportModeSymbol: React.FC<TransportModeSymbolProps> = ({
  mode,
  leadTimeDays,
  cx = 0,
  cy = 0,
  scale = 1,
  strokeColor = '#0F172A',
  labelOverride,
}) => {
  const daysText = `${leadTimeDays}d`;
  const modeText = getTransportModeLabel(mode);
  const compactText = labelOverride ?? `${daysText} ${modeText}`;

  return (
    <g transform={`translate(${cx}, ${cy}) scale(${scale})`}>
      {mode === 'air' && (
        <g>
          {/* Upper swept back wing */}
          <path
            d="M -4 -7 L 10 -19 L 19 -19 L 9 -7 Z"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          {/* Main aircraft silhouette (tail, fuselage, nose, lower wing) */}
          <path
            d="M -39 -2 L -29 -2 L -20 -7 L 12 -7 L 29 -17 C 36 -20 42 -17 38 -12 L 23 1 L 8 6 L -5 18 L -14 18 L -7 7 L -26 7 L -34 14 L -40 14 L -33 4 Z"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <text
            x="-3"
            y="2.5"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="900"
            fill={strokeColor}
            className="font-mono"
          >
            {compactText}
          </text>
        </g>
      )}

      {mode === 'ship' && (
        <g>
          {/* Stacked shipping containers on deck */}
          <rect x="-27" y="-14.5" width="12" height="5.5" fill={strokeColor} />
          <rect x="-27" y="-8" width="18" height="6" fill={strokeColor} />
          <rect x="-7" y="-9" width="16" height="7" fill={strokeColor} />
          <rect x="14" y="-16" width="9" height="6" fill={strokeColor} />
          <rect x="11" y="-9" width="16" height="7" fill={strokeColor} />
          {/* Ship hull */}
          <path
            d="M -39 -1 L 39 -1 L 28 16 L -30 16 Z"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Portholes */}
          <circle cx="24" cy="4" r="1.5" fill={strokeColor} />
          <circle cx="29.5" cy="4" r="1.5" fill={strokeColor} />
          <text
            x="-2"
            y="11"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="900"
            fill={strokeColor}
            className="font-mono"
          >
            {compactText}
          </text>
        </g>
      )}

      {mode === 'train' && (
        <g>
          {/* Rail track */}
          <line
            x1="-41"
            y1="16.5"
            x2="41"
            y2="16.5"
            stroke={strokeColor}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Railcar / Locomotive body */}
          <path
            d="M -35 -13 L 22 -13 L 35 -2 L 35 10 L -35 10 Z"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Cab window */}
          <path
            d="M 20 -9.5 L 29 -2 L 20 -2 Z"
            fill="#DBEAFE"
            stroke={strokeColor}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Rail wheels */}
          <circle cx="-21" cy="12" r="4" fill="#FFFFFF" stroke={strokeColor} strokeWidth="2" />
          <circle cx="-21" cy="12" r="1.4" fill={strokeColor} />
          <circle cx="0" cy="12" r="4" fill="#FFFFFF" stroke={strokeColor} strokeWidth="2" />
          <circle cx="0" cy="12" r="1.4" fill={strokeColor} />
          <circle cx="21" cy="12" r="4" fill="#FFFFFF" stroke={strokeColor} strokeWidth="2" />
          <circle cx="21" cy="12" r="1.4" fill={strokeColor} />
          {labelOverride ? (
            <text
              x="-6"
              y="1.5"
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="900"
              fill={strokeColor}
              className="font-mono"
            >
              {labelOverride}
            </text>
          ) : (
            <>
              <text
                x="-6"
                y="-1.5"
                textAnchor="middle"
                fontSize="9"
                fontWeight="900"
                fill={strokeColor}
                className="font-mono"
              >
                {daysText}
              </text>
              <text
                x="-6"
                y="7"
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="800"
                fill="#475569"
              >
                RAIL
              </text>
            </>
          )}
        </g>
      )}

      {mode === 'truck' && (
        <g>
          {/* Cargo box */}
          <rect
            x="-38"
            y="-14"
            width="52"
            height="25"
            rx="1.5"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="1.8"
          />
          {/* Cab */}
          <path
            d="M 14 -6 L 28 -6 L 36 2 L 36 11 L 14 11 Z"
            fill="#FFFFFF"
            stroke={strokeColor}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Cab window */}
          <path
            d="M 18 -3 L 26 -3 L 31 2 L 18 2 Z"
            fill="#DBEAFE"
            stroke={strokeColor}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Wheels */}
          <circle cx="-22" cy="12.5" r="4.8" fill="#FFFFFF" stroke={strokeColor} strokeWidth="2" />
          <circle cx="-22" cy="12.5" r="1.7" fill={strokeColor} />
          <circle cx="25" cy="12.5" r="4.8" fill="#FFFFFF" stroke={strokeColor} strokeWidth="2" />
          <circle cx="25" cy="12.5" r="1.7" fill={strokeColor} />
          {labelOverride ? (
            <text
              x="-12"
              y="2"
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="900"
              fill={strokeColor}
              className="font-mono"
            >
              {labelOverride}
            </text>
          ) : (
            <>
              <text
                x="-12"
                y="-1.5"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="900"
                fill={strokeColor}
                className="font-mono"
              >
                {daysText}
              </text>
              <text
                x="-12"
                y="7.5"
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="800"
                fill="#475569"
              >
                TRUCK
              </text>
            </>
          )}
        </g>
      )}
    </g>
  );
};

/**
 * Generates self-contained SVG markup string for any Lean VSM transport mode symbol
 * (used by buildDockToDockVsmSvgString for presentation slides, print, and PPTX PNG export).
 */
export function buildTransportModeSvgString(
  mode: TransportMode,
  leadTimeDays: number,
  cx: number,
  cy: number,
  scale = 1,
  strokeColor = '#0f172a'
): string {
  const daysText = escapeXml(`${leadTimeDays}d`);
  const modeText = escapeXml(getTransportModeLabel(mode));
  const compactText = `${daysText} ${modeText}`;

  if (mode === 'air') {
    return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${scale})">
      <path d="M -4 -7 L 10 -19 L 19 -19 L 9 -7 Z" fill="#ffffff" stroke="${strokeColor}" stroke-width="1.6" stroke-linejoin="round" />
      <path d="M -39 -2 L -29 -2 L -20 -7 L 12 -7 L 29 -17 C 36 -20 42 -17 38 -12 L 23 1 L 8 6 L -5 18 L -14 18 L -7 7 L -26 7 L -34 14 L -40 14 L -33 4 Z" fill="#ffffff" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round" />
      <text x="-3" y="2.5" text-anchor="middle" font-size="8.5" font-weight="800" fill="${strokeColor}">${compactText}</text>
    </g>`;
  }

  if (mode === 'ship') {
    return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${scale})">
      <rect x="-27" y="-14.5" width="12" height="5.5" fill="${strokeColor}" />
      <rect x="-27" y="-8" width="18" height="6" fill="${strokeColor}" />
      <rect x="-7" y="-9" width="16" height="7" fill="${strokeColor}" />
      <rect x="14" y="-16" width="9" height="6" fill="${strokeColor}" />
      <rect x="11" y="-9" width="16" height="7" fill="${strokeColor}" />
      <path d="M -39 -1 L 39 -1 L 28 16 L -30 16 Z" fill="#ffffff" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round" />
      <circle cx="24" cy="4" r="1.5" fill="${strokeColor}" />
      <circle cx="29.5" cy="4" r="1.5" fill="${strokeColor}" />
      <text x="-2" y="11" text-anchor="middle" font-size="8.5" font-weight="800" fill="${strokeColor}">${compactText}</text>
    </g>`;
  }

  if (mode === 'train') {
    return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${scale})">
      <line x1="-41" y1="16.5" x2="41" y2="16.5" stroke="${strokeColor}" stroke-width="1.6" stroke-linecap="round" />
      <path d="M -35 -13 L 22 -13 L 35 -2 L 35 10 L -35 10 Z" fill="#ffffff" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round" />
      <path d="M 20 -9.5 L 29 -2 L 20 -2 Z" fill="#dbeafe" stroke="${strokeColor}" stroke-width="1.2" stroke-linejoin="round" />
      <circle cx="-21" cy="12" r="4" fill="#ffffff" stroke="${strokeColor}" stroke-width="2" />
      <circle cx="-21" cy="12" r="1.4" fill="${strokeColor}" />
      <circle cx="0" cy="12" r="4" fill="#ffffff" stroke="${strokeColor}" stroke-width="2" />
      <circle cx="0" cy="12" r="1.4" fill="${strokeColor}" />
      <circle cx="21" cy="12" r="4" fill="#ffffff" stroke="${strokeColor}" stroke-width="2" />
      <circle cx="21" cy="12" r="1.4" fill="${strokeColor}" />
      <text x="-6" y="-1.5" text-anchor="middle" font-size="9" font-weight="800" fill="${strokeColor}">${daysText}</text>
      <text x="-6" y="7" text-anchor="middle" font-size="6.5" font-weight="700" fill="#475569">RAIL</text>
    </g>`;
  }

  // Default: truck
  return `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${scale})">
    <rect x="-38" y="-14" width="52" height="25" rx="1.5" fill="#ffffff" stroke="${strokeColor}" stroke-width="1.8" />
    <path d="M 14 -6 L 28 -6 L 36 2 L 36 11 L 14 11 Z" fill="#ffffff" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round" />
    <path d="M 18 -3 L 26 -3 L 31 2 L 18 2 Z" fill="#dbeafe" stroke="${strokeColor}" stroke-width="1.2" stroke-linejoin="round" />
    <circle cx="-22" cy="12.5" r="4.8" fill="#ffffff" stroke="${strokeColor}" stroke-width="2" />
    <circle cx="-22" cy="12.5" r="1.7" fill="${strokeColor}" />
    <circle cx="25" cy="12.5" r="4.8" fill="#ffffff" stroke="${strokeColor}" stroke-width="2" />
    <circle cx="25" cy="12.5" r="1.7" fill="${strokeColor}" />
    <text x="-12" y="-1.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="${strokeColor}">${daysText}</text>
    <text x="-12" y="7.5" text-anchor="middle" font-size="6.5" font-weight="700" fill="#475569">TRUCK</text>
  </g>`;
}
