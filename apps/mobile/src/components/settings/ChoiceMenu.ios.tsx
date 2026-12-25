// The system's own menu. Android has a file of its own (./ChoiceMenu), for the same two reasons
// as ./Segments: what Metro bundles, and whose colours the control wears.
import { MenuView } from '@expo/ui/community/menu';

import { useActiveScheme } from '@/theme/useColors';
import type { ChoiceMenuProps } from './ChoiceMenu';

export type { ChoiceMenuRef } from './ChoiceMenu';

export function ChoiceMenu({ ref, title, choices, onChoose, children }: ChoiceMenuProps) {
  return (
    <MenuView ref={ref} colorScheme={useActiveScheme()} title={title}
      actions={choices.map(({ id, title, on }) => ({ id, title, state: on ? 'on' : 'off' }))}
      onPressAction={({ nativeEvent }) => onChoose(nativeEvent.event)}>
      {children}
    </MenuView>
  );
}
