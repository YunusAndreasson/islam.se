import { expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { MADHAB_OPTIONS, THEME_OPTIONS } from '@/lib/settings/options';
import { ChoiceRow } from './ChoiceRow';

it('distinguishes the default calculation option from the current selection', async () => {
  await render(<ChoiceRow label="ʿAṣr" options={MADHAB_OPTIONS} value="hanafi"
    standard="shafi" onChange={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText('ʿAṣr: Hanafi'));
  expect(screen.getByRole('radio', { name: /· standard$/, checked: false })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Hanafi', checked: true })).toBeTruthy();
});

it('shows the selected calculation detail when requested', async () => {
  await render(<ChoiceRow label="ʿAṣr" options={MADHAB_OPTIONS} value="shafi"
    showDetail onChange={jest.fn()} />);
  expect(screen.getByText('Tidigare ʿAṣr')).toBeTruthy();
});

it('keeps the theme row compact and offers exactly three choices', async () => {
  await render(<ChoiceRow label="Tema" options={THEME_OPTIONS} value="system" onChange={jest.fn()} />);
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
  await fireEvent.press(screen.getByLabelText('Tema: System'));
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  expect(screen.getByRole('radio', { name: 'System', checked: true })).toBeTruthy();
});

it('does not reapply the active theme', async () => {
  const change = jest.fn();
  await render(<ChoiceRow label="Tema" options={THEME_OPTIONS} value="light" onChange={change} />);
  await fireEvent.press(screen.getByLabelText('Tema: Ljust'));
  await fireEvent.press(screen.getByRole('radio', { name: 'Ljust' }));
  expect(change).not.toHaveBeenCalled();
});

it('leaves mixed reminder settings unselected', async () => {
  const options = [{ value: '0', label: 'Vid bönetid' }, { value: '5', label: '5 min innan' }];
  await render(<ChoiceRow label="Tid" options={options} value={null} onChange={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText('Tid: Olika per bön'));
  expect(screen.getAllByRole('radio', { checked: false })).toHaveLength(2);
});
