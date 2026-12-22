import { saveGlobalSettings } from '~/features/io/config/save';
import { setGlobalConfig } from '~/stores/GlobalStores';
import { app } from '~/utils/platform';

export const getCurrentVersion = async (): Promise<string> => {
  return await app.getVersion();
};

export const addSkippedVersion = (version: string): void => {
  setGlobalConfig('general', 'skippedVersions', (prev: string[]) => {
    if (!prev.includes(version)) {
      return [...prev, version];
    }
    return prev;
  });
  saveGlobalSettings(true);
};
