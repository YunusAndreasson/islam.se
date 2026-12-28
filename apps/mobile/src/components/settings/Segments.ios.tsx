// The segments themselves, on iOS: SwiftUI's segmented Picker. See ./Segments for why the
// two platforms have a file each, and why the Host must be told its scheme.
import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';

import { useActiveScheme } from '@/theme/useColors';
import { type Option } from './OptionGroup';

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
  return (
    <Host
      style={{ height: CONTROL_HEIGHT }}
      colorScheme={useActiveScheme()}
      matchContents={{ vertical: false, horizontal: false }}
      // The host is a fixed CONTROL_HEIGHT and the segmented picker is shorter. Since
      // @expo/ui 58 a Host top-aligns its content by default, which would leave the
      // segments riding the top edge with the slack below them.
      alignment="center"
    >
      <Picker
        selection={value}
        onSelectionChange={(next) => onSelect(next)}
        modifiers={[pickerStyle('segmented')]}
      >
        {options.map((option) => (
          <Text key={option.value} modifiers={[tag(option.value)]}>
            {option.label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}
