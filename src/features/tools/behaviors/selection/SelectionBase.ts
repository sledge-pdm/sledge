import { Vec2 } from '@sledge-pdm/engine';
import { logUserInfo } from '~/features/log/service';
import { perfCollector, type PerfOpHandle } from '~/features/perf';
import { selectionManager } from '~/features/selection/SelectionManager';
import { ToolArgs, ToolBehavior, ToolResult } from '~/features/tools/behaviors/ToolBehavior';
import { SelectionEditMode } from '~/stores/editor/InteractStore';
import { interactStore, setInteractStore } from '~/stores/EditorStores';

// 共通のモード判定と ctrl+ドラッグ移動処理をまとめたベースクラス
// 各選択ツールは selection-mode（矩形/自動等）のみを実装すればよい
export abstract class SelectionBase implements ToolBehavior {
  protected startPosition: Vec2 = { x: 0, y: 0 };
  protected startOffset: Vec2 = { x: 0, y: 0 }; // 移動開始時のオフセット
  protected perfSelectionKind = 'selection.generic';
  private activeMode: SelectionEditMode | undefined = undefined;
  private movePrevMode: SelectionEditMode | undefined = undefined;
  private perfOp: PerfOpHandle | null = null;
  private perfMoveCount = 0;

  protected getMode(e?: PointerEvent): SelectionEditMode {
    let mode: SelectionEditMode = interactStore.selectionEditMode;
    if (e?.shiftKey) mode = 'add';
    if (e?.altKey) mode = 'subtract';
    if (e?.ctrlKey) mode = 'move';
    return mode;
  }

  onStart(args: ToolArgs): ToolResult {
    const mode = this.getMode(args.event);
    this.activeMode = mode;

    this.perfOp?.end('cancelled');
    this.perfMoveCount = 0;
    this.perfOp = perfCollector.beginOp({
      kind: mode === 'move' ? 'selection.moveMask' : this.perfSelectionKind,
      category: 'selection',
      mode: 'continuous',
      params: {
        mode,
        pointerType: args.event?.pointerType ?? 'unknown',
      },
    });

    const t0 = this.perfOp ? performance.now() : 0;
    if (mode === 'move') {
      this.startPosition = args.position;
      this.startOffset = selectionManager.getOffset();
      this.movePrevMode = interactStore.selectionEditMode;
      setInteractStore('selectionEditMode', 'move');
    } else {
      this.onStartSelection(args, mode);
    }
    if (this.perfOp) this.perfOp.addPhase('start', performance.now() - t0);

    return {
      shouldUpdate: false,
    };
  }

  onMove(args: ToolArgs): ToolResult {
    const mode = this.activeMode ?? this.getMode(args.event);
    const t0 = this.perfOp ? performance.now() : 0;

    if (mode === 'move') {
      const dx = args.position.x - this.startPosition.x;
      const dy = args.position.y - this.startPosition.y;
      selectionManager.setOffset({ x: this.startOffset.x + dx, y: this.startOffset.y + dy });
    } else {
      this.onMoveSelection(args, mode);
    }

    if (this.perfOp) {
      this.perfMoveCount++;
      this.perfOp.addPhase('update', performance.now() - t0);
    }

    return {
      shouldUpdate: false,
    };
  }

  onEnd(args: ToolArgs): ToolResult {
    const mode = this.activeMode ?? this.getMode(args.event);
    this.activeMode = undefined;
    let message: string | undefined;
    const t0 = this.perfOp ? performance.now() : 0;

    if (mode === 'move') {
      if (this.movePrevMode) {
        setInteractStore('selectionEditMode', this.movePrevMode);
        this.movePrevMode = undefined;
      }
      selectionManager.commitOffset();
      message = selectionManager.hasSelection() ? 'Selection moved.' : 'Selection cleared.';
    } else {
      this.onEndSelection(args, mode);
      switch (mode) {
        case 'add':
          message = 'Selection added.';
          break;
        case 'subtract':
          message = 'Selection subtracted.';
          break;
        default:
          message = 'Selection updated.';
          break;
      }
    }

    if (this.perfOp) {
      this.perfOp.addPhase('commit', performance.now() - t0);
      this.perfOp.setParam('moveEvents', this.perfMoveCount);
      this.perfOp.end('completed');
      this.perfOp = null;
    }

    if (message) {
      logUserInfo(message);
    }

    return {
      shouldUpdate: false,
    };
  }

  onCancel(args: ToolArgs): ToolResult {
    const mode = this.activeMode ?? this.getMode(args.event);
    this.activeMode = undefined;

    if (mode === 'move') {
      if (this.movePrevMode) {
        setInteractStore('selectionEditMode', this.movePrevMode);
        this.movePrevMode = undefined;
      }
      selectionManager.setOffset(this.startOffset);
    } else {
      this.onCancelSelection(args, mode);
    }

    if (this.perfOp) {
      this.perfOp.setParam('moveEvents', this.perfMoveCount);
      this.perfOp.end('cancelled');
      this.perfOp = null;
    }

    return {
      shouldUpdate: false,
    };
  }

  // 派生クラスで実装する選択系処理（矩形・自動等）
  protected abstract onStartSelection(args: ToolArgs, mode: SelectionEditMode): void;
  protected abstract onMoveSelection(args: ToolArgs, mode: SelectionEditMode): void;
  protected abstract onEndSelection(args: ToolArgs, mode: SelectionEditMode): void;
  protected abstract onCancelSelection(args: ToolArgs, mode: SelectionEditMode): void;
}
