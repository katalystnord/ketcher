import type {
  ArrowMoveTool,
  CommonArrowDragContext,
  ReactionArrowClosestItem,
} from './arrow.types';
import {
  CoordinateTransformation,
  fromArrowResizing,
  fromMultipleMove,
  assert,
  RxnArrow,
  Vec2,
} from 'ketcher-core';
import { ArrowTool } from './arrowTool';

export class ReactionArrowMoveTool
  extends ArrowTool
  implements ArrowMoveTool<ReactionArrowClosestItem>
{
  private updateResizingState(
    closestItem: ReactionArrowClosestItem,
    isResizing: boolean,
  ) {
    if (closestItem.map !== 'rxnArrows') {
      return;
    }

    const reArrow = this.reStruct.rxnArrows.get(closestItem.id);
    assert(reArrow != null);
    reArrow.isResizing = isResizing;
  }

  private isEndOfCurvedArrow(closestItem: ReactionArrowClosestItem) {
    const arrow = this.reStruct.molecule.rxnArrows.get(closestItem.id);
    const isAt = (end: Vec2) =>
      closestItem.ref != null && Vec2.dist(end, closestItem.ref) < 1e-3;
    return Boolean(
      arrow && RxnArrow.isElliptical(arrow) && arrow.pos.some(isAt),
    );
  }

  /** The place for an end, unless the other end is there already. */
  private findFreeSpot(closestItem: ReactionArrowClosestItem, position: Vec2) {
    const spot = this.findSpot(position);
    const arrow = this.reStruct.molecule.rxnArrows.get(closestItem.id);
    const isTaken = arrow?.pos.some(
      (end) => spot && Vec2.dist(end, spot) < 1e-3,
    );
    return isTaken ? null : spot;
  }

  mousedown(event: PointerEvent, closestItem: ReactionArrowClosestItem) {
    return {
      originalPosition: CoordinateTransformation.pageToModel(
        event,
        this.editor.render,
      ),
      action: null,
      closestItem,
    };
  }

  mousemove(
    event: PointerEvent,
    dragContext: CommonArrowDragContext<ReactionArrowClosestItem>,
  ) {
    const { closestItem, originalPosition } = dragContext;
    const current = CoordinateTransformation.pageToModel(event, this.render);
    const offset = this.getOffset(event, originalPosition);
    if (closestItem.ref) {
      this.updateResizingState(closestItem, true);
      const spot = this.isEndOfCurvedArrow(closestItem)
        ? this.findFreeSpot(closestItem, current)
        : null;
      const isSnappingEnabled = !event.ctrlKey && !spot;
      return fromArrowResizing(
        this.reStruct,
        closestItem.id,
        offset,
        spot ?? current,
        closestItem.ref,
        isSnappingEnabled,
      );
    } else {
      return fromMultipleMove(
        this.reStruct,
        this.editor.selection() ?? {},
        offset,
      );
    }
  }

  mouseup(
    _event: PointerEvent,
    dragContext: CommonArrowDragContext<ReactionArrowClosestItem>,
  ) {
    if (dragContext.action) {
      this.updateResizingState(dragContext.closestItem, false);
      this.editor.hover(null);
    }
    return dragContext.action;
  }
}
