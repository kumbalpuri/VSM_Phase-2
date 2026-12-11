import { ValueStreamMap } from '../types/vsm';
import {
  ensureProjectTrackingNumbers,
  generateTrackingNumber,
} from '../utils/vsmMath';
import { createDummyProductVsms } from '../data/dummyProductVsms';
import { createBatch20DummyProductVsms } from '../data/dummyProductVsms20';

const STORAGE_KEY = 'vsm_studio_maps_v1';
const ACTIVE_MAP_ID_KEY = 'vsm_studio_active_id_v1';
const LEGACY_DUMMY_IDS = new Set([
  'vsm-dynamic-current',
  'vsm-dynamic-future',
  'vsm-aerotech-current',
  'vsm-aerotech-future',
  'vsm-aeroparts-current',
  'vsm-aeroparts-future',
]);

export function getStoredMaps(): ValueStreamMap[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = [...createDummyProductVsms(), ...createBatch20DummyProductVsms()];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const filtered = (parsed as ValueStreamMap[]).filter(
      (m) => m && typeof m.id === 'string' && !LEGACY_DUMMY_IDS.has(m.id)
    );
    const normalized = ensureProjectTrackingNumbers(filtered).map((m) =>
      m.projectType ? m : { ...m, projectType: 'product_vsm' as const }
    );
    if (
      filtered.length !== parsed.length ||
      normalized.some((m, idx) => m !== filtered[idx])
    ) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    }
    return normalized;
  } catch (err) {
    console.error('Failed to read maps from localStorage:', err);
    return [];
  }
}

export function saveStoredMaps(maps: ValueStreamMap[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(maps));
  } catch (err) {
    console.error('Failed to save maps to localStorage:', err);
  }
}

export function getActiveMapId(): string {
  try {
    const active = localStorage.getItem(ACTIVE_MAP_ID_KEY);
    if (active) return active;
  } catch {
    // fallback
  }
  return '';
}

export function setActiveMapId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_MAP_ID_KEY, id);
  } catch {
    // ignore
  }
}

export function saveSingleMap(map: ValueStreamMap): ValueStreamMap[] {
  const maps = getStoredMaps();
  const index = maps.findIndex((m) => m.id === map.id);
  const updatedMap: ValueStreamMap = {
    ...map,
    updatedAt: new Date().toISOString(),
    version: (map.version || 1) + 1,
  };

  let newMaps: ValueStreamMap[];
  if (index >= 0) {
    newMaps = [...maps];
    newMaps[index] = updatedMap;
  } else {
    newMaps = [updatedMap, ...maps];
  }

  saveStoredMaps(newMaps);
  return newMaps;
}

