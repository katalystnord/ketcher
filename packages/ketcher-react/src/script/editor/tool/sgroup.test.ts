import { isEmpty, pickBy } from 'lodash/fp';
import {
  type Action,
  Atom,
  Bond,
  type BracketShape,
  Render,
  type RenderOptions,
  ReStruct,
  type SGroup,
  Struct,
  Vec2,
} from 'ketcher-core';
import type Editor from '../Editor';
import closest from '../shared/closest';
import { NO_UNIT_MESSAGE, OVERLAP_MESSAGE } from './helper/repeatingUnit';
import SGroupTool from './sgroup';

function createChain(length: number): Struct {
  const struct = new Struct();
  for (let i = 0; i < length; i++) {
    struct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(i * 0.866, (i % 2) * 0.5) }),
    );
    if (i > 0) {
      struct.bonds.add(
        new Bond({ begin: i - 1, end: i, type: Bond.PATTERN.TYPE.SINGLE }),
      );
    }
  }
  struct.initHalfBonds();
  struct.initNeighbors();
  return struct;
}

/** An editor in which positions of events are those of the structure. */
function createEditor(struct: Struct) {
  const render = new Render(
    document as unknown as HTMLElement,
    { microModeScale: 40, width: 100, height: 100 } as RenderOptions,
  );
  const restruct = new ReStruct(struct, render);
  render.ctab = restruct;
  restruct.recalculateVisibleAtomsAndBonds();

  const undo: Action[] = [];
  let selection: { atoms?: number[]; bonds?: number[] } | null = null;
  const sgroupEdit = vi.fn(() => new Promise<unknown>(() => undefined));
  const editor = {
    render,
    event: { sgroupEdit: { dispatch: sgroupEdit } },
    rotateController: { rerender: vi.fn() },
    hover: vi.fn(),
    errorHandler: vi.fn(),
    update: (action: Action | true, isPreview?: boolean) =>
      action === true || isPreview || undo.push(action),
    selection: (value?: typeof selection) => {
      if (value !== undefined) {
        // As the real one, which keeps nothing empty
        const kept = pickBy((ids) => ids?.length, value ?? {});
        selection = isEmpty(kept) ? null : kept;
      }
      return selection;
    },
    findItem: (event: { position: Vec2 }, maps: string[]) => {
      // Bonds by their middles, as the hit areas need a real canvas
      const { position } = event;
      if (maps.includes('sgroups')) {
        const item = closest.item(
          restruct,
          position,
          ['sgroups'],
          null,
          render.options,
        );
        if (item) return item;
      }
      const bondId = struct.bonds.find(
        (_, bond) => Vec2.dist(bond.getCenter(struct), position) < 0.2,
      );
      return bondId === null ? null : { map: 'bonds', id: bondId, dist: 0 };
    },
  };
  return {
    editor: editor as unknown as Editor,
    undo,
    errors: editor,
    sgroupEdit,
  };
}

vi.mock('ketcher-core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  CoordinateTransformation: {
    pageToModel: (event: { position: Vec2 }) => event.position,
  },
}));

function setup(length: number, shape: BracketShape = 'parenthetic') {
  const struct = createChain(length);
  const { editor, undo, errors, sgroupEdit } = createEditor(struct);
  const tool = new SGroupTool(editor, shape);
  const middle = (bondId: number) =>
    struct.bonds.get(bondId)?.getCenter(struct) as Vec2;
  const drag = (from: Vec2, to: Vec2, dragTool = tool) => {
    dragTool.mousedown({ position: from } as unknown as PointerEvent);
    dragTool.mouseup({ position: to } as unknown as PointerEvent);
  };
  const click = (bondId: number) => drag(middle(bondId), middle(bondId));
  const getUnits = () =>
    [...struct.sgroups.values()].map(({ atoms, data }: SGroup) => [
      [...atoms].sort((a, b) => a - b),
      data.brackets,
    ]);
  return {
    tool,
    struct,
    editor,
    undo,
    errors,
    sgroupEdit,
    middle,
    drag,
    click,
    getUnits,
  };
}

