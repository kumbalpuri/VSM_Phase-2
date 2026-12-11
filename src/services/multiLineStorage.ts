import { MultiLineNetwork } from '../types/multiLine';
import { createDefaultMultiLineNetworks } from '../utils/multiLineDefaultData';

const STORAGE_KEY = 'vsm_studio_multiline_networks_v1';

export function loadMultiLineNetworksLocal(): MultiLineNetwork[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const defaults = createDefaultMultiLineNetworks();
      saveMultiLineNetworksLocal(defaults);
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as MultiLineNetwork[];
    }
    const defaults = createDefaultMultiLineNetworks();
    saveMultiLineNetworksLocal(defaults);
    return defaults;
  } catch {
    return createDefaultMultiLineNetworks();
  }
}

export function saveMultiLineNetworksLocal(networks: MultiLineNetwork[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(networks));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchMultiLineNetworksFromServer(): Promise<MultiLineNetwork[] | null> {
  try {
    const res = await fetch('/api/multiline-db', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && Array.isArray(data.networks) && data.networks.length > 0) {
      return data.networks as MultiLineNetwork[];
    }
    return null;
  } catch {
    return null;
  }
}

export async function persistMultiLineNetworksToServer(
  networks: MultiLineNetwork[]
): Promise<boolean> {
  try {
    const res = await fetch('/api/multiline-db', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ networks }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
