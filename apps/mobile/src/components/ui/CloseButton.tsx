import { GlassRoundButton } from '@/components/nav/GlassRoundButton';
import { useColors } from '@/theme/useColors';
import { Icon } from './Icon';

export const CLOSE_LABEL = 'Stäng';

interface Props {
  onPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
  tint?: string;
}

export function CloseButton({ onPress, accessibilityLabel = CLOSE_LABEL, testID, tint }: Props) {
  const c = useColors();
  return (
    <GlassRoundButton
      target="inline"
      tint={tint ?? c.cardGlass}
      rim={c.hairline}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onPress={onPress}
      onAccessibilityEscape={onPress}
    >
      <Icon name="close" size={20} color={c.ink} accessibilityElementsHidden importantForAccessibility="no" />
    </GlassRoundButton>
  );
}
