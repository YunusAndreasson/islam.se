// Rapportera fel — the mosque correction form, opened from MosqueCard.
//
// The dataset is a snapshot and the person standing outside a closed mosque is the only
// one who knows it. This screen is the shortest honest path from "that's wrong" to a
// triageable report, and it is built out of the app's existing parts rather than a new
// visual language: the settings card (SettingSection), the settings radio list
// (OptionGroup), the sheet's own top bar (ModalBar) and the tokens. Familiar beats novel
// — the user has filled this exact shape in a hundred other apps.
//
// The composition, and why each piece earns its place:
//
//   1. CONTEXT CARD   The mosque, read-only. The form is reached from a map tap, so
//                     naming the subject removes any doubt about what is being corrected.
//   2. REASON         A radio list, not a text box. Recognition over recall, and it makes
//                     every report machine-sortable at the far end.
//   3. FREE TEXT      Its label and placeholder come FROM the chosen reason: "Vad är rätt
//                     adress?" rather than a generic "describe the problem". This is the
//                     whole difference between a report that can be applied and one that
//                     says "the address is wrong" without containing an address.
//   4. E-POST         Optional, and says plainly why it is being asked for.
//   5. "Det här skickas"  The exact payload, spelled out. The user never has to trust a
//                     claim about what leaves the device — they can read it.
//   6. SKICKA         One primary action, disabled until the form is valid, with a
//                     visible in-flight state and a real success screen.
//
// Failure never loses work: an error keeps everything typed and offers the button again.
import { useCanGoBack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInstance,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OptionGroup } from '@/components/settings/OptionGroup';
import { Icon } from '@/components/ui/Icon';
import { SettingSection } from '@/components/settings/SettingSection';
import { useCloseRoute } from '@/components/nav/useCloseRoute';
import { ModalBar, ModalTitle } from '@/components/ui/ModalBar';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { useHapticFeedback } from '@/lib/useHapticFeedback';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { formatMosqueAddress, locationLabel, mosqueById } from '@/lib/mosques';
import {
  buildReportPayload,
  MAX_DESCRIPTION,
  REASONS,
  reasonSpec,
  submitMosqueReport,
  validateReport,
  type ReportReason,
} from '@/lib/mosques/report';
import { type Palette, radius, space, type } from '@/theme/tokens';
import { usePendingBack } from '@/components/nav/usePendingBack';
import { useReadingColumn } from '@/theme/window-layout';
import { useColors } from '@/theme/useColors';

// The counter is noise until the limit is actually in reach; 4000 characters is far more
// than anyone writes here, so it stays hidden for every realistic report.
const COUNTER_FROM = MAX_DESCRIPTION - 400;

// What happens to an address the reader gives us. Stated wherever the field is, in every
// state the field can be in — a retention promise that blinks out while the value is being
// typed is not a promise.
const EMAIL_DISCLOSURE =
  'Frivilligt. Vi skriver bara om vi behöver fråga dig något, och raderar adressen när rättelsen är klar.';

type Phase = { state: 'editing'; error?: string } | { state: 'sending' } | { state: 'sent' };

export default function MoskeRattelse() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const mosque = typeof id === 'string' ? mosqueById(id) : undefined;
  const c = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
      <ModalBar />
      <MosqueReport key={mosque?.id} mosque={mosque} />
    </SafeAreaView>
  );
}