describe('SGroupTool', () => {
  it('makes a unit with two clicks and leaves the end groups alone', () => {
    const { struct, editor, undo, click, getUnits } = setup(4);
    click(0);
    expect(editor.selection()).toEqual({ bonds: [0] });
    click(2);
    expect(getUnits()).toEqual([[[1, 2], 'parenthetic']]);
    expect(editor.selection()).toBeNull();
    expect([...struct.atoms.values()].map(({ label }) => label)).toEqual([
      'C',
      'C',
      'C',
      'C',
    ]);

    undo[0].perform(editor.render.ctab);
    expect(getUnits()).toEqual([]);
  });

  it('makes one with a drag', () => {
    const { middle, drag, getUnits } = setup(6);
    drag(middle(0), middle(4));
    expect(getUnits()).toEqual([[[1, 2, 3, 4], 'parenthetic']]);
  });

  it('makes one from two selected bonds when it is chosen', () => {
    const { editor, getUnits } = setup(6);
    editor.selection({ bonds: [1, 3] });
    expect(new SGroupTool(editor, 'curly').isNotActiveTool).toBe(true);
    expect(getUnits()).toEqual([[[2, 3], 'curly']]);
  });

  it('asks what to make of selected atoms, with its own brackets', () => {
    const { editor, sgroupEdit, getUnits } = setup(6);
    editor.selection({ atoms: [2, 3] });
    expect(new SGroupTool(editor, 'curly').isNotActiveTool).toBe(true);
    expect(sgroupEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        attrs: expect.objectContaining({ brackets: 'curly' }),
      }),
    );
    expect(getUnits()).toEqual([]);
  });

  it('opens the dialog with two clicks on the same bond', () => {
    const { editor, sgroupEdit, click, getUnits } = setup(6);
    click(2);
    expect(sgroupEdit).not.toHaveBeenCalled();
    click(2);
    expect(sgroupEdit).toHaveBeenCalledTimes(1);
    expect(editor.selection()).toEqual({ atoms: [2, 3], bonds: [2] });
    expect(getUnits()).toEqual([]);
  });

  it('opens the dialog of a group whose brackets have the shape already', () => {
    const { sgroupEdit, middle, drag, click, getUnits } = setup(6);
    click(1);
    click(3);
    const onBracket = middle(3).add(new Vec2(0, 0.35));
    drag(onBracket, onBracket);
    expect(sgroupEdit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'SRU' }),
    );
    expect(getUnits()).toEqual([[[2, 3], 'parenthetic']]);
  });

  it('changes the shape with a click on a bracket', () => {
    const { editor, middle, drag, click, getUnits } = setup(6);
    click(1);
    click(3);
    const square = new SGroupTool(editor, 'square');
    const onBracket = middle(3).add(new Vec2(0, 0.35));
    drag(onBracket, onBracket, square);
    expect(getUnits()).toEqual([[[2, 3], 'square']]);
  });

  it('takes a bracket to another bond with a drag, and back with undo', () => {
    const { editor, undo, errors, middle, drag, click, getUnits } = setup(8);
    click(1);
    click(3);
    const onBracket = middle(3).add(new Vec2(0, 0.35));
    drag(onBracket, middle(5));
    expect(getUnits()).toEqual([[[2, 3, 4, 5], 'parenthetic']]);
    const redo = undo[1].perform(editor.render.ctab);
    expect(getUnits()).toEqual([[[2, 3], 'parenthetic']]);
    redo.perform(editor.render.ctab);
    expect(getUnits()).toEqual([[[2, 3, 4, 5], 'parenthetic']]);
    expect(errors.errorHandler).not.toHaveBeenCalled();
  });

  it('takes a bracket along from its middle, to be let go anywhere', () => {
    const { editor, undo, middle, drag, click, getUnits } = setup(8);
    click(1);
    click(3);
    drag(middle(3), middle(5).add(new Vec2(0.2, 2)));
    expect(getUnits()).toEqual([[[2, 3, 4, 5], 'parenthetic']]);
    expect(undo).toHaveLength(2);
    undo[1].perform(editor.render.ctab);
    expect(getUnits()).toEqual([[[2, 3], 'parenthetic']]);
  });

  it('shows a bracket on its way, and leaves no trace when it comes back', () => {
    const { tool, undo, middle, click, getUnits } = setup(8);
    const at = (position: Vec2) => ({ position }) as unknown as PointerEvent;
    click(1);
    click(3);
    tool.mousedown(at(middle(3)));
    tool.mousemove(at(middle(4)));
    expect(getUnits()).toEqual([[[2, 3, 4], 'parenthetic']]);
    tool.mousemove(at(middle(3)));
    tool.mouseup(at(middle(3)));
    expect(getUnits()).toEqual([[[2, 3], 'parenthetic']]);
    expect(undo).toHaveLength(1);
  });

  it('keeps the brackets on the bonds when the group is edited', async () => {
    const { editor, sgroupEdit, click, getUnits } = setup(6);
    click(1);
    click(3);
    sgroupEdit.mockResolvedValueOnce({
      type: 'SRU',
      attrs: { subscript: 'm', connectivity: 'ht' },
    });
    await SGroupTool.sgroupDialog(editor, 0);
    expect(editor.render.ctab.molecule.sgroups.get(0)?.data.subscript).toBe(
      'm',
    );
    expect(getUnits()).toEqual([[[2, 3], 'parenthetic']]);
    expect(
      editor.render.ctab.molecule.sgroups.get(0)?.data.bracketPlacement,
    ).toBe('bonds');
  });

  it('starts the next unit on the bond where one ends', () => {
    const { click, getUnits } = setup(8);
    [1, 3, 3, 5].forEach(click);
    expect(getUnits()).toEqual([
      [[2, 3], 'parenthetic'],
      [[4, 5], 'parenthetic'],
    ]);
  });

  it('keeps a bracket out of the middle of another unit', () => {
    const { middle, drag, click, getUnits } = setup(9);
    [0, 2, 4, 6].forEach(click);
    drag(middle(2), middle(5));
    expect(getUnits()[0]).toEqual([[1, 2, 3, 4], 'parenthetic']);
  });

  it('refuses units that overlap in part', () => {
    const { errors, click, getUnits } = setup(8);
    [1, 4, 2, 6].forEach(click);
    expect(errors.errorHandler).toHaveBeenCalledWith(OVERLAP_MESSAGE);
    expect(getUnits()).toHaveLength(1);
  });

  it('refuses bonds that enclose nothing', () => {
    const { struct, errors, click, getUnits } = setup(5);
    struct.bonds.add(
      new Bond({ begin: 0, end: 2, type: Bond.PATTERN.TYPE.SINGLE }),
    );
    [0, 3].forEach(click);
    expect(errors.errorHandler).toHaveBeenCalledWith(NO_UNIT_MESSAGE);
    expect(getUnits()).toEqual([]);
  });
});
