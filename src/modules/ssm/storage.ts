/**
 * Local Storage persistence for Universal Service Stream Mapping (Service SSM) projects.
 * Coexists cleanly alongside Product VSM storage without modifying Product VSM keys.
 */

import { SsmProject } from '../../types/ssm';
import { createSsmProjectFromPreset } from './presets';
import { createBatch20DummyServiceVsms } from '../../data/dummyServiceVsms';

const SSM_STORAGE_KEY = 'vsm_studio_ssm_projects_v1';
const SSM_DUMMY20_SEEDED_KEY = 'vsm_studio_ssm_dummy20_seeded_v1';

export function getStoredSsmProjects(): SsmProject[] {
  try {
    const raw = localStorage.getItem(SSM_STORAGE_KEY);
    if (!raw) {
      const p2pSeed = createSsmProjectFromPreset('procurement_p2p', []);
      const dummy20 = createBatch20DummyServiceVsms();
      const combined = [p2pSeed, ...dummy20];
      localStorage.setItem(SSM_STORAGE_KEY, JSON.stringify(combined));
      localStorage.setItem(SSM_DUMMY20_SEEDED_KEY, '1');
      return combined;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    let projects: SsmProject[] = parsed
      .filter((p) => p && typeof p.id === 'string' && p.currentState)
      .map((p) => ({
        ...p,
        projectType: 'service_ssm' as const,
      }));

    if (!localStorage.getItem(SSM_DUMMY20_SEEDED_KEY)) {
      const existingIds = new Set(projects.map((p) => p.id));
      const dummy20 = createBatch20DummyServiceVsms().filter((d) => !existingIds.has(d.id));
      if (dummy20.length > 0) {
        projects = [...projects, ...dummy20];
        localStorage.setItem(SSM_STORAGE_KEY, JSON.stringify(projects));
      }
      localStorage.setItem(SSM_DUMMY20_SEEDED_KEY, '1');
    }

    return projects;
  } catch (err) {
    console.error('Failed to load Service SSM projects from localStorage:', err);
    return [];
  }
}

export async function fetchSsmProjectsFromServer(): Promise<SsmProject[] | null> {
  try {
    const res = await fetch('/api/ssm-db', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.success && Array.isArray(data.projects)) {
      return data.projects
        .filter((p: SsmProject) => p && typeof p.id === 'string' && p.currentState)
        .map((p: SsmProject) => ({ ...p, projectType: 'service_ssm' as const }));
    }
    return null;
  } catch {
    return null;
  }
}

export function persistSsmProjectsToServer(projects: SsmProject[]): void {
  try {
    if (typeof fetch === 'undefined') return;
    fetch('/api/ssm-db', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projects }),
    }).catch(() => {
      // Offline / standalone fallback
    });
  } catch {
    // ignore
  }
}

export function saveStoredSsmProjects(projects: SsmProject[], syncServer = true): void {
  try {
    localStorage.setItem(SSM_STORAGE_KEY, JSON.stringify(projects));
  } catch (err) {
    console.error('Failed to save Service SSM projects to localStorage:', err);
  }
  if (syncServer) {
    persistSsmProjectsToServer(projects);
  }
}

export function upsertSsmProject(project: SsmProject): SsmProject[] {
  const existing = getStoredSsmProjects();
  const idx = existing.findIndex((p) => p.id === project.id);
  const nextProject: SsmProject = {
    ...project,
    projectType: 'service_ssm',
    title: project.currentState.profile.ssmTitle || project.title,
    organization: project.currentState.profile.organization || project.organization,
    serviceFamily: project.currentState.profile.serviceFamily || project.serviceFamily,
    updatedAt: new Date().toISOString(),
    version: (project.version || 1) + 1,
  };
  const updated =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? nextProject : p))
      : [nextProject, ...existing];
  saveStoredSsmProjects(updated);
  return updated;
}

export function deleteSsmProject(id: string): SsmProject[] {
  const updated = getStoredSsmProjects().filter((p) => p.id !== id);
  saveStoredSsmProjects(updated);
  return updated;
}
