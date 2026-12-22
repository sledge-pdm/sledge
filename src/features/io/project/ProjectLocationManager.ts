import { setIOStore } from '~/stores/EditorStores';
import { FileLocation } from '~/types/FileLocation';
import { pathToFileLocation } from '~/utils/FileUtils';

export type ProjectOpenMode = 'project' | 'new_project' | 'image';

const emptyLocation: FileLocation = {
  name: undefined,
  path: undefined,
};

export function applyProjectLocation(location: FileLocation | undefined, openAs: ProjectOpenMode = 'project'): void {
  const resolved = location
    ? {
        name: location.name,
        path: location.path,
      }
    : emptyLocation;

  setIOStore('savedLocation', resolved);
  setIOStore('openAs', openAs);
}

export function applyProjectLocationFromPath(path: string, openAs: ProjectOpenMode = 'project'): FileLocation | undefined {
  const parsed = pathToFileLocation(path);
  if (!parsed) return undefined;
  applyProjectLocation(parsed, openAs);
  return parsed;
}

export function applyProjectLocationFromPathOrEmpty(path: string, openAs: ProjectOpenMode = 'project'): FileLocation | undefined {
  const parsed = applyProjectLocationFromPath(path, openAs);
  if (!parsed) applyProjectLocation(undefined, openAs);
  return parsed;
}
