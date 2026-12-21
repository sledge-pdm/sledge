import {
  decodeLegacyProjectObject,
  decodeProjectBytes,
  type LegacyProjectBase,
  type LoadedSledgeProject,
  type SaveAssemblyPhase,
} from '@sledge-pdm/engine';
import { clearAllRenderOverlays, project } from '~/engine';
import { getCurrentVersion } from '~/utils/VersionUtils';
import { setInteractStore, setIOStore } from './EditorStores';

export const normalizeLayerSelection = (selected: unknown): Set<string> => {
  if (selected instanceof Set) {
    return new Set(Array.from(selected).filter((id): id is string => typeof id === 'string'));
  }

  if (Array.isArray(selected)) {
    return new Set(selected.filter((id): id is string => typeof id === 'string'));
  }

  return new Set<string>();
};

export function applyLoadedProjectToRuntime(loaded: LoadedSledgeProject): void {
  clearAllRenderOverlays();
  project.io.load(loaded);
  if (loaded.legacyHints?.preserveAspectRatio !== undefined) {
    setInteractStore('imagePreserveAspectRatio', loaded.legacyHints.preserveAspectRatio);
  }
  setIOStore('loadProjectVersion', {
    sledge: loaded.document.metadata.sledgeVersion || '',
    project: loaded.sourceVersion,
  });
}

export async function initRuntimeProjectFromBytes(bytes: Uint8Array): Promise<LoadedSledgeProject> {
  const loaded = await decodeProjectBytes(bytes);
  applyLoadedProjectToRuntime(loaded);
  return loaded;
}

export async function initRuntimeProject(input: LegacyProjectBase | Uint8Array | LoadedSledgeProject): Promise<LoadedSledgeProject> {
  if (input instanceof Uint8Array) {
    return initRuntimeProjectFromBytes(input);
  }
  if ('sourceVersion' in input && 'document' in input && 'chunks' in input) {
    applyLoadedProjectToRuntime(input as LoadedSledgeProject);
    return input as LoadedSledgeProject;
  }
  const loaded = await decodeLegacyProjectObject(input as LegacyProjectBase);
  applyLoadedProjectToRuntime(loaded);
  return loaded;
}

export type ProjectAssemblyPhase = SaveAssemblyPhase;

export interface GetProjectFromRuntimeOptions {
  includeSnapshots?: boolean;
  signal?: AbortSignal;
  onProgress?: (phase: ProjectAssemblyPhase, done: number, total: number) => void;
}

export async function exportRuntimeProjectV3Bytes(options?: GetProjectFromRuntimeOptions): Promise<Uint8Array> {
  const sledgeVersion = await getCurrentVersion();
  return project.io.exportV3Bytes({
    sledgeVersion,
    includeSnapshots: options?.includeSnapshots,
    signal: options?.signal,
    onProgress: options?.onProgress,
  });
}
