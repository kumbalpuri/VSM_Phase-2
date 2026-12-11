import React from 'react';
import { buildTransportModeSvgString } from './VsmTransportSymbols';
import type { ValueStreamMap } from '../types/vsm';
import {
  calculatePresentationKpis,
  calculateVsmMetrics,
  getNormalizedSupplyChain,
  calculateRawMaterialDays,
} from '../utils/vsmMath';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(str: string, maxLen: number): string {
  const s = String(str ?? '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

/**
 * Generates an authentic, crisp, self-contained Dock-to-Dock VSM SVG string
 * matching the corporate presentation layout (used for live slides, PDF print, and PPTX image export).
 */
export function buildDockToDockVsmSvgString(map: ValueStreamMap): string {
  const metrics = calculateVsmMetrics(map);
  const kpis = calculatePresentationKpis(map);
  const dailyDemand = Math.max(1, map.demand.dailyDemandUnits || 1);
  const supply = getNormalizedSupplyChain(map.supplier, dailyDemand);

  const procs = map.processes || [];
  const procCount = Math.max(1, procs.length);

  // Dynamic coordinate geometry tuned to fit cleanly inside 1400 x 540 wide frame
  const W = 1400;
  const H = 540;

  const leftZoneX = 24;
  const flowStartX = 285;
  const flowEndX = 1135;
  const availFlowW = flowEndX - flowStartX;

  const stepSlotW = availFlowW / procCount;
  const boxW = Math.min(116, Math.max(76, stepSlotW * 0.68));
  const boxH = 122;
  const procY = 262;
  const ladderTopY = 468;
  const ladderBotY = 496;

  const headerTitle = `${map.title} (${map.stateType === 'future' ? 'Future' : 'Current'} Value Stream Map)`;
  const rawMatDays = calculateRawMaterialDays(map.supplier, dailyDemand);
  const fgDays = Number((map.demand.shippingHoldingDays || 0).toFixed(1));
  const fgUnits = Math.round(fgDays * dailyDemand);

  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="font-family: Arial, Helvetica, sans-serif; background:#ffffff;">`
  );

  // Defs: subtle engineering grid + arrow markers
  parts.push(`
    <defs>
      <pattern id="vsmGrid" width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e2e8f0" stroke-width="0.7" />
      </pattern>
      <marker id="arrDark" markerWidth="8" markerHeight="8" refX="7" refY="3.5" orient="auto">
        <polygon points="0 0, 8 3.5, 0 7" fill="#1e293b" />
      </marker>
      <marker id="arrBlue" markerWidth="8" markerHeight="8" refX="7" refY="3.5" orient="auto">
        <polygon points="0 0, 8 3.5, 0 7" fill="#0369a1" />
      </marker>
      <marker id="arrEmerald" markerWidth="8" markerHeight="8" refX="7" refY="3.5" orient="auto">
        <polygon points="0 0, 8 3.5, 0 7" fill="#059669" />
      </marker>
    </defs>
  `);

  // Outer Frame & Grid
  parts.push(`<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5" />`);
  parts.push(`<rect x="2" y="34" width="${W - 4}" height="${H - 36}" fill="url(#vsmGrid)" />`);

  // Top Map Title Strip
  parts.push(`<rect x="2" y="2" width="${W - 4}" height="32" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1" />`);
  parts.push(`<rect x="12" y="9" width="8" height="18" rx="1.5" fill="#005596" />`);
  parts.push(
    `<text x="26" y="22" font-size="11" font-weight="700" fill="#003b6f">${escapeXml(
      truncate(map.organization || 'VSM STUDIO', 28).toUpperCase()
    )}</text>`
  );
  parts.push(
    `<text x="${W / 2}" y="23" text-anchor="middle" font-size="14" font-weight="800" fill="#0f172a">${escapeXml(
      truncate(headerTitle, 82)
    )}</text>`
  );
  parts.push(
    `<rect x="${W - 148}" y="7" width="134" height="20" rx="3" fill="${
      map.stateType === 'future' ? '#dcfce7' : '#dbeafe'
    }" stroke="${map.stateType === 'future' ? '#16a34a' : '#2563eb'}" stroke-width="1" />`
  );
  parts.push(
    `<text x="${W - 81}" y="20" text-anchor="middle" font-size="10" font-weight="700" fill="${
      map.stateType === 'future' ? '#166534' : '#1e40af'
    }">${map.stateType === 'future' ? 'FUTURE STATE' : 'CURRENT STATE'}</text>`
  );

  // ==================== TOP-LEFT: SUPPLIERS ====================
  const visibleVendors = supply.vendors.slice(0, 4);
  const vendorBoxW = 78;
  visibleVendors.forEach((v, idx) => {
    const vx = leftZoneX + idx * 88;
    const vy = 52;
    // Sawtooth factory roof
    parts.push(
      `<polygon points="${vx},${vy + 12} ${vx},${vy + 4} ${vx + 26},${vy + 12} ${vx + 26},${vy + 4} ${vx + 52},${vy + 12} ${vx + 52},${vy + 4} ${vx + vendorBoxW},${vy + 12} ${vx + vendorBoxW},${vy + 42} ${vx},${vy + 42}" fill="#ffffff" stroke="#0f172a" stroke-width="1.3" />`
    );
    parts.push(
      `<text x="${vx + vendorBoxW / 2}" y="${vy + 25}" text-anchor="middle" font-size="8" font-weight="700" fill="#0f172a">${escapeXml(
        truncate(v.vendorName, 11)
      )}</text>`
    );
    parts.push(
      `<text x="${vx + vendorBoxW / 2}" y="${vy + 36}" text-anchor="middle" font-size="7" fill="#475569">${escapeXml(
        `${v.deliveryLeadTimeDays}d · ${v.transportMode}`
      )}</text>`
    );
    // Delivery arrow down toward Incoming Warehouse with Transport Mode Symbol
    parts.push(
      `<line x1="${vx + vendorBoxW / 2}" y1="${vy + 42}" x2="${vx + vendorBoxW / 2}" y2="178" stroke="#475569" stroke-width="1.2" marker-end="url(#arrDark)" />`
    );
    parts.push(
      buildTransportModeSvgString(v.transportMode, v.deliveryLeadTimeDays, vx + vendorBoxW / 2, vy + 104, 0.75)
    );
  });

  // ==================== TOP-CENTER: PRODUCTION CONTROL / ERP ====================
  const pcX = 560;
  const pcY = 50;
  parts.push(
    `<rect x="${pcX}" y="${pcY}" width="210" height="58" rx="3" fill="#ffffff" stroke="#004677" stroke-width="1.6" />`
  );
  parts.push(
    `<rect x="${pcX}" y="${pcY}" width="210" height="20" rx="2" fill="#004677" />`
  );
  parts.push(
    `<text x="${pcX + 105}" y="${pcY + 13.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#ffffff">${escapeXml(
      truncate(map.informationFlow.controlDepartment || 'Production Control', 30)
    )}</text>`
  );
  parts.push(
    `<text x="${pcX + 105}" y="${pcY + 35}" text-anchor="middle" font-size="9" font-weight="600" fill="#1e293b">${escapeXml(
      truncate(map.informationFlow.orderReceptionChannel, 28)
    )}</text>`
  );
  parts.push(
    `<text x="${pcX + 105}" y="${pcY + 49}" text-anchor="middle" font-size="8.5" fill="#475569">${escapeXml(
      `${map.informationFlow.scheduleFrequency} · ${map.informationFlow.scheduleDistribution}`
    )}</text>`
  );

  // Info box badge left of Production Control (Supplier MRP)
  parts.push(`<rect x="332" y="54" width="142" height="26" rx="2" fill="#0066a4" />`);
  parts.push(
    `<text x="403" y="65" text-anchor="middle" font-size="8" font-weight="700" fill="#ffffff">MRP / Supplier Forecast</text>`
  );
  parts.push(
    `<text x="403" y="75" text-anchor="middle" font-size="7.5" fill="#e0f2fe">Wait: ${supply.criticalVendor.procurementWaitingDays}d · Lead: ${supply.criticalVendor.deliveryLeadTimeDays}d</text>`
  );

  // Electronic Info Arrows: Customer -> Production Control -> Suppliers
  parts.push(
    `<path d="M 1190 78 L 774 78" fill="none" stroke="#0369a1" stroke-width="1.5" stroke-dasharray="5,3" marker-end="url(#arrBlue)" />`
  );
  parts.push(
    `<rect x="920" y="62" width="148" height="22" rx="2" fill="#0284c7" />`
  );
  parts.push(
    `<text x="994" y="76" text-anchor="middle" font-size="8" font-weight="700" fill="#ffffff">${escapeXml(
      truncate(map.informationFlow.orderReceptionChannel, 24)
    )}</text>`
  );
  parts.push(
    `<path d="M 560 67 L 478 67" fill="none" stroke="#0369a1" stroke-width="1.5" stroke-dasharray="5,3" marker-end="url(#arrBlue)" />`
  );
  parts.push(
    `<path d="M 332 67 L 266 67" fill="none" stroke="#0369a1" stroke-width="1.5" stroke-dasharray="5,3" marker-end="url(#arrBlue)" />`
  );

  // Schedule distribution lines from Production Control to Floor
  parts.push(
    `<path d="M 665 108 L 665 160 L ${flowStartX + boxW / 2} 160 L ${flowStartX + boxW / 2} 254" fill="none" stroke="#0369a1" stroke-width="1.1" stroke-dasharray="4,3" marker-end="url(#arrBlue)" />`
  );

  // ==================== TOP-RIGHT: CUSTOMER ====================
  const custX = 1195;
  const custY = 50;
  const custW = 180;
  parts.push(
    `<polygon points="${custX},${custY + 14} ${custX},${custY + 4} ${custX + 45},${custY + 14} ${custX + 45},${custY + 4} ${custX + 90},${custY + 14} ${custX + 90},${custY + 4} ${custX + 135},${custY + 14} ${custX + 135},${custY + 4} ${custX + custW},${custY + 14} ${custX + custW},${custY + 64} ${custX},${custY + 64}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5" />`
  );
  parts.push(
    `<text x="${custX + custW / 2}" y="${custY + 30}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#0f172a">CUSTOMER</text>`
  );
  parts.push(
    `<text x="${custX + custW / 2}" y="${custY + 44}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#334155">${escapeXml(
      truncate(map.demand.customerName, 24)
    )}</text>`
  );
  parts.push(
    `<text x="${custX + custW / 2}" y="${custY + 57}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#0369a1">${map.demand.dailyDemandUnits.toLocaleString()} pcs/day · ${escapeXml(
      truncate(map.demand.shippingFrequency, 14)
    )}</text>`
  );

  // ==================== LEFT: INCOMING RAW MATERIAL WAREHOUSE ====================
  const rawX = 24;
  const rawY = 186;
  parts.push(
    `<rect x="${rawX}" y="${rawY}" width="218" height="202" rx="4" fill="#ffffff" stroke="#16a34a" stroke-width="1.4" />`
  );
  parts.push(
    `<rect x="${rawX}" y="${rawY}" width="218" height="22" rx="3" fill="#15803d" />`
  );
  parts.push(
    `<text x="${rawX + 109}" y="${rawY + 14.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#ffffff">INCOMING WAREHOUSE / RAW STOCK</text>`
  );
  // Green Inventory Triangle
  parts.push(
    `<polygon points="${rawX + 109},${rawY + 30} ${rawX + 132},${rawY + 62} ${rawX + 86},${rawY + 62}" fill="#16a34a" stroke="#14532d" stroke-width="1.2" />`
  );
  parts.push(
    `<text x="${rawX + 109}" y="${rawY + 56}" text-anchor="middle" font-size="12" font-weight="800" fill="#ffffff">I</text>`
  );
  parts.push(
    `<text x="${rawX + 109}" y="${rawY + 78}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#0f172a">${supply.totalRawMaterialUnits.toLocaleString()} pcs (${rawMatDays} days)</text>`
  );

  // List up to 5 raw materials
  const rmList = supply.rawMaterials.slice(0, 5);
  rmList.forEach((rm, idx) => {
    const ry = rawY + 96 + idx * 18;
    const bom = Math.max(0.001, rm.bomQuantity ?? 1);
    const d = Number(((rm.stockUnits || 0) / (dailyDemand * bom)).toFixed(1));
    parts.push(
      `<rect x="${rawX + 8}" y="${ry - 10}" width="202" height="15" rx="2" fill="${
        idx % 2 === 0 ? '#f0fdf4' : '#ffffff'
      }" />`
    );
    parts.push(
      `<text x="${rawX + 12}" y="${ry + 1}" font-size="8" font-weight="600" fill="#14532d">${escapeXml(
        truncate(rm.materialName, 19)
      )}</text>`
    );
    parts.push(
      `<text x="${rawX + 206}" y="${ry + 1}" text-anchor="end" font-size="8" font-weight="700" fill="#0f172a">${rm.stockUnits.toLocaleString()} (${d}d)</text>`
    );
  });

  // Arrow from Raw Warehouse to First Process Step
  parts.push(
    `<line x1="${rawX + 218}" y1="${procY + 46}" x2="${flowStartX - 6}" y2="${procY + 46}" stroke="#0f172a" stroke-width="2" marker-end="url(#arrDark)" />`
  );

  // ==================== CENTER: PROCESS STEPS & WIP BUFFERS ====================
  const ladderSegments: Array<{
    x1: number;
    x2: number;
    type: 'wait' | 'va';
    label: string;
  }> = [];

  // Raw Material wait segment
  ladderSegments.push({
    x1: rawX + 10,
    x2: flowStartX - 8,
    type: 'wait',
    label: `${rawMatDays} days`,
  });

  procs.forEach((proc, idx) => {
    const slotX = flowStartX + idx * stepSlotW;
    const px = slotX + (stepSlotW - boxW) / 2;
    const isBottleneck =
      metrics.taktTimeSeconds > 0 && proc.cycleTimeSeconds > metrics.taktTimeSeconds;
    const borderCol = isBottleneck ? '#dc2626' : '#0f172a';
    const headerFill = isBottleneck ? '#dc2626' : '#004677';

    // Process Box
    parts.push(
      `<rect x="${px}" y="${procY}" width="${boxW}" height="${boxH}" rx="3" fill="#ffffff" stroke="${borderCol}" stroke-width="${
        isBottleneck ? 2.2 : 1.5
      }" />`
    );
    parts.push(
      `<rect x="${px}" y="${procY}" width="${boxW}" height="24" rx="2" fill="${headerFill}" />`
    );
    parts.push(
      `<text x="${px + boxW / 2}" y="${procY + 15}" text-anchor="middle" font-size="9" font-weight="800" fill="#ffffff">${escapeXml(
        truncate(proc.name, 14)
      )}</text>`
    );

    // Operator icon & count row
    parts.push(
      `<circle cx="${px + 16}" cy="${procY + 37}" r="4.5" fill="none" stroke="#334155" stroke-width="1.2" />`
    );
    parts.push(
      `<path d="M ${px + 10} ${procY + 46} Q ${px + 16} ${procY + 40} ${px + 22} ${procY + 46}" fill="none" stroke="#334155" stroke-width="1.2" />`
    );
    parts.push(
      `<text x="${px + 28}" y="${procY + 41}" font-size="8.5" font-weight="700" fill="#0f172a">${proc.operatorsCount} Op · ${map.demand.shiftsPerDay}Sh</text>`
    );

    // Data Box Divider
    parts.push(
      `<line x1="${px}" y1="${procY + 50}" x2="${px + boxW}" y2="${procY + 50}" stroke="#cbd5e1" stroke-width="1" />`
    );

    const oeeVal = Number((proc.uptimePercent ?? 95).toFixed(1));
    const dataRows = [
      { k: 'C/T', v: `${proc.cycleTimeSeconds}s`, bold: isBottleneck, col: isBottleneck ? '#dc2626' : '#0f172a' },
      { k: 'C/O', v: `${proc.changeoverSeconds}s`, bold: false, col: '#334155' },
      { k: 'OEE', v: `${oeeVal}%`, bold: false, col: '#334155' },
      { k: 'FTQ', v: `${proc.qualityPercent}%`, bold: false, col: '#0369a1' },
    ];

    dataRows.forEach((dr, rIdx) => {
      const ry = procY + 64 + rIdx * 15;
      parts.push(
        `<text x="${px + 7}" y="${ry}" font-size="8.5" font-weight="600" fill="#475569">${dr.k}:</text>`
      );
      parts.push(
        `<text x="${px + boxW - 7}" y="${ry}" text-anchor="end" font-size="8.5" font-weight="${
          dr.bold ? '800' : '700'
        }" fill="${dr.col}">${dr.v}</text>`
      );
    });

    // Kaizen burst marker above station if present
    const stationKaizen = map.kaizenBursts.find((k) => k.nodeId === proc.id);
    if (stationKaizen) {
      const kx = px + boxW / 2;
      const ky = procY - 30;
      parts.push(
        `<polygon points="${kx},${ky - 18} ${kx + 9},${ky - 9} ${kx + 22},${ky - 12} ${kx + 16},${ky} ${kx + 24},${ky + 10} ${kx + 10},${ky + 8} ${kx},${ky + 17} ${kx - 10},${ky + 8} ${kx - 24},${ky + 10} ${kx - 16},${ky} ${kx - 22},${ky - 12} ${kx - 9},${ky - 9}" fill="#fef08a" stroke="#d97706" stroke-width="1.3" />`
      );
      parts.push(
        `<text x="${kx}" y="${ky + 3}" text-anchor="middle" font-size="7" font-weight="800" fill="#92400e">KAIZEN</text>`
      );
    }

    // Value-Added segment on ladder under process box
    ladderSegments.push({
      x1: px,
      x2: px + boxW,
      type: 'va',
      label: `${proc.cycleTimeSeconds}s`,
    });

    // Inter-process WIP Buffer + Flow Connector to Next Station
    if (idx < procCount - 1) {
      const nextSlotX = flowStartX + (idx + 1) * stepSlotW;
      const nextPx = nextSlotX + (stepSlotW - boxW) / 2;
      const midX = (px + boxW + nextPx) / 2;
      const buf = map.buffers.find((b) => b.afterProcessId === proc.id);
      const wipQty = buf?.wipQuantity ?? 0;
      const wipDays = Number((wipQty / dailyDemand).toFixed(2));
      const isPull = buf && buf.flowType !== 'push';

      // Flow arrow between boxes
      parts.push(
        `<line x1="${px + boxW}" y1="${procY + 46}" x2="${nextPx - 5}" y2="${procY + 46}" stroke="${
          isPull ? '#059669' : '#0f172a'
        }" stroke-width="2" ${isPull ? '' : 'stroke-dasharray="6,3"'} marker-end="url(#${
          isPull ? 'arrEmerald' : 'arrDark'
        })" />`
      );

      // Inventory Triangle below flow line
      if (wipQty > 0) {
        const triY = procY + 144;
        parts.push(
          `<polygon points="${midX},${triY - 15} ${midX + 13},${triY + 8} ${midX - 13},${triY + 8}" fill="#16a34a" stroke="#14532d" stroke-width="1" />`
        );
        parts.push(
          `<text x="${midX}" y="${triY + 4}" text-anchor="middle" font-size="9" font-weight="800" fill="#ffffff">I</text>`
        );
        parts.push(
          `<text x="${midX}" y="${triY + 19}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#0f172a">${wipQty.toLocaleString()}</text>`
        );
      }

      ladderSegments.push({
        x1: px + boxW,
        x2: nextPx,
        type: 'wait',
        label: wipDays > 0 ? `${wipDays}d` : '0d',
      });
    }
  });

  // ==================== RIGHT: FINISHED GOODS & FORECAST CARD ====================
  const fgX = 1170;
  const fgY = 262;
  // Arrow from last station to FG Warehouse
  const lastProcRight = flowStartX + (procCount - 1) * stepSlotW + (stepSlotW + boxW) / 2;
  parts.push(
    `<line x1="${lastProcRight}" y1="${procY + 46}" x2="${fgX - 6}" y2="${procY + 46}" stroke="#0f172a" stroke-width="2" marker-end="url(#arrDark)" />`
  );

  // Finished Goods Warehouse Box
  parts.push(
    `<rect x="${fgX}" y="${fgY}" width="206" height="122" rx="4" fill="#ffffff" stroke="#0f172a" stroke-width="1.4" />`
  );
  parts.push(
    `<rect x="${fgX}" y="${fgY}" width="206" height="22" rx="3" fill="#0f172a" />`
  );
  parts.push(
    `<text x="${fgX + 103}" y="${fgY + 14.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">FINISHED GOODS &amp; DISPATCH</text>`
  );
  parts.push(
    `<polygon points="${fgX + 42},${fgY + 34} ${fgX + 60},${fgY + 62} ${fgX + 24},${fgY + 62}" fill="#16a34a" stroke="#14532d" stroke-width="1" />`
  );
  parts.push(
    `<text x="${fgX + 42}" y="${fgY + 57}" text-anchor="middle" font-size="10" font-weight="800" fill="#ffffff">I</text>`
  );
  parts.push(
    `<text x="${fgX + 74}" y="${fgY + 45}" font-size="9" font-weight="800" fill="#0f172a">${fgUnits.toLocaleString()} pcs</text>`
  );
  parts.push(
    `<text x="${fgX + 74}" y="${fgY + 59}" font-size="8.5" font-weight="600" fill="#475569">Holding: ${fgDays} days</text>`
  );
  parts.push(
    `<text x="${fgX + 12}" y="${fgY + 84}" font-size="8.5" font-weight="700" fill="#0369a1">Takt Time: ${kpis.taktTimeSeconds}s | Max CT: ${kpis.maxCycleTimeSeconds}s</text>`
  );
  parts.push(
    `<text x="${fgX + 12}" y="${fgY + 100}" font-size="8.5" font-weight="600" fill="#334155">OEE Avg: ${kpis.avgOeePercent}% | FPY: ${kpis.rolledFpyPercent}%</text>`
  );
  parts.push(
    `<text x="${fgX + 12}" y="${fgY + 114}" font-size="8" fill="#64748b">Shifts: ${map.demand.shiftsPerDay} × ${map.demand.hoursPerShift}h | Ops: ${metrics.totalOperators}</text>`
  );

  // Dispatch arrow up to Customer
  parts.push(
    `<line x1="${fgX + 110}" y1="${fgY}" x2="${fgX + 110}" y2="120" stroke="#0f172a" stroke-width="1.8" marker-end="url(#arrDark)" />`
  );
  parts.push(
    `<rect x="${fgX + 52}" y="164" width="116" height="24" rx="3" fill="#e0f2fe" stroke="#0284c7" stroke-width="1" />`
  );
  parts.push(
    `<text x="${fgX + 110}" y="179" text-anchor="middle" font-size="8.5" font-weight="700" fill="#0369a1">${escapeXml(
      truncate(map.demand.shippingFrequency, 18)
    )}</text>`
  );

  // FG wait segment on ladder
  ladderSegments.push({
    x1: lastProcRight,
    x2: fgX + 12,
    type: 'wait',
    label: `${fgDays} days`,
  });

  // ==================== BOTTOM: SAWTOOTH LEAD TIME LADDER ====================
  const pathPoints: string[] = [];
  ladderSegments.forEach((seg, idx) => {
    const y = seg.type === 'wait' ? ladderTopY : ladderBotY;
    if (idx === 0) {
      pathPoints.push(`M ${seg.x1} ${y}`);
    } else {
      pathPoints.push(`L ${seg.x1} ${y}`);
    }
    pathPoints.push(`L ${seg.x2} ${y}`);

    const cx = (seg.x1 + seg.x2) / 2;
    const textY = seg.type === 'wait' ? ladderTopY - 6 : ladderBotY + 14;
    parts.push(
      `<text x="${cx}" y="${textY}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${
        seg.type === 'wait' ? '#b45309' : '#0369a1'
      }">${escapeXml(seg.label)}</text>`
    );
  });

  parts.push(
    `<path d="${pathPoints.join(' ')}" fill="none" stroke="#0f172a" stroke-width="1.8" />`
  );

  // Right Total Summary Box on Ladder
  parts.push(
    `<rect x="1186" y="454" width="194" height="58" rx="3" fill="#f8fafc" stroke="#0f172a" stroke-width="1.4" />`
  );
  parts.push(
    `<text x="1196" y="476" font-size="11" font-weight="800" fill="#0f172a">Lead time: ${metrics.leadTimeDays} days</text>`
  );
  parts.push(
    `<text x="1196" y="497" font-size="11" font-weight="800" fill="#004677">Process time: ${metrics.totalProcessTimeSeconds} sec</text>`
  );

  parts.push(`</svg>`);
  return parts.join('');
}

/**
 * Generates the corporate dark-navy geometric network-wave cover banner SVG (Slide 1).
 */
export function buildCoverWaveBannerSvgString(): string {
  const lines: string[] = [];
  for (let i = 0; i < 18; i++) {
    const yOff = 150 + i * 11;
    const amp = 45 + (i % 6) * 14;
    const d = `M -20 ${yOff} C 260 ${yOff - amp}, 520 ${yOff + amp}, 820 ${yOff - amp * 0.6} S 1340 ${yOff + amp * 0.8}, 1620 ${yOff - 20}`;
    const opacity = (0.14 + (i % 5) * 0.08).toFixed(2);
    lines.push(`<path d="${d}" fill="none" stroke="#38bdf8" stroke-width="1.3" opacity="${opacity}" />`);
  }
  for (let i = 0; i < 12; i++) {
    const yOff = 240 + i * 14;
    const amp = 65 - (i % 4) * 12;
    const d = `M -20 ${yOff} C 340 ${yOff + amp}, 700 ${yOff - amp}, 1060 ${yOff + amp * 0.5} S 1420 ${yOff - amp * 0.6}, 1620 ${yOff + 10}`;
    const opacity = (0.12 + (i % 4) * 0.07).toFixed(2);
    lines.push(`<path d="${d}" fill="none" stroke="#7dd3fc" stroke-width="1" opacity="${opacity}" />`);
  }

  const nodes = [
    { x: 240, y: 170, r: 5 },
    { x: 430, y: 112, r: 7 },
    { x: 640, y: 248, r: 5 },
    { x: 805, y: 168, r: 6 },
    { x: 960, y: 215, r: 4.5 },
    { x: 1185, y: 132, r: 6 },
    { x: 1390, y: 235, r: 5 },
    { x: 560, y: 390, r: 6 },
  ];

  const meshLines = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
    [1, 3],
    [2, 7],
    [0, 7],
    [3, 5],
  ]
    .map(
      ([a, b]) =>
        `<line x1="${nodes[a].x}" y1="${nodes[a].y}" x2="${nodes[b].x}" y2="${nodes[b].y}" stroke="#7dd3fc" stroke-width="1" opacity="0.35" />`
    )
    .join('');

  const nodeDots = nodes
    .map(
      (n) =>
        `<circle cx="${n.x}" cy="${n.y}" r="${n.r * 2.4}" fill="#38bdf8" opacity="0.22" /><circle cx="${n.x}" cy="${n.y}" r="${n.r}" fill="#e0f2fe" />`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 520" width="1600" height="520">
    <defs>
      <linearGradient id="bgCover" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#001b3a" />
        <stop offset="48%" stop-color="#004a87" />
        <stop offset="100%" stop-color="#00234d" />
      </linearGradient>
      <radialGradient id="glowCover" cx="35%" cy="48%" r="45%">
        <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#001b3a" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="1600" height="520" fill="url(#bgCover)" />
    <rect width="1600" height="520" fill="url(#glowCover)" />
    ${lines.join('')}
    ${meshLines}
    ${nodeDots}
    <rect x="0" y="502" width="540" height="18" fill="#003b6f" />
    <rect x="540" y="502" width="1060" height="18" fill="#0088ce" />
  </svg>`;
}

/**
 * Generates the corporate 5-segment DMAIC circular wheel diagram SVG (Slide 2).
 */
export function buildDmaicWheelSvgString(): string {
  const cx = 220;
  const cy = 220;
  const rOuter = 175;
  const rInner = 54;
  const segments = [
    { label: 'Define', fill: '#0f2647', textCol: '#ffffff' },
    { label: 'Measure', fill: '#1e3e6e', textCol: '#ffffff' },
    { label: 'Analyse', fill: '#2c5aa0', textCol: '#ffffff' },
    { label: 'Improve', fill: '#5b84b8', textCol: '#ffffff' },
    { label: 'Control', fill: '#a8bedb', textCol: '#ffffff' },
  ];

  const paths: string[] = [];
  const stepDeg = 360 / segments.length;

  segments.forEach((seg, idx) => {
    const startDeg = -90 + idx * stepDeg;
    const endDeg = startDeg + stepDeg;
    const startRad = (startDeg * Math.PI) / 180;
    const endRad = (endDeg * Math.PI) / 180;
    const midRad = (((startDeg + endDeg) / 2) * Math.PI) / 180;

    const x1 = cx + rOuter * Math.cos(startRad);
    const y1 = cy + rOuter * Math.sin(startRad);
    const x2 = cx + rOuter * Math.cos(endRad);
    const y2 = cy + rOuter * Math.sin(endRad);
    const x3 = cx + rInner * Math.cos(endRad);
    const y3 = cy + rInner * Math.sin(endRad);
    const x4 = cx + rInner * Math.cos(startRad);
    const y4 = cy + rInner * Math.sin(startRad);

    const d = [
      `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      `A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      `L ${x3.toFixed(1)} ${y3.toFixed(1)}`,
      `A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)}`,
      'Z',
    ].join(' ');

    const tx = cx + ((rOuter + rInner) / 2) * Math.cos(midRad);
    const ty = cy + ((rOuter + rInner) / 2) * Math.sin(midRad) + 5;

    paths.push(`<path d="${d}" fill="${seg.fill}" stroke="#ffffff" stroke-width="2" />`);
    paths.push(
      `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="16" font-weight="700" fill="${seg.textCol}">${seg.label}</text>`
    );
  });

  // Center white circle with circular cycle arrows
  paths.push(`<circle cx="${cx}" cy="${cy}" r="${rInner}" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" />`);
  paths.push(
    `<path d="M ${cx + 22} ${cy - 8} A 24 24 0 0 1 ${cx - 8} ${cy + 22}" fill="none" stroke="#1e3e6e" stroke-width="5" stroke-linecap="round" />`
  );
  paths.push(
    `<polygon points="${cx - 12},${cy + 14} ${cx - 16},${cy + 28} ${cx - 2},${cy + 26}" fill="#1e3e6e" />`
  );
  paths.push(
    `<path d="M ${cx - 22} ${cy + 8} A 24 24 0 0 1 ${cx + 8} ${cy - 22}" fill="none" stroke="#5b84b8" stroke-width="5" stroke-linecap="round" />`
  );
  paths.push(
    `<polygon points="${cx + 12},${cy - 14} ${cx + 16},${cy - 28} ${cx + 2},${cy - 26}" fill="#5b84b8" />`
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 440" width="440" height="440" style="font-family: Arial, Helvetica, sans-serif;">${paths.join('')}</svg>`;
}

/**
 * Converts an SVG string into a crisp high-resolution PNG Data URL (for embedding in PPTX slides).
 */
export function svgStringToPngDataUrl(
  svgString: string,
  width: number,
  height: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas 2D context unavailable'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

interface VSMDiagramSvgProps {
  map: ValueStreamMap;
  className?: string;
}

export const VSMDiagramSvg: React.FC<VSMDiagramSvgProps> = ({ map, className = '' }) => {
  const svgHtml = React.useMemo(() => buildDockToDockVsmSvgString(map), [map]);
  return (
    <div
      className={`w-full h-full flex items-center justify-center overflow-hidden ${className}`}
      dangerouslySetInnerHTML={{ __html: svgHtml }}
    />
  );
};