export function createNewMap(params: {
  title: string;
  organization: string;
  productFamily: string;
  author: string;
  stateType?: 'current';
}): ValueStreamMap {
  const existingMaps = getStoredMaps();
  const id = `vsm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();
  const trackingNumber = generateTrackingNumber(
    existingMaps
      .filter((m) => m.stateType === 'current')
      .map((m) => m.trackingNumber || '')
  );

  const newMap: ValueStreamMap = {
    id,
    projectType: 'product_vsm',
    trackingNumber,
    title: params.title || 'Untitled Value Stream',
    organization: params.organization || 'My Enterprise',
    productFamily: params.productFamily || 'Standard Product Line',
    author: params.author || 'Industrial Engineer',
    version: 1,
    stateType: 'current',
    createdAt: now,
    updatedAt: now,
    demand: {
      customerName: 'Customer / Market Demand',
      dailyDemandUnits: 100,
      shiftsPerDay: 1,
      hoursPerShift: 8,
      breaksCount: 2,
      breakMinutesEach: 15,
      shippingFrequency: 'Daily',
      shippingHoldingDays: 2.0,
      isCustomOrder: false,
    },
    supplier: {
      supplierName: 'Primary Material Vendor',
      procurementWaitingDays: 3.0,
      deliveryLeadTimeDays: 7.0,
      transportMode: 'truck',
      rawMaterialStockUnits: 500, // 5 days
      vendors: [
        {
          id: `v-${Date.now()}-1`,
          vendorName: 'Primary Material Vendor',
          materialSupplied: 'Core Raw Material A',
          procurementWaitingDays: 3.0,
          deliveryLeadTimeDays: 7.0,
          transportMode: 'truck',
        },
      ],
      rawMaterials: [
        {
          id: `rm-${Date.now()}-1`,
          materialName: 'Core Raw Material A',
          vendorName: 'Primary Material Vendor',
          stockUnits: 500,
          unitOfMeasure: 'pcs',
        },
      ],
    },
    informationFlow: {
      controlDepartment: 'Production Control',
      orderReceptionChannel: 'Electronic EDI/Web',
      hasDatabaseStorage: true,
      createBuyingList: true,
      preliminaryScheduleDays: 3,
      weeklySchedule: true,
      scheduleDistribution: 'Floor Supervisors',
      scheduleFrequency: 'Weekly',
    },
    processes: [
      {
        id: `proc-${Date.now()}-1`,
        order: 1,
        name: 'Initial Processing',
        type: 'dedicated',
        cycleTimeSeconds: 120,
        changeoverSeconds: 60,
        uptimePercent: 95,
        qualityPercent: 98,
        operatorsCount: 1,
      },
      {
        id: `proc-${Date.now()}-2`,
        order: 2,
        name: 'Secondary Finishing',
        type: 'dedicated',
        cycleTimeSeconds: 150,
        changeoverSeconds: 45,
        uptimePercent: 98,
        qualityPercent: 99,
        operatorsCount: 1,
      },
      {
        id: `proc-${Date.now()}-3`,
        order: 3,
        name: 'Inspection & Packaging',
        type: 'dedicated',
        cycleTimeSeconds: 90,
        changeoverSeconds: 15,
        uptimePercent: 99,
        qualityPercent: 100,
        operatorsCount: 1,
      },
    ],
    buffers: [
      {
        id: `buf-${Date.now()}-1`,
        afterProcessId: `proc-${Date.now()}-1`,
        wipQuantity: 200,
        calculatedDays: 2.0,
        flowType: 'push',
      },
      {
        id: `buf-${Date.now()}-2`,
        afterProcessId: `proc-${Date.now()}-2`,
        wipQuantity: 150,
        calculatedDays: 1.5,
        flowType: 'push',
      },
    ],
    kaizenBursts: [],
    projectCharter: {
      workshopTitle: `VSM workshop : ${params.organization || 'My Enterprise'} ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`,
      workshopDate: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      projectDescription: `Conduct dock-to-dock value stream mapping for ${params.productFamily || params.title} to understand the current state and identify Lean improvement opportunities.`,
      problemStatement: `Improve flow efficiency, eliminate bottlenecks, and enhance First Pass Yield (FPY) for ${params.productFamily || params.title}.`,
      processOwner: params.author || 'Process Owner',
      expectedBusinessResults:
        'Understand the current situation & identify potential for improvements. Reduce waste within the process, i.e. overproduction, waiting time, transport, over-processing, inventory, rework, and unnecessary movement.',
      disclaimerOrg: params.organization || 'My Enterprise',
      cftTeam: [
        { id: `cft-${Date.now()}-1`, department: 'Logistic', memberNames: '', role: 'Core Member' },
        { id: `cft-${Date.now()}-2`, department: 'BE', memberNames: '', role: 'Facilitator' },
        { id: `cft-${Date.now()}-3`, department: 'Production', memberNames: params.author || '', role: 'Process Owner' },
        { id: `cft-${Date.now()}-4`, department: 'IE', memberNames: '', role: 'Core Member' },
        { id: `cft-${Date.now()}-5`, department: 'QA', memberNames: '', role: 'Core Member' },
        { id: `cft-${Date.now()}-6`, department: 'Maint', memberNames: '', role: 'Core Member' },
      ],
    },
    notes: 'Custom Value Stream Map initialized.',
  };

  const maps = [newMap, ...getStoredMaps()];
  saveStoredMaps(maps);
  setActiveMapId(id);
  return newMap;
}

export function cloneToFutureState(sourceMap: ValueStreamMap): ValueStreamMap {
  const id = `vsm-future-${Date.now()}`;
  const now = new Date().toISOString();

  const scaledVendors = sourceMap.supplier.vendors?.map((v) => ({
    ...v,
    procurementWaitingDays: 0,
    deliveryLeadTimeDays: Math.max(0, Math.round(v.deliveryLeadTimeDays * 0.2)),
  }));

  const scaledRawMaterials = sourceMap.supplier.rawMaterials?.map((rm) => ({
    ...rm,
    stockUnits: Math.max(10, Math.round(rm.stockUnits * 0.5)),
  }));

  const clonedBase: ValueStreamMap = JSON.parse(JSON.stringify(sourceMap));
  delete clonedBase.trackingNumber;

  const futureMap: ValueStreamMap = {
    ...clonedBase,
    id,
    trackingNumber: undefined,
    title: `${sourceMap.title} - Future State`,
    stateType: 'future',
    parentMapId: sourceMap.id,
    version: 1,
    createdAt: now,
    updatedAt: now,
    supplier: {
      ...sourceMap.supplier,
      procurementWaitingDays: 0,
      deliveryLeadTimeDays: Math.max(0, Math.round(sourceMap.supplier.deliveryLeadTimeDays * 0.2)),
      rawMaterialStockUnits: Math.max(10, Math.round(sourceMap.supplier.rawMaterialStockUnits * 0.5)),
      vendors: scaledVendors,
      rawMaterials: scaledRawMaterials,
    },
    demand: {
      ...sourceMap.demand,
      shippingHoldingDays: Math.max(1, Math.round(sourceMap.demand.shippingHoldingDays * 0.5)),
    },
    buffers: sourceMap.buffers.map((b) => ({
      ...b,
      id: `buf-fut-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      flowType: 'pull_kanban',
      wipQuantity: Math.max(2, Math.round((b.wipQuantity || 10) * 0.1)),
      kanbanCardsCount: 4,
    })),
    kaizenBursts: sourceMap.kaizenBursts.map((k) => ({
      ...k,
      status: 'in-progress',
    })),
    notes: `Derived Future State strictly linked to "${sourceMap.title}"${sourceMap.trackingNumber ? ` [${sourceMap.trackingNumber}]` : ''}. Continuous flow, pull loops, and SMED optimizations applied.`,
  };

  // Enforce strict 1-to-1: replace any previously linked Future State for this Current State
  const existingMaps = getStoredMaps().filter(
    (m) => !(m.stateType === 'future' && m.parentMapId === sourceMap.id)
  );
  const maps = [futureMap, ...existingMaps];
  saveStoredMaps(maps);
  setActiveMapId(id);
  return futureMap;
}

