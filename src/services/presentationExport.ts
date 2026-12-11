import PptxGenJS from 'pptxgenjs';
import type { ValueStreamMap } from '../types/vsm';
import {
  calculatePresentationKpis,
  compareVsmStates,
  getNormalizedProjectCharter,
} from '../utils/vsmMath';
import {
  buildCoverWaveBannerSvgString,
  buildDmaicWheelSvgString,
  buildDockToDockVsmSvgString,
  svgStringToPngDataUrl,
} from '../components/VSMDiagramSvg';

export interface PresentationExportOptions {
  currentMap: ValueStreamMap;
  futureMap: ValueStreamMap | null;
  includeSavingsSlide: boolean;
}

const CORP_NAVY = '004677';
const CORP_BLUE = '0088CE';
const DARK_TEXT = '0F172A';
const MUTED_TEXT = '475569';
const ROW_DARK = 'D9DDE4';
const ROW_LIGHT = 'ECEFF4';

function addSlideHeaderAndFooter(
  slide: PptxGenJS.Slide,
  mapTitle: string,
  orgName: string,
  pageNumber: number
) {
  // Top-left running title
  slide.addText(mapTitle, {
    x: 0.45,
    y: 0.22,
    w: 8.0,
    h: 0.3,
    fontSize: 10,
    color: MUTED_TEXT,
    fontFace: 'Arial',
  });

  // Top-right corporate emblem + organization name
  slide.addShape('rect', {
    x: 10.65,
    y: 0.22,
    w: 0.12,
    h: 0.28,
    fill: { color: CORP_BLUE },
    line: { color: CORP_BLUE },
  });
  slide.addText((orgName || 'VSM STUDIO').toUpperCase(), {
    x: 10.85,
    y: 0.2,
    w: 2.1,
    h: 0.32,
    fontSize: 11,
    bold: true,
    color: DARK_TEXT,
    fontFace: 'Arial',
  });

  // Bottom dotted blue divider line
  slide.addShape('line', {
    x: 0.0,
    y: 7.02,
    w: 13.33,
    h: 0.0,
    line: { color: CORP_NAVY, width: 1.2, dashType: 'sysDot' },
  });

  // Bottom copyright & slide number
  slide.addText(`© ${orgName || 'Enterprise Operations'}`, {
    x: 0.45,
    y: 7.1,
    w: 6.0,
    h: 0.28,
    fontSize: 9,
    color: MUTED_TEXT,
    fontFace: 'Arial',
  });

  slide.addText(String(pageNumber), {
    x: 12.1,
    y: 7.1,
    w: 0.8,
    h: 0.28,
    fontSize: 9.5,
    color: MUTED_TEXT,
    align: 'right',
    fontFace: 'Arial',
  });
}

function addDockToDockKpiBlock(slide: PptxGenJS.Slide, map: ValueStreamMap) {
  const kpis = calculatePresentationKpis(map);
  const year = new Date().getFullYear();

  const rows: Array<[string, string]> = [
    [
      'Customer T/T :',
      `${kpis.taktTimeSeconds} sec (${year}) , CT : ${kpis.maxCycleTimeSeconds} sec , OEE ${kpis.avgOeePercent}%`,
    ],
    ['Lead Time:', `${kpis.leadTimeDays} days`],
    [
      'Highest Inventory:',
      `${kpis.highestInventoryLabel}   ${kpis.highestInventoryUnits.toLocaleString()} pcs (${kpis.highestInventoryDays} days)`,
    ],
    ['Processing Time:', `${kpis.totalProcessTimeSeconds} seconds`],
    ['FPY:', `${kpis.rolledFpyPercent}%`],
  ];

  rows.forEach(([label, val], idx) => {
    const y = 1.15 + idx * 0.26;
    slide.addText(label, {
      x: 0.45,
      y,
      w: 2.35,
      h: 0.24,
      fontSize: 12.5,
      bold: false,
      color: DARK_TEXT,
      fontFace: 'Arial',
    });
    slide.addText(val, {
      x: 2.85,
      y,
      w: 9.8,
      h: 0.24,
      fontSize: 12.5,
      bold: idx === 0 || idx === 1,
      color: DARK_TEXT,
      fontFace: 'Arial',
    });
  });
}

