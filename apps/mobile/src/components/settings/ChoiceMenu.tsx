// The menu behind a ChoiceRow, on Android: Material 3's own, in the app's colours. The ready-made
// MenuView takes none, and marked the chosen row in Material's purple (pink in the dark theme)
// among switches and segments in the app's indigo. iOS keeps the system menu (./ChoiceMenu.ios).
import {
  Box,
  DropdownMenuGroup,
  DropdownMenuPopup,
  Host,
  Icon,
  RNHostView,
  SelectableDropdownMenuItem,
  Text as ComposeText,
} from '@expo/ui/jetpack-compose';
import { verticalScroll } from '@expo/ui/jetpack-compose/modifiers';
import { type ReactNode, type Ref, useImperativeHandle, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useActiveScheme } from '@/theme/useColors';
import { pressDelay } from './RowChrome';
import { useSettingsColors } from './theme';

export interface ChoiceMenuRef { show: () => void }
export interface ChoiceMenuProps {
  ref?: Ref<ChoiceMenuRef>;
  title: string;
  choices: readonly { id: string; title: string; on: boolean }[];
  onChoose: (id: string) => void;
  children: ReactNode;
}

// A copy of the check mark MenuView draws: the package does not export its own.
const CHECK = require('../../../assets/icons/check.xml');
// Clipped popups drop the status bar offset, so menus near the bottom come away from their row.
const POPUP = { clippingEnabled: false };

export function ChoiceMenu({ ref, choices, onChoose, children }: ChoiceMenuProps) {
  const c = useSettingsColors();
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({ show: () => setOpen(true) }), []);
  const itemColors = useMemo(() => ({
    textColor: c.text,
    containerColor: c.card,
    selectedContainerColor: c.accent,
    selectedTextColor: c.onAccent,
    selectedLeadingIconColor: c.onAccent,
  }), [c]);
  return (
    <View>
      <Host colorScheme={useActiveScheme()} matchContents>
        <Box>
          <RNHostView matchContents>
            {/* The row inside declares its own role, so this is only the touch. */}
            <Pressable onPress={() => setOpen(true)} android_disableSound focusable={false} accessible={false}
              unstable_pressDelay={pressDelay}
              style={({ pressed }) => pressed && { backgroundColor: c.accentSoft }}>
              {children}
            </Pressable>
          </RNHostView>
          <DropdownMenuPopup expanded={open} onDismissRequest={() => setOpen(false)} properties={POPUP}
            modifiers={[verticalScroll()]}>
            <DropdownMenuGroup containerColor={c.card} shapes={{ index: 0, count: 1 }}>
              {choices.map(({ id, title, on }, index) => (
                <SelectableDropdownMenuItem key={id} selected={on} colors={itemColors}
                  shapes={{ index, count: choices.length }}
                  onClick={() => { setOpen(false); onChoose(id); }}>
                  <SelectableDropdownMenuItem.Text><ComposeText>{title}</ComposeText></SelectableDropdownMenuItem.Text>
                  <SelectableDropdownMenuItem.SelectedLeadingIcon>
                    <Icon source={CHECK} size={20} />
                  </SelectableDropdownMenuItem.SelectedLeadingIcon>
                </SelectableDropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuPopup>
        </Box>
      </Host>
    </View>
  );
}
