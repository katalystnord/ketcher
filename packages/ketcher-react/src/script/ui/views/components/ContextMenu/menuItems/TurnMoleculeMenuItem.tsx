import { fromBondStraightening, ketcherProvider } from 'ketcher-core';
import { Item, Submenu } from 'react-contexify';
import { useTranslation } from 'react-i18next';
import { useAppContext } from 'src/hooks';
import type Editor from 'src/script/editor';
import styles from '../ContextMenu.module.less';
import type {
  BondsContextMenuProps,
  MenuItemsProps,
} from '../contextMenu.types';

const DIRECTIONS = ['level', 'upright'] as const;

/** Turns a molecule until the bond is level or upright. */
function TurnMoleculeMenuItem(
  props: Readonly<MenuItemsProps<BondsContextMenuProps>>,
) {
  const { t } = useTranslation(['components']);
  const { ketcherId } = useAppContext();
  const editor = ketcherProvider.getKetcher(ketcherId).editor as Editor;
  const bondIds = props.propsFromTrigger?.bondIds ?? [];
  if (bondIds.length !== 1 || editor.isMonomerCreationWizardActive) {
    return null;
  }

  const turn = (isUpright: boolean) => {
    editor.update(
      fromBondStraightening(editor.render.ctab, bondIds[0], isUpright),
    );
    editor.rotateController.rerender();
    editor.focusCliparea();
  };

  return (
    <Submenu
      {...props}
      data-testid="Turn molecule-option"
      label={t('components:contextMenu.turnMoleculeMenu')}
      className={styles.subMenu}
    >
      {DIRECTIONS.map((direction) => (
        <Item
          key={direction}
          data-testid={`Bond ${direction}-option`}
          onClick={() => turn(direction === 'upright')}
        >
          <span>{t(`components:contextMenu.turnMolecule.${direction}`)}</span>
        </Item>
      ))}
    </Submenu>
  );
}

export default TurnMoleculeMenuItem;
