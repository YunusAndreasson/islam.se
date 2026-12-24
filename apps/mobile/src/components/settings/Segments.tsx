// The segments themselves, on Android: Material 3's SingleChoiceSegmentedButtonRow. iOS has a
// file of its own (./Segments.ios) with SwiftUI's segmented Picker. Two files and not a
// Platform check in one, because Metro bundles whatever is imported: every iPhone would load
// 75 modules of Compose it can never run.
//
// ⚠️ THE HOST MUST BE TOLD WHICH SCHEME TO PAINT IN. A Host renders real SwiftUI / Compose,
// and left to itself that content reads the PHONE's appearance — not the app's Utseende
// override, which is the very setting this control exists to change. Lock the app to "Ljust"
// on a phone in dark mode and Material 3 picks its dark-scheme on-surface ink, a pale
// #a1a2ac, and paints it on the app's light paper: measured at 2.50:1, against 16.9:1 when
// the two agree. The unselected labels are legible only if you know what they say.
//
// It is the same failure as the navigation bar in app/_layout, from the same cause — a
// native surface defaulting to the OS while the app is somewhere else — and it will happen
// to every @expo/ui control added to this app. Pass `colorScheme`.
//
// ⚠️ AND, ON ANDROID, WHICH COLOURS. `colorScheme` only picks between Material's own light
// and dark baselines; it does not make them the app's. Left at the defaults the selected
// segment was Material's secondary-container — a grey-violet that is nowhere in this
// palette — inside Material's outline, which in the dark theme was a near-white hairline
// and the loudest stroke on the card. Two "selected" controls a row apart, the switch in
// the app's indigo and this in someone else's. The selected segment is now the accent
// fill every other chosen thing wears, and the outline is `handle` — the tier for the quiet
// edge of a control that must still be found, the same one a switch's off track wears. Not
// the card's hairline (a segment's edge says where to press, and 1.3:1 does not), and not
// an ink tier (in dark those are near-white, which is the stroke this replaced).
// iOS keeps the system segmented picker untouched — it is neutral.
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
