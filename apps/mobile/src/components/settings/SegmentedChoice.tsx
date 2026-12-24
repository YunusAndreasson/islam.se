// Native segmented choices when the available width and text size fit their labels.
// Compact screens and large text use full-width radio rows with wrapping labels.
// The segments themselves are the platform's own control: SwiftUI on iOS (./Segments.ios),
// Material 3 on Android (./Segments).
//
// A DESCRIPTION, IF AN OPTION CARRIES ONE, is rendered below the control and follows the
// selection — the segmented-control-plus-footnote pattern — because a segment fits a word
// and nothing else. No option set passed here has one today (Utseende's three labels say
// everything they need to). The branch stays because the alternative is worse than dead
// code: `Option.description` is the shared type OptionGroup renders, so a set that does
// carry descriptions — MADHAB_OPTIONS, say, where the line is what tells a reader which
// madhhab they are choosing — would lose them silently rather than visibly.
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { space, type } from '@/theme/tokens';
import { OptionGroup, type Option } from './OptionGroup';
import { Segments } from './Segments';
import { useCompactLayout } from './useCompactLayout';
import { cardHeaderStyle, type SettingsColors, useSettingsColors } from './theme';

export function SegmentedChoice<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the control when the card it sits in holds more than this one thing.
   *  A segmented row is the one control here that cannot label itself — the section
   *  title used to do that job, and on a shared card there is no longer a title per
   *  control. Same `type.label` header shape the in-card SubGroups on Påminnelser use,
   *  so a labelled segment and a labelled sound list read as one family. */
  label?: string;
}) {
  const colors = useSettingsColors();
  const compact = useCompactLayout();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const description = options.find((o) => o.value === value)?.description;
  // NO haptic here, deliberately — see lib/haptics' policy block. OptionGroup ticks because
  // it is a control this app drew and must therefore feed back itself; a SwiftUI segmented
  // Picker and a Material 3 SingleChoiceSegmentedButtonRow already produce the platform's
  // own selection feedback, and adding ours on top would double it. Same exclusion the
  // Switch inside Toggle falls under.
  const select = (next: T): void => {
    if (next === value) return;
    onChange(next);
  };

  // Native segments cannot grow vertically or wrap their labels reliably. Use
  // the same choice rows as other settings when text needs more room. The label rides
  // along: the rows name the OPTIONS, never the setting they belong to.
  if (compact) {
    return (
      <>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        <OptionGroup options={options} value={value} onChange={select} />
      </>
    );
  }

  return (
    <>
      {/* Outside `wrap`, which carries its own horizontal inset — nesting the label in it
          would indent the header one step further than every other card header. */}
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.wrap}>
      <Segments options={options} value={value} onSelect={select} />
      {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
    </>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    // Matches OptionGroup's row inset so a section mixing the two keeps one left edge.
    wrap: { paddingHorizontal: space.lg, paddingVertical: space.sm },
    // Mirrors SettingSection's own card header (type.label) and the in-card SubGroup
    // titles on Påminnelser, so a labelled control inside a shared card sits at the same
    // rhythm as a titled one.
    label: cardHeaderStyle(colors),
    description: { ...type.caption, color: colors.textMuted, marginTop: space.xs },
  });
}
