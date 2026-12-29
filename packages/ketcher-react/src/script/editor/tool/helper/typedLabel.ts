import {
  Action,
  type AtomAttributes,
  fromAtomAddition,
  fromAtomsAttributes,
  fromTemplateOnAtom,
  fromTemplateOnCanvas,
  type Struct,
  type Vec2,
} from 'ketcher-core';
import type Editor from '../../Editor';
import { createInternalTemplate, getAngleFromEvent } from '../template.helpers';
import { deleteFunctionalGroups } from './deleteFunctionalGroups';

/** An element with its charge, or a group such as Boc. */
export type TypedLabel = AtomAttributes | { group: Struct };

/** Keeps the label that a key or a tool has just given, to be repeated. */
export function rememberLabel(
  editor: Editor,
  atomProps: Partial<AtomAttributes>,
) {
  editor.lastLabel = {
    charge: null,
    isotope: null,
    radical: 0,
    ...atomProps,
  } as TypedLabel;
}

type Target =
  { atomId: number; contractedGroupId?: number } | { position: Vec2 };

/** Puts a typed label on an atom, on a contracted group, or on the canvas. */
export function getTypedLabelAction(
  editor: Editor,
  typed: TypedLabel,
  target: Target,
): Action {
  editor.lastLabel = typed;
  const restruct = editor.render.ctab;
  const template =
    'group' in typed
      ? createInternalTemplate({ struct: typed.group.clone() })
      : null;

  if ('position' in target) {
    return template
      ? fromTemplateOnCanvas(restruct, template, target.position, 0, false)[0]
      : fromAtomAddition(restruct, target.position, typed as AtomAttributes);
  }

  const { atomId, contractedGroupId } = target;
  const action = new Action();
  if (contractedGroupId !== undefined) {
    deleteFunctionalGroups([contractedGroupId], restruct, action);
  }
  return action.mergeWith(
    template
      ? fromTemplateOnAtom(
          restruct,
          template,
          atomId,
          getAngleFromEvent(undefined, { id: atomId }, restruct),
          false,
        )[0]
      : fromAtomsAttributes(restruct, atomId, typed as AtomAttributes, null),
  );
}
