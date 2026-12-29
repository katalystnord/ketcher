import type { ReStruct } from 'application/render';
import type { ArrowForm } from 'domain/entities/heldArrow';
import { Vec2 } from 'domain/entities/vec2';
import Base from '../BaseOperation';
import { OperationType } from '../OperationType';

/** Gives an arrow other ends, and another height if it is a curved one. */
export class RxnArrowReshape extends Base {
  data: { id: number; form: ArrowForm };

  constructor(id: number, form: ArrowForm) {
    super(OperationType.RXN_ARROW_RESHAPE);
    this.data = { id, form };
  }

  execute(restruct: ReStruct): void {
    const { id, form } = this.data;
    const arrow = restruct.molecule.rxnArrows.get(id);
    if (!arrow) return;

    this.data.form = { pos: arrow.pos, height: arrow.height };
    arrow.pos = form.pos.map((position) => new Vec2(position));
    arrow.height = form.height;
    Base.invalidateItem(restruct, 'rxnArrows', id, 1);
  }

  invert(): Base {
    const inverted = new RxnArrowReshape(this.data.id, this.data.form);
    inverted.data = this.data;
    return inverted;
  }
}
