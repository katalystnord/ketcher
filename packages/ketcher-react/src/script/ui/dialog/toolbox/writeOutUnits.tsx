import { MAX_WRITTEN_UNITS } from 'ketcher-core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, type DialogParams } from '../../views/components';
import styles from './labelEdit.module.less';

interface WriteOutUnitsProps extends DialogParams {
  count: number;
}

/** Asks how many times a repeating unit is to be written out. */
function WriteOutUnits({ count, ...params }: Readonly<WriteOutUnitsProps>) {
  const { t } = useTranslation(['common', 'dialogs']);
  const [text, setText] = useState(String(count));
  const typedCount = Number(text);
  const isValid =
    Number.isInteger(typedCount) &&
    typedCount >= 1 &&
    typedCount <= MAX_WRITTEN_UNITS;

  return (
    <Dialog
      title={t('dialogs:toolbox.writeOutUnits.dialogTitle')}
      valid={() => isValid}
      withDivider={true}
      needMargin={false}
      result={() => ({ count: typedCount })}
      className={styles.labelEdit}
      buttons={['Cancel', 'OK']}
      buttonsNameMap={{ OK: t('common:button.apply') }}
      focusable={false}
      params={params}
    >
      <div>
        <form onSubmit={(event) => event.preventDefault()}>
          <label className={styles.labelEditInputField}>
            {t('dialogs:toolbox.writeOutUnits.count')}
            <input
              type="number"
              min={1}
              max={MAX_WRITTEN_UNITS}
              value={text}
              autoFocus
              data-testid="write-out-units-count"
              onFocus={(event) => event.target.select()}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
        </form>
      </div>
    </Dialog>
  );
}

export default WriteOutUnits;
