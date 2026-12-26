// Material 3 for the Moon mode switch. Pass the app's selected scheme to
// the native host so its labels stay legible when the system theme differs.
import {
  Host,
  SegmentedButton,
  SingleChoiceSegmentedButtonRow,
  Text as ComposeText,
} from '@expo/ui/jetpack-compose';
import { useMemo } from 'react';

import { useActiveScheme } from '@/theme/useColors';
import { type Option } from './OptionGroup';
import { useSettingsColors } from './theme';

/** A Host needs an explicit height. Large-text layouts use OptionGroup instead. */
const CONTROL_HEIGHT = 44;

export function Segments<T extends string>({
  options,
  value,
  onSelect,
}: {
  options: readonly Option<T>[];
  value: T;
  onSelect: (value: T) => void;
}) {
  const colors = useSettingsColors();
  const segmentColors = useMemo(
    () => ({
      activeContainerColor: colors.accent,
      activeContentColor: colors.onAccent,
      activeBorderColor: colors.accent,
      inactiveContainerColor: colors.card,
      inactiveContentColor: colors.text,
      inactiveBorderColor: colors.handle,
    }),
    [colors],
  );
  return (
    <Host style={{ height: CONTROL_HEIGHT }} colorScheme={useActiveScheme()}>
      <SingleChoiceSegmentedButtonRow>
        {options.map((option) => (
          <SegmentedButton
            key={option.value}
            selected={option.value === value}
            onClick={() => onSelect(option.value)}
            colors={segmentColors}
          >
            {/* The Label slot is a Compose SLOT, not a React text node: a bare string
                child renders nothing and trips React Native's "Text strings must be
                rendered within a <Text> component" — which on a device looks like a
                segmented control with three blank segments. Caught on the emulator;
                the types accept the string, so only running it says so. */}
            <SegmentedButton.Label>
              <ComposeText>{option.label}</ComposeText>
            </SegmentedButton.Label>
          </SegmentedButton>
        ))}
      </SingleChoiceSegmentedButtonRow>
    </Host>
  );
}
