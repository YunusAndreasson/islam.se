import { touchTarget } from '@/theme/touch';
import { useEffect, useMemo, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChoiceRow } from '@/components/settings/ChoiceRow';
import { PreviewStrip } from '@/components/settings/PreviewStrip';
import { SettingSection } from '@/components/settings/SettingSection';
import { Stepper } from '@/components/settings/Stepper';
import { useSettingsColors, type SettingsColors } from '@/components/settings/theme';
import { useCompactLayout } from '@/components/settings/useCompactLayout';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import { hapticLight } from '@/lib/haptics';
import { useLocation } from '@/lib/location/context';
import { PRAYER_LABELS, PRAYER_ORDER } from '@/lib/prayer-times';
import { autoRule, ruleDecides } from '@/lib/settings/high-latitude';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { useSettings } from '@/lib/settings/context';
import {
  HIGHLAT_OPTIONS,
  MADHAB_OPTIONS,
  METHOD_OPTIONS,
  POLAR_OPTIONS,
  ROUNDING_OPTIONS,
  SHAFAQ_OPTIONS,
  signedMinutes,
} from '@/lib/settings/options';
import { DEFAULT_SETTINGS, PRAYER_ADJUSTMENT_MAX, PRAYER_ADJUSTMENT_MIN } from '@/lib/settings/types';
import { usePrayerPreview } from '@/lib/settings/usePrayerPreview';
import { zonePrayerDate } from '@/lib/zone-time';
import { space, type } from '@/theme/tokens';

const ZERO_ADJUSTMENTS = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 } as const;

export default function Berakning() {
  const scrollPreview = useCompactLayout();
  const { settings, update: save } = useSettings();
  const [original, setOriginal] = useState<typeof settings>();
  const [edit, setEdit] = useState(0);
  function update(patch: Parameters<typeof save>[0]) {
    // Capture hydrated settings immediately before the first change.
    setOriginal(previous => previous ?? settings);
    save(patch);
    setEdit(n => n + 1);
  }
  useEffect(() => {
    if (!edit) return;
    const timeout = setTimeout(() => setEdit(0), 4000);
    return () => clearTimeout(timeout);
  }, [edit]);
  const { coords, label } = useLocation();
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isFocused = useIsFocused();
  const now = useSettingsClock(isFocused);
  const preview = usePrayerPreview(coords, label, settings, now, edit ? original : undefined);
  // Why a change of method can leave Fajr and ʿIshāʾ standing: at these latitudes the rule
  // below often decides them. The strip above names the place, so the sentence does not.
  const decided = ruleDecides(coords, zonePrayerDate(now.getTime()), settings);
  const byRule = (['fajr', 'isha'] as const).filter((key) => decided[key]).map((key) => PRAYER_LABELS[key]);
  const twilightNote = [
    byRule.length > 0 && `I dag bestäms ${byRule.join(' och ')} av regeln för höga breddgrader, inte av metodens vinkel.`,
    settings.polarCircleResolution === 'unresolved' && 'Under midnattssolen kan Fajr och ʿIshāʾ stå utan tid.',
  ].filter(Boolean).join(' ');
  const auto = autoRule(coords);
  const autoDetail = HIGHLAT_OPTIONS.find((o) => o.value === auto)!.label.toLowerCase();
  // "Återställ alla" only appears when something is actually set — keeps the panel
  // quiet on first visit, surfaces an escape hatch once the user has fiddled.
  const hasAdjustments = PRAYER_ORDER.some((k) => settings.adjustments[k] !== 0);

  return (
    <View style={styles.screen}>
      <SettingsHeader title="Beräkning" />
      {!scrollPreview && <View style={styles.pinned}>
        <PreviewStrip preview={preview} />
      </View>}
      <ScrollView contentContainerStyle={styles.content}>
        {scrollPreview && <PreviewStrip preview={preview} />}

        <SettingSection>
          <ChoiceRow label="Metod" showDetail options={METHOD_OPTIONS}
            value={settings.calculationMethod} standard={DEFAULT_SETTINGS.calculationMethod}
            onChange={(calculationMethod) => update({ calculationMethod })} />
          <ChoiceRow divider label={PRAYER_LABELS.asr} showDetail options={MADHAB_OPTIONS}
            value={settings.madhab} standard={DEFAULT_SETTINGS.madhab}
            onChange={(madhab) => update({ madhab })} />
          {settings.calculationMethod === 'MoonsightingCommittee' && (
            <ChoiceRow divider label="Shafaq" showDetail options={SHAFAQ_OPTIONS}
              value={settings.shafaq} standard={DEFAULT_SETTINGS.shafaq}
              onChange={(shafaq) => update({ shafaq })} />
          )}
          <ChoiceRow divider label="Avrundning" options={ROUNDING_OPTIONS}
            value={settings.rounding} standard={DEFAULT_SETTINGS.rounding}
            onChange={(rounding) => update({ rounding })} />
        </SettingSection>

        <SettingSection title="Fajr och ʿIshāʾ" footnote={twilightNote}>
          <ChoiceRow label="Höga breddgrader" showDetail
            options={HIGHLAT_OPTIONS.map((o) => o.value === 'auto' ? { ...o, description: `Här: ${autoDetail}` } : o)}
            value={settings.highLatitudeRule} standard={DEFAULT_SETTINGS.highLatitudeRule}
            onChange={(highLatitudeRule) => update({ highLatitudeRule })} />
          <ChoiceRow divider label="Polcirkeln" options={POLAR_OPTIONS}
            value={settings.polarCircleResolution} standard={DEFAULT_SETTINGS.polarCircleResolution}
            onChange={(polarCircleResolution) => update({ polarCircleResolution })} />
        </SettingSection>

        <SettingSection title="Egna justeringar">
          {PRAYER_ORDER.map((key, i) => (
            <Stepper
              key={key}
              label={PRAYER_LABELS[key]}
              value={settings.adjustments[key]}
              divider={i > 0}
              min={PRAYER_ADJUSTMENT_MIN}
              max={PRAYER_ADJUSTMENT_MAX}
              format={signedMinutes}
              // Functional patch: a burst of stepper taps lands in ONE React batch, and a
              // spread of this render's `settings.adjustments` would make each write undo
              // the one before it.
              onChange={(v) => update((prev) => ({ adjustments: { ...prev.adjustments, [key]: v } }))}
            />
          ))}
          {hasAdjustments ? (
            <Pressable
              onPress={() => {
                hapticLight();
                update({ adjustments: { ...ZERO_ADJUSTMENTS } });
              }}
              accessibilityRole="button"
              accessibilityLabel="Återställ alla justeringar"
              style={({ pressed }) => [styles.resetRow, pressed && styles.resetPressed]}
            >
              <Text style={styles.resetText}>Återställ alla</Text>
            </Pressable>
          ) : null}
        </SettingSection>
      </ScrollView>
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: space.lg, paddingBottom: space.xxxl + space.lg },
    // The pinned verifier reads as chrome, not as the first card of the list: it sits on
    // the screen ground (no card fill) and a hairline draws the line under it that the
    // scrolling content passes beneath.
    pinned: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.separator,
    },
    // Foot-of-section "Återställ alla" — accent verb on the card's separator
    // hairline, centered so it reads as a row affordance, not a left-anchored
    // setting label.
    resetRow: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.separator,
      paddingVertical: space.md,
      paddingHorizontal: space.lg,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: touchTarget,
    },
    resetPressed: { backgroundColor: colors.accentSoft },
    resetText: { ...type.body, color: colors.accent },
  });
}