function MosqueReport({ mosque }: { mosque: ReturnType<typeof mosqueById> }) {
  const close = useCloseRoute();
  const column = useReadingColumn();
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);

  const [reason, setReason] = useState<ReportReason | null>(null);
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState('');
  const [phase, setPhase] = useState<Phase>({ state: 'editing' });
  const beginFeedback = useHapticFeedback();
  const submitting = useRef(false);
  const [discarded, setDiscarded] = useState(false);

  // A swipe down, the ✕ or Android Back would otherwise throw away what the reader typed
  // without a word. Only typed text counts: a picked reason is one tap to redo and not worth
  // a dialog. A report on its way is held too, whatever is in it: closed then, a send that
  // fails has no screen left to say so on.
  // `discarded` turns the guard off in the same render as `repeat()` lets the close through.
  const sending = phase.state === 'sending';
  const typed = description.trim() !== '' || email.trim() !== '';
  const held = !discarded && (sending || (phase.state === 'editing' && typed));
  // A cold deep link can have no route underneath it. Replacing it goes
  // through the same discard confirmation as the close button.
  const canGoBack = useCanGoBack();
  usePendingBack(held && !canGoBack, close);
  usePreventRemove(held, ({ repeat }) => {
    const leave = () => {
      setDiscarded(true);
      repeat();
    };
    if (sending) {
      Alert.alert('Rättelsen skickas fortfarande', 'Stänger du nu får du inte veta om den kom fram.', [
        { text: 'Vänta', style: 'cancel' },
        { text: 'Stäng ändå', style: 'destructive', onPress: leave },
      ]);
      return;
    }
    Alert.alert('Släng rättelsen?', undefined, [
      { text: 'Fortsätt skriva', style: 'cancel' },
      { text: 'Släng', style: 'destructive', onPress: leave },
    ]);
  });

  useAnnouncement(phase.state === 'editing' ? phase.error : null);
  // Sending replaces the whole form, the button a screen reader stood on included. Take its
  // focus to what came instead.
  const thanks = useRef<TextInstance>(null);
  const sent = phase.state === 'sent';
  useEffect(() => {
    if (!sent) return;
    const frame = requestAnimationFrame(() => {
      if (thanks.current) AccessibilityInfo.sendAccessibilityEvent(thanks.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [sent]);

  // A stale deep link, or a mosque dropped from the dataset between OTA updates. A quiet
  // dead end beats a crash, and the bar still gets the user out.
  if (!mosque) {
    return (
      <View style={styles.missing}>
        <Text style={styles.missingText}>Moskén kunde inte hittas.</Text>
      </View>
    );
  }

  const address = formatMosqueAddress(mosque);
  const spec = reason ? reasonSpec(reason) : null;
  const check = reason === null ? null : validateReport(reason, description, email);
  const valid = check?.ok === true;
  const pendingField = check?.ok === false ? check.field : null;

  const submit = async (): Promise<void> => {
    // Two presses can reach the same render before the disabled state commits.
    if (!reason || !valid || submitting.current) return;
    const feedback = beginFeedback();
    submitting.current = true;
    setPhase({ state: 'sending' });
    const result = await submitMosqueReport(
      buildReportPayload(mosque, reason, description, email),
    );
    if (result.ok) {
      // An outcome the user asked for has landed — the one thing the haptics policy
      // reserves a success buzz for.
      setPhase({ state: 'sent' });
      feedback(hapticSuccess);
      // The reason only: the mosque is a place, and no place goes to Mixpanel.
      void analytics.track(ANALYTICS_EVENTS.MOSQUE_REPORT_SENT, { reason });
      return;
    }
    // Everything typed survives: the same values are still in state, so the form
    // re-renders exactly as it was with the reason for the failure above the button.
    submitting.current = false;
    setPhase({ state: 'editing', error: result.message });
    feedback(hapticWarning);
  };

  if (sent) {
    return (
      <View style={styles.done}>
        <View style={styles.doneMark}>
          <Icon name="check" size={30} color={c.onAccent} />
        </View>
        <Text ref={thanks} accessibilityRole="header" style={styles.doneTitle}>Tack</Text>
        {/* Honest about what happens next: a person reads it, and the map does not
            change today. Promising an instant fix would be a lie the user could check. */}
        <Text style={styles.doneBody}>
          Vi läser varje rättelse och uppdaterar kartan när uppgiften är bekräftad.
        </Text>
        <Pressable
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Stäng"
          style={({ pressed }) => [styles.submit, pressed && styles.submitPressed]}
        >
          <Text style={styles.submitText}>Stäng</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.flex, column]}
      // Edge-to-edge Android does not resize this sheet above the IME, so its space is
      // reserved here. Not on iOS: the padding is measured from the top of the screen and
      // the sheet starts below it, which left the last field partly covered. The scroll
      // view's own insets know where the sheet stands.
      behavior="padding"
      enabled={Platform.OS === 'android'}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        <ModalTitle>Rapportera fel</ModalTitle>

        {/* What is being corrected. Read-only — this screen fixes the dataset, it does
            not let anyone rewrite a record in place. */}
        <SettingSection title="Moskén">
          <View style={styles.subject}>
            <Text style={styles.subjectName}>{mosque.name}</Text>
            <Text style={styles.subjectMeta}>{locationLabel(mosque)}</Text>
            {address ? <Text style={styles.subjectMeta}>{address}</Text> : null}
          </View>
        </SettingSection>

        <SettingSection title="Vad stämmer inte?" footnote={reason ? undefined : 'Välj ett alternativ för att kunna skicka.'}>
          <OptionGroup
            options={REASONS.map((r) => ({ value: r.value, label: r.label }))}
            value={reason}
            onChange={(next) => {
              setReason(next);
              // Clear a stale validation message: it was about the previous reason's
              // requirements, which no longer apply.
              if (phase.state === 'editing' && phase.error) setPhase({ state: 'editing' });
            }}
          />
        </SettingSection>

        {/* The text field appears only once a reason is chosen — until then there is no
            honest question to put above it. */}
        {spec ? (
          <SettingSection
            title={spec.prompt}
            footnote={
              spec.requiresText
                ? pendingField === 'description'
                  ? 'Behövs för att vi ska kunna rätta uppgiften.'
                  : undefined
                : 'Frivilligt.'
            }
          >
            <TextInput
              testID="mosque-report-description"
              style={styles.textArea}
              value={description}
              onChangeText={setDescription}
              placeholder={spec.placeholder}
              placeholderTextColor={c.inkFaint}
              cursorColor={c.accent}
              selectionHandleColor={c.accent}
              multiline
              textAlignVertical="top"
              maxLength={MAX_DESCRIPTION}
              editable={!sending}
              accessibilityLabel={spec.prompt}
            />
            {description.length > COUNTER_FROM ? (
              <Text style={styles.counter}>
                {description.length} / {MAX_DESCRIPTION}
              </Text>
            ) : null}
          </SettingSection>
        ) : null}

        <SettingSection
          title="Din e-post"
          // The correction JOINS the disclosure, it does not replace it. Swapping it out
          // removed the promise about what happens to the address for every keystroke of
          // a half-typed one — that is, for exactly as long as the reader is still
          // deciding whether to hand it over.
          footnote={
            check?.ok === false && check.field === 'email'
              ? `${check.message} ${EMAIL_DISCLOSURE}`
              : EMAIL_DISCLOSURE
          }
        >
          <TextInput
            testID="mosque-report-email"
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="namn@exempel.se"
            placeholderTextColor={c.inkFaint}
            cursorColor={c.accent}
            selectionHandleColor={c.accent}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            autoCapitalize="none"
            autoCorrect={false}
            inputMode="email"
            editable={!sending}
            accessibilityLabel="Din e-postadress, frivillig"
          />
        </SettingSection>

        {/* The transparency beat. The app's whole promise is that it keeps to itself, so
            the one screen that sends anything says exactly what — including what it does
            NOT send, which is the part a user cannot otherwise verify. */}
        <SettingSection title="Det här skickas">
          <View style={styles.disclosure}>
            <Text style={styles.disclosureBody}>
              Moskéns namn och id, kommun och län, adressen som visas i appen, vad du valt
              ovan, din text{email.trim() ? ', din e-postadress' : ''} och appens version.
            </Text>
            <Text style={styles.disclosureBody}>
              Din plats skickas inte. Rättelsen går till islam.se och används bara för att
              rätta kartan.
            </Text>
          </View>
        </SettingSection>

        {phase.state === 'editing' && phase.error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Icon name="errorOutline" size={18} color={c.highlightText} />
            <Text style={styles.errorText}>{phase.error}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={() => void submit()}
          disabled={!valid || sending}
          accessibilityRole="button"
          accessibilityLabel="Skicka rättelse"
          accessibilityState={{ disabled: !valid || sending, busy: sending }}
          style={({ pressed }) => [
            styles.submit,
            (!valid || sending) && styles.submitDisabled,
            pressed && styles.submitPressed,
          ]}
        >
          {sending ? (
            <>
              <ActivityIndicator size="small" color={c.onAccent} />
              <Text style={styles.submitText}>Skickar…</Text>
            </>
          ) : (
            <Text style={styles.submitText}>Skicka rättelse</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    flex: { flex: 1 },
    // No top padding — see the note on `content` in installningar.tsx: one title line for every sheet.
    content: { paddingHorizontal: space.lg, paddingBottom: space.xxxl + space.lg },

    missing: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
    missingText: { ...type.body, color: c.inkMuted, textAlign: 'center' },

    // --- Subject card ----------------------------------------------------
    subject: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: 2 },
    subjectName: { ...type.bodyStrong, color: c.ink },
    subjectMeta: { ...type.caption, color: c.inkMuted },

    // --- Inputs ----------------------------------------------------------
    // Borderless inside the card: SettingSection already draws the frame, so a second
    // border would box a box. Matches the row rhythm of the settings controls.
    input: {
      ...type.body,
      color: c.ink,
      minHeight: 48,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    textArea: {
      ...type.body,
      color: c.ink,
      minHeight: 108,
      paddingHorizontal: space.lg,
      paddingTop: space.sm,
      paddingBottom: space.md,
    },
    counter: {
      ...type.micro,
      color: c.inkFaint,
      textAlign: 'right',
      paddingHorizontal: space.lg,
      paddingBottom: space.sm,
    },

    // --- Disclosure ------------------------------------------------------
    disclosure: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm },
    disclosureBody: { ...type.caption, color: c.inkMuted },

    // --- Error -----------------------------------------------------------
    // Brass, not red: the app has no destructive-red token, and brass is already its
    // "look here" signal. Sits directly above the button that will be pressed again.
    error: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: space.sm,
      backgroundColor: c.highlightSoft,
      borderRadius: radius.md,
      padding: space.md,
      marginBottom: space.lg,
    },
    errorText: { ...type.caption, color: c.highlightText, flex: 1 },

    // --- Submit ----------------------------------------------------------
    // The same filled indigo action as MosqueCard's Vägbeskrivning, so the form's primary
    // control is visibly the same kind of thing as the card's.
    submit: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
      minHeight: 48,
      paddingHorizontal: space.lg,
      borderRadius: radius.round,
      backgroundColor: c.accent,
    },
    submitPressed: { opacity: 0.85 },
    // One dimming step, shared with the settings controls' disabled state.
    submitDisabled: { opacity: 0.5 },
    submitText: { ...type.bodyStrong, color: c.onAccent },

    // --- Success ---------------------------------------------------------
    done: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md },
    doneMark: {
      width: 56,
      height: 56,
      borderRadius: radius.round,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: space.xs,
    },
    doneTitle: { ...type.title, color: c.ink },
    doneBody: {
      ...type.callout,
      color: c.inkMuted,
      textAlign: 'center',
      maxWidth: 320,
      marginBottom: space.lg,
    },
  });
}
