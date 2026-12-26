// Beat one: the place.
//
// The first frame a new reader sees. The map behind it carries the name (FirstMapTitle,
// »Bönetider i Sverige«) and is already showing a prayer line crossing the country; this
// asks the one question the rest depends on. Two real answers of the same kind (my position,
// or a town from the list) and nothing else: no method, no reminders, no explanation of the
// map. The next beat explains it with the reader's own town.
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { PlacePicker } from '@/components/settings/PlacePicker';
import { formatCoords } from '@/lib/coordinates';
import { useSettings } from '@/lib/settings/context';
import { openSystemSettings, openSystemSettingsLabel } from '@/lib/system-settings';
import { space } from '@/theme/tokens';

import { BeatLead, BeatNote, BeatTitle } from '../parts';
import type { useFirstRunPlace } from '../useFirstRunPlace';

export function PlaceBeat({ place, searching, onSearch, current, onKeep }: {
  place: ReturnType<typeof useFirstRunPlace>;
  /** The town list is open. It takes the whole surface: a keyboard needs the room. */
  searching: boolean;
  onSearch: (open: boolean) => void;
  /** The place already chosen (back from a later beat, or a replay), or null. */
  current: string | null;
  /** Go on with `current`. */
  onKeep: () => void;
}) {
  const { settings } = useSettings();

  if (searching) {
    return (
      <View style={styles.search}>
        <BeatTitle compact>Sök ort</BeatTitle>
        {/* A tap that could not be saved says so here, where the tap was. */}
        {!!place.error && <BeatNote live tone="ink">{place.error}</BeatNote>}
        <PlacePicker plain selected={settings.manualLocation} onPick={p => void place.pick(p)} />
      </View>
    );
  }

  if (place.travelFix) {
    const fix = place.travelFix;
    return (
      <View style={styles.beat}>
        <View style={styles.message}>
          <BeatTitle compact>Använda den här platsen?</BeatTitle>
          <BeatLead>
            {place.abroad ? 'Din plats ligger utanför Sverige.' : 'Din plats har ändrats.'}
            {' '}{formatCoords(fix)}
          </BeatLead>
        </View>
        {!!place.error && <BeatNote live tone="ink">{place.error}</BeatNote>}
        <View style={styles.actions}>
          <Button label="Använd platsen" onPress={() => void place.acceptFix(fix)} />
          <Button tone="second" icon="search" label="Sök ort" onPress={() => { place.declineFix(); onSearch(true); }} />
        </View>
      </View>
    );
  }

  const locate = (
    <Button
      tone={current ? 'plain' : 'filled'}
      icon="myLocation"
      label={place.locating ? 'Hämtar plats…' : 'Använd min plats'}
      busy={place.locating}
      onPress={() => void place.locate()}
    />
  );
  return (
    <View style={styles.beat}>
      {/* The masthead above the map has already said what this is; the title is the whole ask. */}
      <BeatTitle compact>Välj ort</BeatTitle>
      {place.blocked && (
        <View>
          <BeatNote live tone="ink">Appen har inte tillgång till din plats.</BeatNote>
          <Button tone="plain" style={styles.link} trailingIcon="externalLink" label={openSystemSettingsLabel()} onPress={openSystemSettings} />
        </View>
      )}
      {!!place.error && <BeatNote live tone="ink">{place.error}</BeatNote>}
      {current ? (
        <View style={styles.actions}>
          <Button label={`Fortsätt med ${current}`} onPress={onKeep} />
          <View style={styles.pair}>
            {!place.blocked && locate}
            <Button tone="plain" icon="search" label="Byt ort" onPress={() => onSearch(true)} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          {!place.blocked && locate}
          <Button tone={place.blocked ? 'filled' : 'second'} icon="search" label="Sök ort" onPress={() => onSearch(true)} />
        </View>
      )}
      <BeatNote tone="muted" style={styles.promise}>Din plats lämnar aldrig telefonen.</BeatNote>
    </View>
  );
}

const styles = StyleSheet.create({
  beat: { gap: space.lg },
  message: { gap: space.sm },
  actions: { gap: space.xs },
  pair: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', columnGap: space.lg },
  // Out by the button's own padding, so its words start where the text above does.
  link: { alignSelf: 'flex-start', marginLeft: -space.xs },
  promise: { textAlign: 'center' },
  search: { flex: 1, gap: space.md },
});
