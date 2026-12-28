import { StyleSheet, View } from 'react-native';

import { space } from '@/theme/tokens';
import { OptionGroup, type Option } from './OptionGroup';
import { Segments } from './Segments';
import { useCompactLayout } from './useCompactLayout';

export function SegmentedChoice<T extends string>({
  options, value, onChange,
}: {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const select = (next: T) => {
    if (next !== value) onChange(next);
  };

  // Native segments can't wrap. Radio rows keep both Moon modes readable.
  if (useCompactLayout()) {
    return <OptionGroup options={options} value={value} onChange={select} />;
  }

  return (
    <View style={styles.wrap}>
      <Segments options={options} value={value} onSelect={select} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.lg, paddingVertical: space.sm },
});
