import { fs } from '~/utils/platform';

// make app config path (%APPDATA%/Roaming/com.innsbluck.sledge/) if not exists
export async function ensureAppConfigPath() {
  const baseDir = fs.BaseDirectory?.AppConfig;
  if (!baseDir) return;
  if (!(await fs.exists('', { baseDir }))) {
    await fs.mkdir('', { baseDir, recursive: true });
  }
}
