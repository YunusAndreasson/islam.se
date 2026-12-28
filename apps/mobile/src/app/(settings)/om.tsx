// Om appen — the app's identity page. Composed as a whole, not a list of facts:
//   1. MASTHEAD          — app icon + "islam.se" wordmark + the one poetic line that
//                          says what this is. Centred, editorial, no decorative box
//                          (a boxed/gradient hero was tried and rejected as un-modern).
//   2. INTEGRITET card   — the privacy promise, the one thing users genuinely care about.
//   3. Links card        — the islam.se site, and a store rating. Untitled: the two rows
//                          say what they are.
//   4. Imprint + credits — version colophon, then the legally-required map attribution
//                          (MapTiler TOS + OpenStreetMap ODbL) as quiet fine print.
//
// Deliberately NOT here: the old "Bygger på" card listing every open-source dependency
// (adhan / MapLibre / MapTiler / OpenStreetMap) as prominent rows. That read like a
// developer's manifest — no real user recognises those names. The attribution that's
// actually required now lives as one muted footnote at the very bottom, where map
// credits belong; everything above it is human-facing.
import { useEffect, useMemo, useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { setReporting, useReporting } from '@/lib/reporting';
import { Toggle } from '@/components/settings/Toggle';
import { NavRow } from '@/components/settings/NavRow';
import { SettingSection } from '@/components/settings/SettingSection';
import { Icon } from '@/components/ui/Icon';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import {
  ADHAN_URL,
  APP_VERSION,
  AWS_TERRAIN_URL,
  ISLAMSE_URL,
  MAPLIBRE_URL,
  MAPTILER_URL,
  OPENFREEMAP_URL,
  openUrl,
  OSM_URL,
  PRIVACY_URL,
  rateApp,
  readStoreEnvironmentLabel,
} from '@/lib/about';
import { TERRAIN_PROVIDER, TILES_PROVIDER } from '@/lib/map/nordicStyle';
import { type Palette, radius, space, subpage, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

const ICON = require('../../../assets/images/icon.png');

export default function Om() {
  // »Testversion« in the colophon on a TestFlight build, so a tester's screenshot says which
  // build it came from. Async on iOS (StoreKit's AppTransaction), null everywhere else.
  const [storeLabel, setStoreLabel] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void readStoreEnvironmentLabel().then((next) => {
      if (live) setStoreLabel(next);
    });
    return () => {
      live = false;
    };
  }, []);

  const c = useColors();
  const consent = useReporting();
  function change(kind: 'usage' | 'diagnostics', enabled: boolean) {
    if (!setReporting(kind, enabled)) {
      Alert.alert('Valet kunde inte sparas', enabled
        ? 'Delningen är fortfarande avstängd. Försök igen senare.'
        : 'Delningen är avstängd tills appen startas om. Försök spara igen senare.');
    }
  }
  const styles = useMemo(() => makeStyles(c), [c]);
  // The active tile provider is credited explicitly — MapTiler's TOS requires it when
  // their tiles are bundled; OpenFreeMap is credited when it's the fallback. OSM is
  // always credited (both providers ship OpenStreetMap data, ODbL requires it).
  const tile =
    TILES_PROVIDER === 'maptiler'
      ? { name: 'MapTiler', url: MAPTILER_URL }
      : { name: 'OpenFreeMap', url: OPENFREEMAP_URL };
  // The hillshade reads real elevation tiles. On the MapTiler path those come from the
  // same house as the vector tiles, so the credit above already covers them; on the
  // key-less path they come from AWS Terrain Tiles, which is nobody else's data and
  // gets its own clause.
  const terrain = TERRAIN_PROVIDER === 'aws' ? { name: 'AWS Terrain Tiles', url: AWS_TERRAIN_URL } : null;

  return (
    <View style={styles.screen}>
      {/* Pushed in from Settings — back returns to the Settings sheet. */}
      <SettingsHeader title="Om appen" />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Masthead: the app's mark + name, then the one line that says what it is.
            This is the page's identity and its title in one — no separate "Om appen"
            heading, which would only echo it. */}
        <View style={styles.masthead}>
          <Image source={ICON} style={styles.icon} accessibilityIgnoresInvertColors />
          <Text accessibilityRole="header" style={styles.wordmark}>islam.se</Text>
          <Text style={styles.tagline}>
            En karta över Sveriges bönetider, ritad efter solens gång över landet.
          </Text>
        </View>

        <SettingSection title="Integritet">
          {/* Shield + paragraph reads as one block: the icon is a small leading
              visual mark that gives the privacy promise the weight it deserves. */}
          <View style={styles.integrityRow}>
            <Icon
              name="shieldCheck"
              accessibilityElementsHidden
              importantForAccessibility="no"
              size={22}
              color={c.accent}
              style={styles.integrityIcon}
            />
            <Text style={styles.integrityBody}>
              Bönetider och qibla räknas ut på din telefon. Statistik och felrapporter
              delas bara om du slår på det.
            </Text>
          </View>
          <Toggle divider label="Dela användningsstatistik"
            description="Hjälp oss förbättra appen. Mixpanel får veta vilka funktioner du använder och kan uppskatta din ort utifrån IP-adressen."
            value={consent.usageSince !== null} onValueChange={value => change('usage', value)} />
          <Toggle divider label="Dela felrapporter"
            description="Hjälp oss hitta fel. Sentry får uppgifter om appsessioner, krascher och vilka skärmar du besökte före ett fel."
            value={consent.diagnostics} onValueChange={value => change('diagnostics', value)} />
          <NavRow label="Integritetspolicy" variant="external" role="link" divider onPress={() => openUrl(PRIVACY_URL)} />
        </SettingSection>

        <SettingSection>
          <NavRow
            variant="external"
            role="link"
            label="Besök islam.se"
            onPress={() => openUrl(ISLAMSE_URL)}
          />
          <NavRow label="Betygsätt appen" variant="external" role="link" onPress={rateApp} divider />
        </SettingSection>

        <Text style={styles.colophon}>islam.se · Version {APP_VERSION}{storeLabel ? ` · ${storeLabel}` : ''}</Text>

        {/* The required map attribution, as quiet fine print (where map credits belong).
            The provider names link out for anyone curious, but they read as a footnote,
            not a feature. */}
        <Text style={styles.credits}>
          Kartdata{' '}
          <Text style={styles.creditsLink} accessibilityRole="link" onPress={() => openUrl(OSM_URL)}>
            © OpenStreetMaps bidragsgivare
          </Text>
          , kartbilder från{' '}
          <Text style={styles.creditsLink} accessibilityRole="link" onPress={() => openUrl(tile.url)}>
            {tile.name}
          </Text>
          {terrain && (
            <>
              , höjddata från{' '}
              <Text style={styles.creditsLink} accessibilityRole="link" onPress={() => openUrl(terrain.url)}>
                {terrain.name}
              </Text>
            </>
          )}
          . Bönetider med{' '}
          <Text style={styles.creditsLink} accessibilityRole="link" onPress={() => openUrl(ADHAN_URL)}>
            adhan
          </Text>
          , karta med{' '}
          <Text style={styles.creditsLink} accessibilityRole="link" onPress={() => openUrl(MAPLIBRE_URL)}>
            MapLibre
          </Text>
          .
        </Text>
      </ScrollView>
    </View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.paper },
    content: subpage,

    // --- Masthead -------------------------------------------------------
    masthead: { alignItems: 'center', paddingTop: space.lg, paddingBottom: space.xl },
    // The app icon as a rounded chip — the recognisable identity mark. A hairline
    // ring tidies its edge against the warm paper.
    icon: {
      width: 72,
      height: 72,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.hairline,
    },
    wordmark: { ...type.title, color: c.ink, marginTop: space.md },
    // The poetic one-liner — what it is. Centred, muted, held to a comfortable measure
    // so it reads as a subtitle under the wordmark rather than running edge to edge.
    tagline: {
      ...type.callout,
      color: c.inkMuted,
      textAlign: 'center',
      lineHeight: 22,
      marginTop: space.sm,
      maxWidth: 320,
    },

    // --- Integritet -----------------------------------------------------
    integrityRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
      gap: space.md,
    },
    integrityIcon: { marginTop: 1 },
    integrityBody: { ...type.body, color: c.ink, flex: 1 },

    // --- Imprint + credits ----------------------------------------------
    colophon: {
      ...type.micro,
      color: c.inkFaint,
      textAlign: 'center',
      marginTop: space.md,
    },
    // Required map attribution as fine print: smaller + fainter than the colophon, so it
    // reads as a legal footnote rather than content. Links are muted ink (not accent) so
    // they stay quiet.
    credits: {
      ...type.micro,
      color: c.inkFaint,
      textAlign: 'center',
      lineHeight: 17,
      marginTop: space.sm,
      paddingHorizontal: space.md,
    },
    creditsLink: { color: c.inkMuted },
  });
}
