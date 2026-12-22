import { BlendMode, hexWithSharpToRGBA, rgbaEqual, type RGBA } from '@sledge-pdm/engine';
import { DropdownOption } from '@sledge-pdm/ui';
import { project } from '~/engine';

export type BackgroundMode = 'transparent' | 'white' | 'black' | 'custom';

export const blendModeOptions: DropdownOption<BlendMode>[] = Object.entries(BlendMode).map(([label, value]) => ({
  value,
  label,
}));

export function rgbaToBackgroundMode(bg: RGBA): BackgroundMode {
  if (bg[3] === 0) return 'transparent';
  if (rgbaEqual(bg, [255, 255, 255, 255])) return 'white';
  if (rgbaEqual(bg, [0, 0, 0, 255])) return 'black';
  return 'custom';
}

export function backgroundModeToRgba(mode: BackgroundMode, customHex?: string): RGBA {
  switch (mode) {
    case 'transparent':
      return [0, 0, 0, 0];
    case 'white':
      return [255, 255, 255, 255];
    case 'black':
      return [0, 0, 0, 255];
    case 'custom':
      return customHex ? hexWithSharpToRGBA(customHex) : [255, 255, 255, 255];
  }
}

export function getNumberUniqueLayerName(baseName: string): string {
  const existingNames = project.layers.list.map((l) => l.name);
  const match = baseName.match(/^(.+?)\s+(\d+)$/);
  const baseNamePart = match ? match[1] : baseName;

  const pattern = new RegExp(`^${baseNamePart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(\\d+))?$`);
  const existingNumbers = existingNames
    .map((name) => {
      const nameMatch = name.match(pattern);
      if (!nameMatch) return null;
      return nameMatch[1] ? parseInt(nameMatch[1], 10) : 1;
    })
    .filter((num): num is number => num !== null)
    .sort((a, b) => a - b);

  let nextNumber = 1;
  for (const num of existingNumbers) {
    if (num === nextNumber) {
      nextNumber++;
    } else {
      break;
    }
  }

  return nextNumber === 1 ? baseNamePart : `${baseNamePart} ${nextNumber}`;
}
