/****************************************************************************
 * Copyright 2021 EPAM Systems
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *    https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 ***************************************************************************/

import Form, { Field } from '../../component/form/form/form';

import { Dialog } from 'components';
import { Elements, type SdfItem, type Struct } from 'ketcher-core';
import { useEffect, useRef } from 'react';
import { capitalize } from 'lodash/fp';
import { connect } from 'react-redux';
import { createSelector } from 'reselect';
import { useTranslation } from 'react-i18next';
import { labelEdit as labelEditSchema } from '../../data/schema/struct-schema';
import type Editor from 'src/script/editor';
import styles from './labelEdit.module.less';

interface AtomLabelData {
  label: string;
  charge: number | null;
  isotope: number | null;
  radical: number;
}

interface LabelEditFormState {
  errors: Record<string, string>;
  valid: boolean;
  result: {
    label: string;
  };
}

interface LabelEditProps extends AtomLabelData {
  letter?: string;
  // Of the atom, when it has bonds
  neighbors?: number[];
  groups: Struct[];
  formState: LabelEditFormState;
  onCancel: () => void;
  onOk: (result: unknown) => void;
}

export function serialize(lc: AtomLabelData): string {
  const charge = Math.abs(lc.charge ?? 0);
  const radical = ['', ':', '.', '^^'][lc.radical] || '';
  let sign = '';
  if (charge) {
    sign = (lc.charge ?? 0) < 0 ? '-' : '+';
  }
  return (
    (lc.isotope ?? '') + lc.label + radical + (charge > 1 ? charge : '') + sign
  );
}

const LABEL_REGEX = /^(\d+)?([a-z*]{1,3})(\.|:|\^\^)?(\d+[-+]|[-+])?$/i;
const VALID_GENERIC_LABELS = new Set(['A', 'Q', 'X', 'M']);

function parseCharge(chargeStr: string): number {
  let charge = Number.parseInt(chargeStr, 10);
  if (Number.isNaN(charge)) {
    charge = 1;
  }
  if (chargeStr.endsWith('-')) {
    charge = -charge;
  }
  return charge;
}

export function deserialize(value: string): AtomLabelData | null {
  const match = LABEL_REGEX.exec(value);
  if (!match) {
    return null;
  }

  const label = match[2] === '*' ? 'A' : capitalize(match[2]);
  const isotope: number | null = match[1]
    ? Number.parseInt(match[1], 10)
    : null;
  const radical = match[3] ? ({ ':': 1, '.': 2, '^^': 3 }[match[3]] ?? 0) : 0;
  const charge: number | null = match[4] ? parseCharge(match[4]) : null;

  return VALID_GENERIC_LABELS.has(label) || Elements.get(label)
    ? { label, charge, isotope, radical }
    : null;
}

const getGroupName = (group: Struct) =>
  group.sgroups.values().next().value?.data.name || group.name;

// Hydrogens are understood anyway: OH, NH2, NH3+
const HYDROGENS_REGEX = /^([A-Z][a-z]?)H\d*((?:\d*[-+])?)$/;

function deserializeWithHydrogens(value: string): AtomLabelData | null {
  const match = HYDROGENS_REGEX.exec(value);
  return match && Elements.get(match[1])
    ? deserialize(match[1] + match[2])
    : null;
}

/**
 * Reads an element, or the name of a group such as Ph or Boc. Some groups are
 * called the same as an element: Ac, Pr, Ts. On an atom with bonds the group is
 * meant, and without any the element.
 */
export function readLabel(
  value: string,
  groups: Struct[],
  hasBonds: boolean,
): AtomLabelData | { group: Struct } | null {
  const text = value.trim();
  const findGroup = (isSame: (name: string) => boolean) =>
    groups.find((group) => {
      const name = getGroupName(group);
      return isSame(name) && (hasBonds || !Elements.get(name));
    });

  const group = findGroup((name) => name === text);
  if (group) {
    return { group };
  }
  const atom = deserializeWithHydrogens(text);
  if (atom) {
    return atom;
  }
  // Copernicium is not a cyano group.
  const element = deserialize(text);
  if (element && serialize(element) === text) {
    return element;
  }
  const similar = findGroup(
    (name) => name.toLowerCase() === text.toLowerCase(),
  );
  return similar ? { group: similar } : element;
}

function LabelEdit({ groups, ...props }: Readonly<LabelEditProps>) {
  const init = { label: props.letter ?? serialize(props) };
  const { formState, ...prop } = props;
  const read = (value: string) =>
    readLabel(value, groups, Boolean(props.neighbors?.length));
  const { result, valid } = formState;
  const { t } = useTranslation(['common', 'dialogs']);
  const formRef = useRef<HTMLDivElement>(null);
  // Typing replaces the old label, which the form fills in after it is shown.
  useEffect(() => {
    const timeoutId = setTimeout(() =>
      formRef.current?.querySelector('input')?.select(),
    );
    return () => clearTimeout(timeoutId);
  }, []);

  return (
    <Dialog
      title={t('dialogs:toolbox.labelEditDialog.dialogTitle')}
      valid={() => valid}
      withDivider={true}
      needMargin={false}
      result={() => read(result.label)}
      className={styles.labelEdit}
      buttons={['Cancel', 'OK']}
      buttonsNameMap={{ OK: t('common:button.apply') }}
      focusable={false}
      params={prop}
    >
      <div ref={formRef}>
        <Form
          schema={labelEditSchema}
          customValid={{ label: (value: string) => read(value) !== null }}
          init={init}
          {...formState}
        >
          <Field
            name="label"
            maxLength={20}
            // @ts-expect-error FieldProps missing size and isFocused (passed through to Input)
            size="10"
            isFocused
            placeholder="N, O-, 13C, OH, Ph, Boc"
            className={styles.labelEditInputField}
          />
        </Form>
      </div>
    </Dialog>
  );
}

interface LabelEditStore {
  modal: { form: LabelEditFormState };
  functionalGroups: { lib: SdfItem[] };
  editor: Pick<Editor, 'isMonomerCreationWizardActive'>;
}

const NO_GROUPS: SdfItem[] = [];

const selectGroups = createSelector(
  // A monomer is made of atoms only.
  (store: LabelEditStore) =>
    store.editor.isMonomerCreationWizardActive
      ? NO_GROUPS
      : store.functionalGroups.lib,
  (lib) => lib.map(({ struct }) => struct),
);

export default connect((store: LabelEditStore) => ({
  formState: store.modal.form,
  groups: selectGroups(store),
}))(LabelEdit);
