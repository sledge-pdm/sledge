import { dataUrlToBytes } from '~/utils/DataUtils';
import { normalizeJoin } from '~/utils/FileUtils';
import { fs, path } from '~/utils/platform';

/** @description where project thumbnails are kept: one png per project file id. */
export const thumbnailDir = async () => normalizeJoin(await path.appDataDir(), 'thumbnails');

/** @description write a thumbnail png for `fileId`, creating the directory if it is not there yet. */
export async function saveThumbnailExternal(fileId: string, dataUrl: string): Promise<string> {
  const dir = await thumbnailDir();
  if (!(await fs.exists(dir))) {
    await fs.mkdir(dir, { recursive: true });
  }
  const filePath = normalizeJoin(dir, `${fileId}.png`);
  const bytes = dataUrlToBytes(dataUrl);
  await fs.writeFile(filePath, bytes);
  return filePath;
}
