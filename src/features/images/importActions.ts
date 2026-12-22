import { type RawPixelData } from '@sledge-pdm/engine';
import { runExclusive } from '~/features/busy';
import { openImageImportDialog } from '~/features/io/images/import';
import { logUserInfo } from '~/features/log/service';
import { settleAll } from '~/utils/Async';
import { insertImage } from './actions';
import { createImagePayloadFromFile, createImagePayloadFromLocalFile, createImagePayloadFromRawBuffer } from './service';

export async function addImagesFromLocal(imagePaths: string | string[], forceFit?: boolean) {
  await runExclusive('imageImport', async () => {
    if (Array.isArray(imagePaths)) {
      await settleAll(
        imagePaths.map(async (p) => {
          const payload = await createImagePayloadFromLocalFile(p, forceFit);
          insertImage(payload);
        })
      );
      if (imagePaths.length > 0) {
        logUserInfo(`Added ${imagePaths.length} image(s).`);
      }
    } else {
      const payload = await createImagePayloadFromLocalFile(imagePaths, forceFit);
      insertImage(payload);
      logUserInfo('Image added.');
    }
  });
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
      await settleAll(
        paths.map(async (p) => {
          const payload = await createImagePayloadFromLocalFile(p, forceFit);
          insertImage(payload);
        })
      );
      if (paths.length > 0) {
        logUserInfo(`Added ${paths.length} image(s).`);
      }
    },
    { deferDialog: true }
  );
}

export async function addImagesFromRawBuffer(rawBuffer: RawPixelData, width: number, height: number, forceFit?: boolean) {
  await runExclusive('imageImport', async () => {
    const payload = await createImagePayloadFromRawBuffer(rawBuffer, width, height, forceFit);
    insertImage(payload);
    logUserInfo('Image added.');
  });
}
