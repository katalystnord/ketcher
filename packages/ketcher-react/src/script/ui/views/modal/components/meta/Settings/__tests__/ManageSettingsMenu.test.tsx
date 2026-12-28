import { fireEvent, render, screen } from '@testing-library/react';
import ManageSettingsMenu from '../ManageSettingsMenu';
import { ACS_STYLE_DEFAULT_SETTINGS, JOURNAL_STYLES } from 'src/constants';

const handlers = () => ({
  onResetToDefault: vi.fn(),
  onResetToACS: vi.fn(),
  onSave: vi.fn(),
  onLoad: vi.fn(),
});

const openStyles = () => {
  fireEvent.click(screen.getByTestId('manage-settings-button'));
  fireEvent.mouseEnter(
    screen.getByTestId('reset-to-submenu-trigger').parentElement as HTMLElement,
  );
};

describe('ManageSettingsMenu', () => {
  it('offers the styles of the other journals', () => {
    const onResetToJournalStyle = vi.fn();
    const props = handlers();
    render(
      <ManageSettingsMenu
        {...props}
        onResetToJournalStyle={onResetToJournalStyle}
      />,
    );
    openStyles();
    fireEvent.click(screen.getByTestId('reset-to-rsc-button'));
    expect(onResetToJournalStyle).toHaveBeenCalledWith('RSC');
    expect(props.onResetToACS).not.toHaveBeenCalled();
  });

  it('has only ACS where the others are not supported', () => {
    const props = handlers();
    render(<ManageSettingsMenu {...props} />);
    openStyles();
    expect(screen.queryByTestId('reset-to-rsc-button')).toBeNull();
    fireEvent.click(screen.getByTestId('reset-to-acs-button'));
    expect(props.onResetToACS).toHaveBeenCalled();
  });

  it('sets the same settings for every journal', () => {
    const names = Object.keys(ACS_STYLE_DEFAULT_SETTINGS).sort();
    for (const style of Object.values(JOURNAL_STYLES)) {
      expect(Object.keys(style).sort()).toEqual(names);
    }
  });
});
