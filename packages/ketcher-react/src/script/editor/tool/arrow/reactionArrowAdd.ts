import {
  RxnArrow,
  type RxnArrowMode,
  type Action,
  Vec2,
  CoordinateTransformation,
  fromArrowAddition,
  fromArrowDeletion,
  fromArrowResizing,
  getNeighborSpot,
  RxnArrowDelete,
  assert,
} from 'ketcher-core';
import type { Editor } from '../../Editor';
import type { ArrowAddTool } from './arrow.types';
import { ArrowTool } from './arrowTool';

interface BaseDragContext {
  p0: Vec2;
}

interface InitialDragContext extends BaseDragContext {
  p0: Vec2;
  action: null;
  itemId: null;
}

interface DragContextInProgress extends BaseDragContext {
  action: Action;
  itemId: number;
}

type ReactionArrowDragContext = InitialDragContext | DragContextInProgress;

export class ReactionArrowAddTool extends ArrowTool implements ArrowAddTool {
  static readonly MIN_LENGTH = 0.5;
  static readonly DEFAULT_LENGTH = 1;

  private dragCtx: ReactionArrowDragContext | null = null;

  constructor(
    editor: Editor,
    private readonly mode: RxnArrowMode,
  ) {
    super(editor);
  }

  /** A curved arrow goes from and to an atom or bond, if there is one here. */
  private findHeldEnd(position: Vec2): Vec2 | null {
    return RxnArrow.isElliptical({ mode: this.mode })
      ? this.findSpot(position)
      : null;
  }

  /** Shows, before drawing, what an arrow would hold on to. */
  showHolder(event: MouseEvent) {
    this.findHeldEnd(CoordinateTransformation.pageToModel(event, this.render));
  }

  private getArrowWithMinimalLengthEnd(start: Vec2, end: Vec2 | null): Vec2 {
    if (!end) {
      return new Vec2(start.x + ReactionArrowAddTool.DEFAULT_LENGTH, start.y);
    }
    if (Vec2.dist(start, end) >= ReactionArrowAddTool.MIN_LENGTH) {
      return end;
    }
    const neighborSpot = RxnArrow.isElliptical({ mode: this.mode })
      ? getNeighborSpot(this.reStruct.molecule, start, end)
      : null;
    return (
      neighborSpot ??
      new Vec2(
        Vec2.findSecondPoint(
          start,
          ReactionArrowAddTool.DEFAULT_LENGTH,
          Vec2.oxAngleForVector(start, end),
        ),
      )
    );
  }

  private addNewArrowWithDragging(
    dragContext: DragContextInProgress,
  ): DragContextInProgress {
    const item = this.reStruct.molecule.rxnArrows.get(dragContext.itemId);
    assert(item != null);
    let [p0, p1] = item.pos;
    p1 = this.getArrowWithMinimalLengthEnd(p0, p1);
    this.editor.update(
      fromArrowDeletion(this.reStruct, dragContext.itemId),
      true,
    );
    return {
      ...dragContext,
      action: fromArrowAddition(this.reStruct, [p0, p1], this.mode),
    };
  }

  private addNewArrowWithClicking(event) {
    const ci = this.editor.findItem(event, ['rxnArrows']);
    const position = CoordinateTransformation.pageToModel(event, this.render);

    if (ci) {
      return;
    }

    const p0 = this.findHeldEnd(position) ?? position;

    const pos = [p0, this.getArrowWithMinimalLengthEnd(p0, null)];
    this.editor.update(fromArrowAddition(this.reStruct, pos, this.mode));
  }

  private updateResizingState(arrowId: number, isResizing: boolean) {
    const reArrow = this.reStruct.rxnArrows.get(arrowId);
    assert(reArrow != null);
    reArrow.isResizing = isResizing;
  }

  mousedown(event: MouseEvent) {
    const position = CoordinateTransformation.pageToModel(event, this.render);
    this.dragCtx = {
      p0: this.findHeldEnd(position) ?? position,
      action: null,
      itemId: null,
    };
  }

  mousemove(event: MouseEvent) {
    if (!this.dragCtx) return;
    const position = CoordinateTransformation.pageToModel(event, this.render);
    const heldEnd = this.findHeldEnd(position);
    const current = heldEnd ?? position;
    const diff = current.sub(this.dragCtx.p0);
    if (this.dragCtx.action) {
      this.dragCtx.action.perform(this.reStruct);
    } else {
      const action = fromArrowAddition(
        this.reStruct,
        [this.dragCtx.p0, this.dragCtx.p0],
        this.mode,
      );
      // TODO: need to rework  actions/operations logic
      const firstOp = action.operations[0];
      if (!(firstOp instanceof RxnArrowDelete)) {
        throw new TypeError(
          'Expected RxnArrowDelete as the first operation of fromArrowAddition',
        );
      }
      const arrowId = firstOp.data.id;
      assert(arrowId != null);
      const dragCtx: DragContextInProgress = {
        ...this.dragCtx,
        itemId: arrowId,
        action,
      };
      this.dragCtx = dragCtx;
      this.editor.update(dragCtx.action, true);
    }

    const dragCtx = this.dragCtx;
    assert(dragCtx?.action != null);
    this.updateResizingState(dragCtx.itemId, true);
    const isSnappingEnabled = !event.ctrlKey && !heldEnd;
    dragCtx.action = fromArrowResizing(
      this.reStruct,
      dragCtx.itemId,
      diff,
      current,
      null,
      isSnappingEnabled,
    );
    this.editor.update(dragCtx.action, true);
  }

  mouseup(event: MouseEvent) {
    if (!this.dragCtx) return;
    this.editor.hover(null);
    if (this.dragCtx.action) {
      this.dragCtx = this.addNewArrowWithDragging(this.dragCtx);
      this.editor.update(this.dragCtx.action);
    } else {
      this.addNewArrowWithClicking(event);
    }
    this.dragCtx = null;
  }
}
