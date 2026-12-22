import { Size2D } from '@sledge-pdm/engine';
import { Consts } from '~/Consts';
import { project } from '~/engine';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { WindowPos } from '~/types/CoordinateTypes';
import { dialog } from '~/utils/platform';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

export function isValidCanvasSize(size: Size2D): boolean {
  if (size.width < Consts.minCanvasWidth || Consts.maxCanvasWidth < size.width) return false;
  if (size.height < Consts.minCanvasHeight || Consts.maxCanvasHeight < size.height) return false;

  const maxTextureSize = canvasRenderer?.getMaxTextureSize();
  if (maxTextureSize) {
    // WebGL制限の計算: 描画バッファは最大テクスチャサイズの1/8に制限される
    // 理論上限: sqrt(maxTextureSize² / 8) ≈ 5792 pixels per side (for 16384 max texture size)
    // 実際の制限: 理論上限 - 安全マージン ≈ 5759 pixels per side
    const theoreticalMaxSideLength = Math.sqrt((maxTextureSize * maxTextureSize) / 8);
    const safeSideLength = theoreticalMaxSideLength - Consts.webGLTextureSizeLimitMargin;
    const bufferSizeLimit = safeSideLength * safeSideLength * 4; // width * height * 4 bytes (RGBA)

    const requestedBufferSize = size.width * size.height * 4; // RGBA bytes

    if (requestedBufferSize > bufferSizeLimit) {
      const maxSidePixels = Math.floor(safeSideLength);
      dialog.message(
        `Canvas size exceeds WebGL drawing buffer limitations.

Requested: ${size.width}×${size.height} (${(requestedBufferSize / 1024 / 1024).toFixed(2)} MB)
Maximum: ${maxSidePixels}×${maxSidePixels} (${(bufferSizeLimit / 1024 / 1024).toFixed(2)} MB)

• Your GPU's MAX_TEXTURE_SIZE: ${maxTextureSize}`,
        {
          kind: 'warning',
          title: 'Canvas Size Limitation',
        }
      );
      return false;
    }
  }

  return true;
}

export function getMinZoom() {
  return interactStore.zoomMinFromInitial * interactStore.initialZoom;
}
export function getMaxZoom() {
  return interactStore.zoomMaxFromInitial * interactStore.initialZoom;
}
export function clipZoom(zoom: number) {
  return Math.max(getMinZoom(), Math.min(getMaxZoom(), zoom));
}

const referenceLengthRatio = 0.85;
const defaultReferenceLength = 800;
let lastMeasuredReferenceLength = defaultReferenceLength;
const referenceLength = () => {
  const sectionBetweenArea = document.getElementById('sections-between-area');
  if (!sectionBetweenArea) {
    return lastMeasuredReferenceLength * referenceLengthRatio;
  }

  const areaBound = sectionBetweenArea.getBoundingClientRect();
  const minSide = Math.min(areaBound.width, areaBound.height);

  if (minSide > 0) {
    lastMeasuredReferenceLength = minSide;
    return minSide * referenceLengthRatio;
  }

  const fallbackLength = Math.max(areaBound.width, areaBound.height, lastMeasuredReferenceLength, 1);
  lastMeasuredReferenceLength = fallbackLength;
  return fallbackLength * referenceLengthRatio;
};

export const getReferencedZoom = (length?: number) => {
  if (length === undefined) {
    const { width, height } = project.canvas.size;
    length = width > height ? width : height;
  }

  return referenceLength() / length;
};

