import {
  fromUnitWriteOut,
  getUnitProblem,
  ketcherProvider,
  MAX_WRITTEN_UNITS,
} from 'ketcher-core';
import { Item } from 'react-contexify';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import { useAppContext } from 'src/hooks';
import type Editor from 'src/script/editor';
import SGroupTool from 'src/script/editor/tool/sgroup';
import { openDialog } from 'src/script/ui/state/modal';
import type {
  MenuItemsProps,
  RepeatingUnitContextMenuProps,
} from '../contextMenu.types';

const DEFAULT_COUNT = 3;

/** The menu of the brackets around a repeating unit. */
function RepeatingUnitMenuItems(
  props: Readonly<MenuItemsProps<RepeatingUnitContextMenuProps>>,
) {
  const { t } = useTranslation(['components', 'dialogs']);
  const { ketcherId } = useAppContext();
  const dispatch = useDispatch();
  const sgroupId = props.propsFromTrigger?.sgroupId;
  if (sgroupId === undefined) {
    return null;
  }
  const editor = ketcherProvider.getKetcher(ketcherId).editor as Editor;

  /** Says why not so many can be written out, if there is a reason. */
  const hasProblem = (count?: number) => {
    const problem = getUnitProblem(editor.struct(), sgroupId, count);
    if (problem) {
      editor.errorHandler?.(
        t(`dialogs:toolbox.writeOutUnits.problems.${problem}`),
      );
    }
    return problem !== null;
  };

  const writeOut = async () => {
    if (hasProblem()) return;

    // The n that is drawn, if it is a number
    const drawnCount = Number(
      editor.struct().sgroups.get(sgroupId)?.data.subscript,
    );
    const isCount =
      Number.isInteger(drawnCount) &&
      drawnCount >= 1 &&
      drawnCount <= MAX_WRITTEN_UNITS;
    let count: number;
    try {
      ({ count } = (await openDialog(dispatch, 'writeOutUnits', {
        count: isCount ? drawnCount : DEFAULT_COUNT,
      })) as { count: number });
    } catch {
      return; // Canceled
    }
    if (hasProblem(count)) return;
    editor.selection(null);
    editor.update(fromUnitWriteOut(editor.render.ctab, sgroupId, count));
  };

  return (
    <>
      <Item
        {...props}
        data-testid="Write out units...-option"
        onClick={() => void writeOut()}
      >
        {t('components:contextMenu.writeOutUnitsEllipsis')}
      </Item>
      <Item
        {...props}
        data-testid="Edit S-Group...-option"
        onClick={() => SGroupTool.sgroupDialog(editor, sgroupId)}
      >
        {t('components:contextMenu.editSGroupEllipsis')}
      </Item>
    </>
  );
}

export default RepeatingUnitMenuItems;
