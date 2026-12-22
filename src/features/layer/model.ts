import {
  BlendMode,
  blendModeToIndex,
  createEmptySurface,
  generateUuid,
  hexWithSharpToRGBA,
  rgbaEqual,
  type Layer,
  type RGBA,
} from '@sledge-pdm/engine';
import { DropdownOption } from '@sledge-pdm/ui';
import { projectStore } from '~/stores/RuntimeProjectStore';

export type BackgroundMode = 'transparent' | 'white' | 'black' | 'custom';

export const blendModeIds = {
  [BlendMode.normal]: 0,
  [BlendMode.multiply]: 1,
  [BlendMode.screen]: 2,
  [BlendMode.overlay]: 3,
  [BlendMode.softLight]: 4,
  [BlendMode.hardLight]: 5,
  [BlendMode.linearLight]: 6,
  [BlendMode.vividLight]: 7,
};

export const getBlendModeId = (mode: BlendMode): number => blendModeToIndex(mode);

export const blendModeOptions: DropdownOption<BlendMode>[] = Object.entries(BlendMode).map(([label, value]) => ({
  value,
  label,
}));

export function getBlendModeName(mode: BlendMode): string {
  return blendModeOptions.find((option) => option.value === mode)?.label || 'Unknown';
}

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

export type CreateLayerProps = {
  name: string;
  visible?: boolean;
  opacity?: number;
  blendMode?: BlendMode;
};

export const fallbackLayerProps: Required<CreateLayerProps> = {
  name: 'fb layer',
  visible: true,
  opacity: 1,
  blendMode: BlendMode.normal,
};

export const createLayer = (props: CreateLayerProps, checkUnique?: boolean): Layer => {
  const name = checkUnique ? getNumberUniqueLayerName(props.name) : props.name;
  return {
    id: generateUuid(),
    name,
    kind: 'raster',
    visible: props.visible ?? true,
    opacity: props.opacity ?? 1,
    blendMode: props.blendMode ?? BlendMode.normal,
    surface: createEmptySurface('rgba8'),
  };
};

export function getNumberUniqueLayerName(baseName: string): string {
  const existingNames = projectStore.layers.layers.map((l) => l.name);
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
