import { Vec2 } from '@sledge-pdm/engine';
import { createRAF, targetFPS } from '@solid-primitives/raf';
import { clipZoom, setOffset, zoomTowardAreaCenter } from '~/features/canvas';
import { interactStore } from '~/stores/EditorStores';

export interface FloatingControllerInteractOptions {
  panSensitivity: number;
  zoomSensitivity: number;
  returnSpeed: number;
  maxDeviation: number;
  deadzone: number;
}

const defaultOptions: FloatingControllerInteractOptions = {
  panSensitivity: -7.0,
  zoomSensitivity: 0.04,
  returnSpeed: 0.12,
  maxDeviation: 20,
  deadzone: 1,
};

export class FloatingControllerInteract {
  private options: FloatingControllerInteractOptions;

  private panPosition: Vec2 = { x: 0, y: 0 };
  private zoomPosition: number = 0;

  private panTarget: Vec2 = { x: 0, y: 0 };
  private zoomTarget: number = 0;

  private isRunning: boolean = false;
  private startRAF: () => void;
  private stopRAF: () => void;

  constructor(options: Partial<FloatingControllerInteractOptions> = {}) {
    this.options = { ...defaultOptions, ...options };

    const [_isRunning, start, stop] = createRAF(
      targetFPS(() => {
        this.tick();
      }, 60)
    );

    this.startRAF = start;
    this.stopRAF = stop;
  }

  public setPanFromNormalized(normalizedX: number, normalizedY: number): void {
    const x = (normalizedX - 0.5) * 2;
    const y = (normalizedY - 0.5) * 2;
    this.setPanTarget(x, y);
  }

  public setZoomFromNormalized(normalized: number): void {
    const z = (normalized - 0.5) * 2;
    this.setZoomTarget(z);
  }

  private setPanTarget(x: number, y: number): void {
    this.panTarget = {
      x: Math.max(-1, Math.min(1, x)),
      y: Math.max(-1, Math.min(1, y)),
    };

    if (!this.isRunning) {
      this.start();
    }
  }

  private setZoomTarget(z: number): void {
    this.zoomTarget = Math.max(-1, Math.min(1, z));

    if (!this.isRunning) {
      this.start();
    }
  }

  public start(): void {
    if (!this.isRunning) {
      this.isRunning = true;
      this.startRAF();
    }
  }

  public stop(): void {
    if (this.isRunning) {
      this.isRunning = false;
      this.stopRAF();
    }
  }

  public releasePan(): void {
    this.panTarget = { x: 0, y: 0 };
    if (!this.isRunning) {
      this.start();
    }
  }

  public releaseZoom(): void {
    this.zoomTarget = 0;
    if (!this.isRunning) {
      this.start();
    }
  }

  private tick(): void {
    let needsUpdate = false;

    const panDx = this.panTarget.x - this.panPosition.x;
    const panDy = this.panTarget.y - this.panPosition.y;

    if (Math.abs(panDx) > 0.001 || Math.abs(panDy) > 0.001) {
      this.panPosition.x += panDx * this.options.returnSpeed;
      this.panPosition.y += panDy * this.options.returnSpeed;
      needsUpdate = true;
    }

    const zoomDz = this.zoomTarget - this.zoomPosition;
    if (Math.abs(zoomDz) > 0.001) {
      this.zoomPosition += zoomDz * this.options.returnSpeed;
      needsUpdate = true;
    }

    const panMagnitude = Math.sqrt(this.panPosition.x * this.panPosition.x + this.panPosition.y * this.panPosition.y);
    if (panMagnitude > this.options.deadzone / this.options.maxDeviation) {
      const currentOffset = interactStore.offset;
      const panDeltaX = this.panPosition.x * this.options.panSensitivity;
      const panDeltaY = this.panPosition.y * this.options.panSensitivity;

      setOffset({
        x: currentOffset.x + panDeltaX,
        y: currentOffset.y + panDeltaY,
      });
    }

    if (Math.abs(this.zoomPosition) > this.options.deadzone / this.options.maxDeviation) {
      const zoomDelta = this.zoomPosition * this.options.zoomSensitivity * interactStore.zoom;
      if (zoomDelta === 0) return;
      const newZoom = clipZoom(interactStore.zoom + zoomDelta);
      zoomTowardAreaCenter(newZoom);
    }

    if (!needsUpdate && Math.abs(this.panPosition.x) < 0.001 && Math.abs(this.panPosition.y) < 0.001 && Math.abs(this.zoomPosition) < 0.001) {
      this.stop();
    }
  }

  public getPanNormalized(): Vec2 {
    return {
      x: (this.panPosition.x + 1) * 0.5,
      y: (this.panPosition.y + 1) * 0.5,
    };
  }

  public getZoomNormalized(): number {
    return (this.zoomPosition + 1) * 0.5;
  }

  public dispose(): void {
    this.stop();
  }
}
