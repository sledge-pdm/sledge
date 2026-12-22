import type { ImageItem } from '@sledge-pdm/engine';
import { runExclusive } from '~/features/busy';
import { IMPORTABLE_FILE_EXTENSIONS } from '~/features/io/Extensions';
import { logUserInfo, logUserWarn } from '~/features/log/service';
import { settleAll } from '~/utils/Async';
import { exportDir } from '~/utils/FileUtils';
import { dialog } from '~/utils/platform';
import { insertImage } from './actions';
import { createImagePayloadFromFile, createImagePayloadFromLocalFile } from './service';

export async function openImageImportDialog(): Promise<string | string[] | undefined> {
  const origin = await exportDir();
  const file = await dialog.open({
    multiple: true,
    directory: false,
    defaultPath: origin,
    filters: [
      {
        name: 'image files',
        extensions: [...IMPORTABLE_FILE_EXTENSIONS],
      },
    ],
  });

  if (!file) {
    logUserWarn('file not selected.', { label: 'ImageImport' });
    return undefined;
  }
  return file;
}

async function importLocalImagePaths(paths: string[], forceFit?: boolean): Promise<ImageItem[]> {
  const added: ImageItem[] = [];
  await settleAll(
    paths.map(async (p) => {
      const payload = await createImagePayloadFromLocalFile(p, forceFit);
      added.push(insertImage(payload).item);
    })
  );
  if (paths.length === 1) {
    logUserInfo('Image added.');
  } else if (paths.length > 1) {
    logUserInfo(`Added ${paths.length} image(s).`);
  }
  return added;
}

export async function addImagesFromLocal(imagePaths: string | string[], forceFit?: boolean): Promise<ImageItem[]> {
  return (
    (await runExclusive('imageImport', async () => {
      const paths = Array.isArray(imagePaths) ? imagePaths : [imagePaths];
      return await importLocalImagePaths(paths, forceFit);
    })) ?? []
  );
}

export async function addImagesFromFiles(files: File[], forceFit?: boolean) {
  await runExclusive('imageImport', async () => {
    await settleAll(
      files.map(async (file) => {
        const payload = await createImagePayloadFromFile(file, forceFit);
        insertImage(payload);
      })
    );
    if (files.length > 0) {
      logUserInfo(`Added ${files.length} image(s).`);
    }
  });
}

export async function importImagesFromDialog(forceFit?: boolean) {
  await runExclusive(
    'imageImport',
    async (handle) => {
      const picked = await openImageImportDialog();
      if (picked === undefined) return;

      handle.presentDialog();

      const paths = Array.isArray(picked) ? picked : [picked];
      await importLocalImagePaths(paths, forceFit);
    },
    { deferDialog: true }
  );
}
