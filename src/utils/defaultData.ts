import type { ValueStreamMap } from '../types/vsm.ts';

/**
 * Clean slate: no dummy or pre-seeded Value Stream Maps.
 * Users create or upload their own projects, persisted to Excel/VSM_Database.xlsx.
 */
export const INITIAL_MAPS: ValueStreamMap[] = [];