export const fitCanvasInVisibleArea = (width?: number, height?: number) => {
  width = width ?? project.canvas.size.width;
  height = height ?? project.canvas.size.height;
  if (!width || !height) return;

  // the zoom reference (x1.00 and the zoom limits) comes from the unrotated canvas,
  // so it does not depend on the angle the view happens to be at when fitting.
  const longerLength = width > height ? width : height;
  const referencedZoom = getReferencedZoom(longerLength);
  if (!referencedZoom) return;

  // the zoom itself fits the canvas as it is shown. off the right angles its bounding box is larger than the canvas.
  const rad = (interactStore.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const shownWidth = width * cos + height * sin;
  const shownHeight = width * sin + height * cos;
  const shownLongerLength = shownWidth > shownHeight ? shownWidth : shownHeight;

  setInteractStore('initialZoom', referencedZoom);
  setZoom(getReferencedZoom(shownLongerLength));
  centeringCanvas();
};

// moves the canvas to the middle of the area between the side sections, leaving zoom and rotation alone.
// the view rotates around the canvas center, so the canvas stays centered at any rotation.
export const centeringCanvas = () => {
  const { width: canvasW, height: canvasH } = project.canvas.size;
  const sectionBetweenArea = document.getElementById('sections-between-area');
  if (!sectionBetweenArea) return;
  const areaBound = sectionBetweenArea.getBoundingClientRect();
  const zoom = interactStore.zoom;

  const sideSectionControlLeftEl = document.getElementById('side-section-control-leftSide');
  const bottomBarEl = document.getElementById('bottom-bar');
  setOffset({
    x: sideSectionControlLeftEl ? -sideSectionControlLeftEl.scrollWidth : 0,
    y: bottomBarEl ? bottomBarEl.scrollHeight : 0,
  });
  setInteractStore('offsetOrigin', {
    x: areaBound.x + areaBound.width / 2 - (canvasW * zoom) / 2,
    y: areaBound.height / 2 - (canvasH * zoom) / 2,
  });
};

export const setZoom = (zoom: number): boolean => {
  if (!Number.isFinite(zoom) || zoom <= 0) return false;
  zoom = clipZoom(zoom);
  if (zoom !== interactStore.zoom) {
    setInteractStore('zoom', zoom);
    return true;
  }
  return false;
};

export const setOffset = (offset: { x: number; y: number }) => {
  if (offset.x !== interactStore.offset.x || offset.y !== interactStore.offset.y) {
    setInteractStore('offset', offset);
  }
};

export const normalizeRotation = (rotation: number) => {
  // 内部表現を (-180, 180] の範囲に正規化して管理する
  // 例: 270 -> -90, -181 -> 179
  let r = rotation % 360; // JS の % は符号を保持する
  if (r > 180) r -= 360;
  if (r < -180) r += 360;
  // r = Math.round(r * Math.pow(10, Consts.rotationPrecisionSignificantDigits)) / Math.pow(10, Consts.rotationPrecisionSignificantDigits);

  return r;
};

export const setRotation = (rotation: number) => {
  const r = normalizeRotation(rotation);
  if (r !== interactStore.rotation) {
    setInteractStore('rotation', r);
  }
};

export function zoomTowardWindowPos(centerWindowPos: WindowPos, zoomNew: number) {
  // ズーム前の座標系でキャンバス座標を計算
  const centerCanvasPos = coordinateTransform.windowToCanvas(centerWindowPos);

  // ズームを適用
  if (!setZoom(zoomNew)) return false;

  // Reproject the same canvas point using the applied (possibly clamped) zoom.
  // Its screen displacement already includes the canvas rotation and flips.
  const afterWindowPos = coordinateTransform.canvasToWindow(centerCanvasPos);

  setOffset({
    x: interactStore.offset.x + centerWindowPos.x - afterWindowPos.x,
    y: interactStore.offset.y + centerWindowPos.y - afterWindowPos.y,
  });

  return true;
}

export function zoomTowardAreaCenter(zoomNew: number) {
  const betweenAreaCenter = document.getElementById('between-area-center');
  if (!betweenAreaCenter) {
    return;
  }
  const betweenAreaCenterRect = betweenAreaCenter.getBoundingClientRect();

  // ズーム中心のウィンドウ座標
  const centerWindowPos = WindowPos.create(
    betweenAreaCenterRect.left + betweenAreaCenterRect.width / 2,
    betweenAreaCenterRect.top + betweenAreaCenterRect.height / 2
  );

  return zoomTowardWindowPos(centerWindowPos, zoomNew);
}

export function rotateInAreaCenter(rotation: number) {
  const betweenAreaCenter = document.getElementById('between-area-center');
  if (!betweenAreaCenter) {
    return;
  }
  const betweenAreaCenterRect = betweenAreaCenter.getBoundingClientRect();
  rotateInCenter(WindowPos.create(betweenAreaCenterRect.left, betweenAreaCenterRect.top), rotation);
}

export function rotateInCenter(centerWindowPosition: WindowPos, rotation: number) {
  // 回転前の座標系で回転中心のキャンバス座標を計算
  const centerCanvasPos = coordinateTransform.windowToCanvas(centerWindowPosition);

  // 回転を適用
  setRotation(rotation);

  // 回転後に同じキャンバス座標が同じウィンドウ座標になるよう逆算
  const expectedWindowPos = coordinateTransform.canvasToWindow(centerCanvasPos);

  // 期待するウィンドウ座標と実際のウィンドウ座標の差分をオフセットに反映
  const deltaWindowX = centerWindowPosition.x - expectedWindowPos.x;
  const deltaWindowY = centerWindowPosition.y - expectedWindowPos.y;

  setOffset({
    x: interactStore.offset.x + deltaWindowX,
    y: interactStore.offset.y + deltaWindowY,
  });
}

export const toggleVerticalFlip = () => {
  setInteractStore('verticalFlipped', (v) => !v);
};

export const setVerticalFlip = (flipped: boolean) => {
  setInteractStore('verticalFlipped', flipped);
};

export const toggleHorizontalFlip = () => {
  setInteractStore('horizontalFlipped', (v) => !v);
};
export const setHorizontalFlip = (flipped: boolean) => {
  setInteractStore('horizontalFlipped', flipped);
};

export const resetOrientation = () => {
  setVerticalFlip(false);
  setHorizontalFlip(false);
  setRotation(0);
};
