import type { ReStruct } from 'application/render';
import type { ArrowForm } from 'domain/entities/heldArrow';
import Base from '../BaseOperation';
import { OperationType } from '../OperationType';

/**
 * Gives an arrow other ends, and another height if it is a curved one. It keeps
 * the differences, so that several of these can be undone in any order.
 */
export class RxnArrowReshape extends Base {
  data: { id: number; form: ArrowForm };
  private shift?: ArrowForm;

  constructor(id: number, form: ArrowForm) {
    super(OperationType.RXN_ARROW_RESHAPE);
    this.data = { id, form };
  }

  execute(restruct: ReStruct): void {
    const { id, form } = this.data;
    const arrow = restruct.molecule.rxnArrows.get(id);
    if (!arrow) return;

    this.shift ??= {
      pos: form.pos.map((position, end) => position.sub(arrow.pos[end])),
      height: (form.height ?? 0) - (arrow.height ?? 0),
    };
    const { pos, height = 0 } = this.shift;
    arrow.pos = arrow.pos.map((position, end) => position.add(pos[end]));
    if (height !== 0) {
      arrow.height = (arrow.height ?? 0) + height;
    }
    Base.invalidateItem(restruct, 'rxnArrows', id, 1);
  }

  invert(): Base {
    const inverted = new RxnArrowReshape(this.data.id, this.data.form);
    inverted.shift = this.shift && {
      pos: this.shift.pos.map((position) => position.negated()),
      height: -(this.shift.height ?? 0),
    };
    return inverted;
  }
}
