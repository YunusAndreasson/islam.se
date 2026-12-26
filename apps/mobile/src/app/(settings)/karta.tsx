import { ScrollView, StyleSheet } from 'react-native';

import { SettingSection } from '@/components/settings/SettingSection';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import { Toggle } from '@/components/settings/Toggle';
import { useSettings } from '@/lib/settings/context';
import { MAP_LAYERS } from '@/lib/settings/options';
import { subpage } from '@/theme/tokens';

export default function Karta() {
  const { settings, loaded, update } = useSettings();
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SettingsHeader title="Karta" />
      <SettingSection>
        {MAP_LAYERS.map(({ key, label }, index) => (
          <Toggle key={key} label={label} divider={index > 0} disabled={!loaded}
            value={settings[key]} onValueChange={(value) => update({ [key]: value })} />
        ))}
      </SettingSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: subpage,
});
