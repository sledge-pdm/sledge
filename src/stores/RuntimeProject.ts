import { importLegacyProjectToV3, LoadedSledgeProject, loadSledgeProjectBytes, ProjectBase } from '@sledge-pdm/core';
import { projectSession, SaveAssemblyPhase } from '~/engine';
import { getCurrentVersion } from '~/utils/VersionUtils';
import { setIOStore } from './EditorStores';

export const normalizeLayerSelection = (selected: unknown): Set<string> => {
  if (selected instanceof Set) {
    return new Set(Array.from(selected).filter((id): id is string => typeof id === 'string'));
  }

  if (Array.isArray(selected)) {
    return new Set(selected.filter((id): id is string => typeof id === 'string'));
  }

  return new Set<string>();
};

/**
 * Load a decoded V3 (or legacy-imported V0/V1/V2) project into the runtime ProjectSession.
 */
export function applyLoadedProjectToRuntime(loaded: LoadedSledgeProject): void {
  projectSession.loadProject(loaded);
  setIOStore('loadProjectVersion', {
    sledge: loaded.data.metadata.sledgeVersion || undefined,
    project: loaded.sourceVersion,
  });
}

/**
 * Load raw .sledge file bytes (V3 binary container OR legacy V0/V1/V2 msgpackr) into runtime.
 * Decodes fully before mutating the active session so corrupt files leave the current project intact.
 */
export async function initRuntimeProjectFromBytes(bytes: Uint8Array): Promise<LoadedSledgeProject> {
  const loaded = await loadSledgeProjectBytes(bytes);
  applyLoadedProjectToRuntime(loaded);
  return loaded;
}

/**
 * Backward-compatible loader accepting an already-unpacked legacy ProjectBase object (V0/V1/V2)
 * or raw .sledge bytes.
 */
export async function initRuntimeProject(project: ProjectBase | Uint8Array | LoadedSledgeProject): Promise<LoadedSledgeProject> {
  if (project instanceof Uint8Array) {
    return initRuntimeProjectFromBytes(project);
  }
  if ('sourceVersion' in project && 'data' in project && 'chunks' in project) {
    applyLoadedProjectToRuntime(project as LoadedSledgeProject);
    return project as LoadedSledgeProject;
  }
  const loaded = await importLegacyProjectToV3(project);
  applyLoadedProjectToRuntime(loaded);
  return loaded;
}

/** @description the parts of assembling a project that take long enough to be worth reporting. */
export type ProjectAssemblyPhase = SaveAssemblyPhase;

export interface GetProjectFromRuntimeOptions {
  /** @description include named snapshots in export (default: true). */
  includeSnapshots?: boolean;
  /** @description abort the assembly. checked between chunks and before packing. */
  signal?: AbortSignal;
  /** @description progress within each phase. */
  onProgress?: (phase: ProjectAssemblyPhase, done: number, total: number) => void;
}

/**
 * Export the current runtime session as canonical .sledge V3 binary bytes.
 */
export async function exportRuntimeProjectV3Bytes(options?: GetProjectFromRuntimeOptions): Promise<Uint8Array> {
  const sledgeVersion = await getCurrentVersion();
  return projectSession.exportV3Bytes({
    sledgeVersion,
    includeSnapshots: options?.includeSnapshots,
    signal: options?.signal,
    onProgress: options?.onProgress,
  });
}