/**
 * Generates and downloads an authentic 16:9 Microsoft PowerPoint (.pptx) presentation
 * matching the corporate VSM Workshop & DMAIC template structure.
 */
export async function exportVsmPresentationToPptx(
  options: PresentationExportOptions
): Promise<void> {
  const { currentMap, futureMap, includeSavingsSlide } = options;
  const charter = getNormalizedProjectCharter(currentMap);
  const orgName = charter.disclaimerOrg || currentMap.organization || 'Enterprise Operations';
  const shortHeader = `${currentMap.title}`;

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in (16:9)
  pptx.author = charter.processOwner || currentMap.author || 'VSM Studio';
  pptx.company = orgName;
  pptx.title = `VSM Presentation - ${currentMap.title}`;
  pptx.subject = 'Value Stream Mapping Workshop Presentation';

  // Pre-render crisp PNG visual assets from vector SVGs
  const [coverBannerPng, dmaicWheelPng, currentDiagramPng, futureDiagramPng] = await Promise.all([
    svgStringToPngDataUrl(buildCoverWaveBannerSvgString(), 1600, 520),
    svgStringToPngDataUrl(buildDmaicWheelSvgString(), 660, 660),
    svgStringToPngDataUrl(buildDockToDockVsmSvgString(currentMap), 2100, 810),
    futureMap
      ? svgStringToPngDataUrl(buildDockToDockVsmSvgString(futureMap), 2100, 810)
      : Promise.resolve<string | null>(null),
  ]);

  // ============================================================================
  // SLIDE 1: COVER SLIDE
  // ============================================================================
  const slide1 = pptx.addSlide();
  slide1.background = { color: 'FFFFFF' };
  slide1.addImage({
    data: coverBannerPng,
    x: 0,
    y: 0,
    w: 13.333,
    h: 4.45,
  });

  slide1.addText(`Project Title : ${currentMap.title}`, {
    x: 0.65,
    y: 5.05,
    w: 11.8,
    h: 0.75,
    fontSize: 28,
    bold: true,
    color: DARK_TEXT,
    fontFace: 'Arial',
  });

  slide1.addText(
    `${currentMap.trackingNumber ? `Tracking #${currentMap.trackingNumber}  |  ` : ''}${currentMap.productFamily || 'Value Stream Transformation'}${charter.workshopDate ? `  |  ${charter.workshopDate}` : ''}`,
    {
      x: 0.65,
      y: 5.82,
      w: 8.5,
      h: 0.35,
      fontSize: 13,
      color: MUTED_TEXT,
      fontFace: 'Arial',
    }
  );

  // Bottom center tagline & bottom-right organization mark
  slide1.addText('LEAN OPERATIONAL EXCELLENCE', {
    x: 4.5,
    y: 6.75,
    w: 4.3,
    h: 0.32,
    fontSize: 10,
    bold: true,
    color: CORP_NAVY,
    align: 'center',
    fontFace: 'Arial',
  });

  slide1.addShape('rect', {
    x: 10.45,
    y: 6.62,
    w: 0.16,
    h: 0.45,
    fill: { color: CORP_BLUE },
    line: { color: CORP_BLUE },
  });
  slide1.addText(orgName.toUpperCase(), {
    x: 10.7,
    y: 6.65,
    w: 2.3,
    h: 0.4,
    fontSize: 14,
    bold: true,
    color: DARK_TEXT,
    fontFace: 'Arial',
  });

  // ============================================================================
  // SLIDE 2: CONTENT / DMAIC AGENDA
  // ============================================================================
  const slide2 = pptx.addSlide();
  slide2.background = { color: 'FFFFFF' };
  addSlideHeaderAndFooter(slide2, shortHeader, orgName, 2);

  slide2.addText('Content', {
    x: 0.45,
    y: 0.72,
    w: 6.0,
    h: 0.55,
    fontSize: 24,
    bold: true,
    color: DARK_TEXT,
    fontFace: 'Arial',
  });

  // Top & bottom thin agenda rules
  slide2.addShape('line', {
    x: 0.6,
    y: 1.55,
    w: 7.4,
    h: 0,
    line: { color: DARK_TEXT, width: 1.0 },
  });

  const agendaItems = [
    'Project Basics',
    'Define',
    'Measure',
    'Analyze',
    'Improve',
    'Control',
    'Savings summary',
    'DMAIC summary',
  ];

  agendaItems.forEach((item, idx) => {
    slide2.addText(item, {
      x: 0.95,
      y: 1.72 + idx * 0.48,
      w: 6.5,
      h: 0.38,
      fontSize: 16,
      color: DARK_TEXT,
      fontFace: 'Arial',
    });
  });

  slide2.addShape('line', {
    x: 0.6,
    y: 5.72,
    w: 7.4,
    h: 0,
    line: { color: DARK_TEXT, width: 1.0 },
  });

  // Right DMAIC Wheel image
  slide2.addImage({
    data: dmaicWheelPng,
    x: 8.65,
    y: 1.48,
    w: 3.7,
    h: 3.7,
  });

  // ============================================================================
  // SLIDE 3: PROJECT DETAILS & CFT TEAM FORMATION
  // ============================================================================
  const slide3 = pptx.addSlide();
  slide3.background = { color: 'FFFFFF' };
  addSlideHeaderAndFooter(slide3, shortHeader, orgName, 3);

  slide3.addText(
    charter.workshopTitle || `VSM workshop : ${orgName} ${charter.workshopDate || ''}`,
    {
      x: 0.45,
      y: 0.65,
      w: 12.2,
      h: 0.5,
      fontSize: 22,
      bold: true,
      color: DARK_TEXT,
      fontFace: 'Arial',
    }
  );

  // Format CFT team lines cleanly matching "Department - Member Name(s)"
  const cftLines = charter.cftTeam
    .map((m) => {
      const dept = (m.department || 'Function').padEnd(14, ' ');
      const names = m.memberNames?.trim() || 'TBD';
      return `${dept} - ${names}`;
    })
    .join('\n');

  const tableRows: PptxGenJS.TableRow[] = [
    [
      {
        text: 'Project Details',
        options: {
          colspan: 2,
          fill: { color: CORP_NAVY },
          color: 'FFFFFF',
          bold: true,
          fontSize: 13,
          align: 'center',
          valign: 'middle',
        },
      },
    ],
    [
      {
        text: 'Project Description',
        options: { fill: { color: ROW_DARK }, bold: false, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
      {
        text: charter.projectDescription || '-',
        options: { fill: { color: ROW_DARK }, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
    ],
    [
      {
        text: 'Problem Statement',
        options: { fill: { color: ROW_LIGHT }, bold: false, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
      {
        text: charter.problemStatement || '-',
        options: { fill: { color: ROW_LIGHT }, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
    ],
    [
      {
        text: 'Process Owner',
        options: { fill: { color: ROW_DARK }, bold: false, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
      {
        text: charter.processOwner || '-',
        options: { fill: { color: ROW_DARK }, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
    ],
    [
      {
        text: 'Expected Business Results',
        options: { fill: { color: ROW_LIGHT }, bold: false, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
      {
        text: charter.expectedBusinessResults || '-',
        options: { fill: { color: ROW_LIGHT }, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
    ],
    [
      {
        text: 'Team (CFT)',
        options: { fill: { color: ROW_DARK }, bold: false, fontSize: 12, color: DARK_TEXT, valign: 'top' },
      },
      {
        text: cftLines || 'No CFT members assigned',
        options: {
          fill: { color: ROW_DARK },
          fontSize: 11.5,
          fontFace: 'Consolas',
          color: DARK_TEXT,
          valign: 'top',
        },
      },
    ],
  ];

  slide3.addTable(tableRows, {
    x: 0.45,
    y: 1.25,
    w: 12.43,
    colW: [2.7, 9.73],
    border: { type: 'solid', color: 'FFFFFF', pt: 1 },
    margin: [0.08, 0.12, 0.08, 0.12],
    rowH: [0.42, 0.72, 0.52, 0.48, 0.95, 2.25],
  });

  // ============================================================================
  // SLIDE 4: VSM CURRENT STATE (DOCK-TO-DOCK)
  // ============================================================================
  const slide4 = pptx.addSlide();
  slide4.background = { color: 'FFFFFF' };
  addSlideHeaderAndFooter(slide4, shortHeader, orgName, 4);

  slide4.addText(`VSM Current State ${currentMap.title} ( Dock-to-Dock)`, {
    x: 0.45,
    y: 0.58,
    w: 12.2,
    h: 0.48,
    fontSize: 21,
    bold: true,
    color: DARK_TEXT,
    fontFace: 'Arial',
  });

  addDockToDockKpiBlock(slide4, currentMap);

  slide4.addImage({
    data: currentDiagramPng,
    x: 0.35,
    y: 2.55,
    w: 12.63,
    h: 4.32,
  });

  // ============================================================================
  // SLIDE 5: VSM FUTURE STATE (DOCK-TO-DOCK)
  // ============================================================================
  const slide5 = pptx.addSlide();
  slide5.background = { color: 'FFFFFF' };
  addSlideHeaderAndFooter(slide5, shortHeader, orgName, 5);

  const hasValidFuture = Boolean(
    futureMap &&
      futureMap.id !== currentMap.id &&
      futureMap.stateType === 'future' &&
      futureDiagramPng
  );

  slide5.addText(
    `VSM Future State ${hasValidFuture && futureMap ? futureMap.title : currentMap.title} ( Dock-to-Dock)`,
    {
      x: 0.45,
      y: 0.58,
      w: 12.2,
      h: 0.48,
      fontSize: 21,
      bold: true,
      color: DARK_TEXT,
      fontFace: 'Arial',
    }
  );

  if (hasValidFuture && futureMap && futureDiagramPng) {
    addDockToDockKpiBlock(slide5, futureMap);

    slide5.addImage({
      data: futureDiagramPng,
      x: 0.35,
      y: 2.55,
      w: 12.63,
      h: 4.32,
    });
  } else {
    slide5.addShape('roundRect', {
      x: 2.4,
      y: 2.35,
      w: 8.53,
      h: 2.8,
      fill: { color: 'F8FAFC' },
      line: { color: 'CBD5E1', width: 1.5, dashType: 'dash' },
    });
    slide5.addText('Future state not available', {
      x: 2.6,
      y: 2.85,
      w: 8.13,
      h: 0.55,
      fontSize: 22,
      bold: true,
      color: DARK_TEXT,
      align: 'center',
      fontFace: 'Arial',
    });
    slide5.addText(
      `${currentMap.trackingNumber ? `Tracking #${currentMap.trackingNumber} — ` : ''}${currentMap.title}\n\nA linked Future State VSM has not yet been built for this project. Create or upload it from the Projects list.`,
      {
        x: 2.9,
        y: 3.5,
        w: 7.53,
        h: 1.3,
        fontSize: 12.5,
        color: MUTED_TEXT,
        align: 'center',
        fontFace: 'Arial',
      }
    );
  }

  // ============================================================================
  // OPTIONAL SLIDE 6: KAIZEN ACTION PLAN & SAVINGS SUMMARY
  // ============================================================================
  let nextSlideNum = 6;
  if (includeSavingsSlide) {
    const slide6 = pptx.addSlide();
    slide6.background = { color: 'FFFFFF' };
    addSlideHeaderAndFooter(slide6, shortHeader, orgName, nextSlideNum);
    nextSlideNum += 1;

    slide6.addText('Kaizen Action Plan & Savings Summary (Improve / Control)', {
      x: 0.45,
      y: 0.62,
      w: 12.2,
      h: 0.48,
      fontSize: 21,
      bold: true,
      color: DARK_TEXT,
      fontFace: 'Arial',
    });

    const currentKpisForSavings = calculatePresentationKpis(currentMap);
    const comparison =
      hasValidFuture && futureMap ? compareVsmStates(currentMap, futureMap) : null;
    const allKaizens = [
      ...currentMap.kaizenBursts,
      ...(hasValidFuture && futureMap
        ? futureMap.kaizenBursts.filter(
            (fk) => !currentMap.kaizenBursts.some((ck) => ck.id === fk.id)
          )
        : []),
    ];

    const kpiCards = [
      {
        title: 'Lead Time Reduction',
        value: comparison
          ? `${comparison.deltas.leadTimeDaysReduction >= 0 ? '-' : '+'}${Math.abs(comparison.deltas.leadTimeDaysReduction)} days`
          : 'Not available',
        sub: comparison
          ? `${comparison.current.leadTimeDays}d → ${comparison.future.leadTimeDays}d (${comparison.deltas.leadTimeReductionPercent}%)`
          : `Future state not available (Current: ${currentKpisForSavings.leadTimeDays}d)`,
      },
      {
        title: 'WIP Inventory Reduction',
        value: comparison
          ? `${comparison.deltas.wipUnitsReduction.toLocaleString()} pcs`
          : 'Not available',
        sub: comparison
          ? `${comparison.current.totalWipUnits.toLocaleString()} → ${comparison.future.totalWipUnits.toLocaleString()} (${comparison.deltas.wipReductionPercent}%)`
          : 'Future state not available',
      },
      {
        title: 'Flow Efficiency (PCE)',
        value: comparison ? `${comparison.future.flowEfficiencyPercent}%` : 'Not available',
        sub: comparison
          ? `Gain: +${comparison.deltas.flowEfficiencyGainPercent}% vs Current (${comparison.current.flowEfficiencyPercent}%)`
          : 'Future state not available',
      },
      {
        title: 'Kaizen Events Tracked',
        value: String(allKaizens.length),
        sub: `${allKaizens.filter((k) => k.status === 'implemented').length} Implemented · ${allKaizens.filter((k) => k.status !== 'implemented').length} Active`,
      },
    ];

    kpiCards.forEach((card, idx) => {
      const cx = 0.45 + idx * 3.16;
      slide6.addShape('roundRect', {
        x: cx,
        y: 1.25,
        w: 2.95,
        h: 1.05,
        fill: { color: 'F8FAFC' },
        line: { color: 'CBD5E1', width: 1 },
      });
      slide6.addText(card.title.toUpperCase(), {
        x: cx + 0.14,
        y: 1.34,
        w: 2.7,
        h: 0.22,
        fontSize: 8.5,
        bold: true,
        color: MUTED_TEXT,
        fontFace: 'Arial',
      });
      slide6.addText(card.value, {
        x: cx + 0.14,
        y: 1.56,
        w: 2.7,
        h: 0.36,
        fontSize: 18,
        bold: true,
        color: CORP_NAVY,
        fontFace: 'Arial',
      });
      slide6.addText(card.sub, {
        x: cx + 0.14,
        y: 1.96,
        w: 2.7,
        h: 0.24,
        fontSize: 8.5,
        color: MUTED_TEXT,
        fontFace: 'Arial',
      });
    });

    const kaizenList = allKaizens.slice(0, 8);
    const kRows: PptxGenJS.TableRow[] = [
      [
        { text: '#', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10, align: 'center' } },
        { text: 'Station / Node', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10 } },
        { text: 'Kaizen Improvement', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10 } },
        { text: 'Waste', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10 } },
        { text: 'Owner', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10 } },
        { text: 'Expected Gain', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10 } },
        { text: 'Status', options: { fill: { color: CORP_NAVY }, color: 'FFFFFF', bold: true, fontSize: 10 } },
      ],
    ];

    if (kaizenList.length === 0) {
      kRows.push([
        {
          text: 'No Kaizen events recorded yet. Add Kaizen bursts from the Canvas or Kaizen Board.',
          options: { colspan: 7, fill: { color: ROW_LIGHT }, fontSize: 10, color: MUTED_TEXT, align: 'center' },
        },
      ]);
    } else {
      kaizenList.forEach((k, idx) => {
        const bg = idx % 2 === 0 ? ROW_LIGHT : 'FFFFFF';
        kRows.push([
          { text: String(idx + 1), options: { fill: { color: bg }, fontSize: 9.5, align: 'center' } },
          { text: k.nodeName || '-', options: { fill: { color: bg }, fontSize: 9.5, bold: true } },
          { text: k.title || '-', options: { fill: { color: bg }, fontSize: 9.5 } },
          { text: k.wasteCategory || '-', options: { fill: { color: bg }, fontSize: 9.5 } },
          { text: k.owner || '-', options: { fill: { color: bg }, fontSize: 9.5 } },
          { text: k.expectedGain || '-', options: { fill: { color: bg }, fontSize: 9.5 } },
          { text: k.status.toUpperCase(), options: { fill: { color: bg }, fontSize: 9, bold: true } },
        ]);
      });
    }

    slide6.addTable(kRows, {
      x: 0.45,
      y: 2.52,
      w: 12.43,
      colW: [0.45, 1.85, 3.05, 1.35, 1.55, 2.98, 1.2],
      border: { type: 'solid', color: 'CBD5E1', pt: 0.5 },
      margin: [0.06, 0.08, 0.06, 0.08],
    });
  }

  // ============================================================================
  // FINAL SLIDE: DISCLAIMER
  // ============================================================================
  const slideLast = pptx.addSlide();
  slideLast.background = { color: 'FFFFFF' };
  addSlideHeaderAndFooter(
    slideLast,
    `${shortHeader} | ${new Date().toLocaleDateString()}`,
    orgName,
    nextSlideNum
  );

  slideLast.addText('Disclaimer', {
    x: 0.45,
    y: 1.05,
    w: 10.0,
    h: 0.55,
    fontSize: 24,
    bold: true,
    color: DARK_TEXT,
    fontFace: 'Arial',
  });

  slideLast.addText(
    'The contents of this document are to be considered confidential information, and may not be published, reproduced, copied, or disclosed to any unauthorized person.',
    {
      x: 0.45,
      y: 1.8,
      w: 12.0,
      h: 0.85,
      fontSize: 16,
      color: DARK_TEXT,
      fontFace: 'Arial',
      lineSpacingMultiple: 1.25,
    }
  );

  slideLast.addText(
    `${orgName} does not guarantee the accuracy or completeness of the information contained in this document, nor of that contained in any other document provided at any other time. While this information has been prepared in good faith, no representation or warranty, express or implied, is or will be made, and no responsibility or liability is or will be accepted.`,
    {
      x: 0.45,
      y: 2.75,
      w: 12.0,
      h: 1.5,
      fontSize: 16,
      color: DARK_TEXT,
      fontFace: 'Arial',
      lineSpacingMultiple: 1.25,
    }
  );

  const safeFileName = currentMap.title
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);

  await pptx.writeFile({ fileName: `${safeFileName || 'VSM'}_Presentation.pptx` });
}