/**
 * Strictly links an uploaded Excel Future State workbook to a specific Current State project.
 * Never generates a tracking number for the Future State and replaces any prior Future State for that parent.
 */
export function attachUploadedFutureState(
  sourceMap: ValueStreamMap,
  uploadedMap: ValueStreamMap
): ValueStreamMap {
  const id = `vsm-fut-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
  const now = new Date().toISOString();

  const clonedUpload: ValueStreamMap = JSON.parse(JSON.stringify(uploadedMap));
  delete clonedUpload.trackingNumber;

  const isGenericTemplateTitle =
    !clonedUpload.title ||
    clonedUpload.title === 'New Value Stream Project (Current State)' ||
    clonedUpload.title === 'Sample Assembly Line (Current State)' ||
    clonedUpload.title === 'Value Stream 1';

  const futureMap: ValueStreamMap = {
    ...clonedUpload,
    id,
    trackingNumber: undefined,
    title: isGenericTemplateTitle
      ? `${sourceMap.title} - Future State`
      : clonedUpload.title,
    organization:
      clonedUpload.organization && clonedUpload.organization !== 'Plant A - Operations'
        ? clonedUpload.organization
        : sourceMap.organization,
    productFamily:
      clonedUpload.productFamily &&
      clonedUpload.productFamily !== 'Standard Product Family' &&
      clonedUpload.productFamily !== 'Standard Widget Series'
        ? clonedUpload.productFamily
        : sourceMap.productFamily,
    stateType: 'future',
    parentMapId: sourceMap.id,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  const existingMaps = getStoredMaps().filter(
    (m) => !(m.stateType === 'future' && m.parentMapId === sourceMap.id)
  );
  const maps = [futureMap, ...existingMaps];
  saveStoredMaps(maps);
  setActiveMapId(id);
  return futureMap;
}

export function deleteMap(id: string): ValueStreamMap[] {
  const currentStored = getStoredMaps();
  const target = currentStored.find((m) => m.id === id);

  // If deleting a Current State project, also remove its strictly linked Future State so no orphan remains
  const maps = currentStored.filter((m) => {
    if (m.id === id) return false;
    if (target?.stateType === 'current' && m.stateType === 'future' && m.parentMapId === id) {
      return false;
    }
    return true;
  });

  saveStoredMaps(maps);
  if (getActiveMapId() === id || !maps.some((m) => m.id === getActiveMapId())) {
    if (target?.stateType === 'future' && target.parentMapId && maps.some((m) => m.id === target.parentMapId)) {
      setActiveMapId(target.parentMapId);
    } else {
      setActiveMapId(maps.length > 0 ? maps[0].id : '');
    }
  }
  return maps;
}

export function exportMapsToJson(): string {
  return JSON.stringify(getStoredMaps(), null, 2);
}

export function importMapsFromJson(jsonStr: string): { success: boolean; count: number; error?: string } {
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return { success: false, count: 0, error: 'JSON does not contain a valid array of Value Stream Maps.' };
    }
    // Simple schema validation
    const valid = parsed.filter((m) => m.id && m.title && m.processes && m.demand);
    if (valid.length === 0) {
      return { success: false, count: 0, error: 'No maps met the expected VSM schema structure.' };
    }
    const currentMaps = getStoredMaps();
    const existingIds = new Set(currentMaps.map((m) => m.id));
    const merged = [...currentMaps];

    valid.forEach((m) => {
      if (existingIds.has(m.id)) {
        const idx = merged.findIndex((x) => x.id === m.id);
        merged[idx] = m;
      } else {
        merged.push(m);
      }
    });

    saveStoredMaps(merged);
    return { success: true, count: valid.length };
  } catch (err: unknown) {
    return { success: false, count: 0, error: (err as Error).message };
  }
}

export function resetToInitialDatasets(): ValueStreamMap[] {
  saveStoredMaps([]);
  setActiveMapId('');
  return [];
}
