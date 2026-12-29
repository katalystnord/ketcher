import type Editor from '../../Editor';
import {
  type Vec2,
  CoordinateTransformation,
  getArrowHolder,
  getArrowSpot,
} from 'ketcher-core';

export abstract class ArrowTool {
  constructor(protected readonly editor: Editor) {}

  protected get render() {
    return this.editor.render;
  }

  protected get reStruct() {
    return this.render.ctab;
  }

  protected getOffset(event: PointerEvent, original: Vec2): Vec2 {
    return CoordinateTransformation.pageToModel(event, this.render).sub(
      original,
    );
  }

  /**
   * Shows the atom or bond that the end of a curved arrow would hold on to
   * here, and gives the place for that end.
   */
  protected findSpot(position: Vec2): Vec2 | null {
    const struct = this.reStruct.molecule;
    const holder = getArrowHolder(struct, position);
    this.editor.hover(holder);
    return holder && getArrowSpot(struct, position);
  }
}
