import { touchTarget } from '@/theme/touch';
import { useCardInsets } from '@/theme/window-layout';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, useReducedMotion } from 'react-native-reanimated';

import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { useHapticFeedback } from '@/lib/useHapticFeedback';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { useAnnouncement } from '@/lib/useAnnouncement';
import {
  openNotificationSettings,
  openNotificationSettingsLabel,
  openSystemSettings,
  openSystemSettingsA11yLabel,
  openSystemSettingsLabel,
} from '@/lib/system-settings';
import { motion, type Palette, radius, shadow, space, type } from '@/theme/tokens';
import { useSkyGlass } from '@/theme/skyChrome';
import { useColors } from '@/theme/useColors';
import { GlassSurface } from '@/components/ui/GlassSurface';
import { CloseButton } from '@/components/ui/CloseButton';
import { Icon } from '@/components/ui/Icon';

export interface HintProps {
  top: number;
  onClose: () => void;
}

type State = 'ask' | 'denied' | 'error';
type Props = HintProps & {
  title: string;
  /** Said under the title before the reader has answered. */
  explanation?: string;
  /** A card about something the phone already stops opens on the way to its settings. */
  initial?: State;
  /** The card reports a fault, and is not one of the questions the statistics follow. */
  fault?: boolean;
  errorTitle?: string;
  errorMessage?: string;
  action: string;
  actionLabel: string;
  deniedMessage: string;
  /** What the system allows now, read when the reader comes back from its settings. */
  recheck: () => Promise<'granted' | 'undetermined' | 'denied' | 'unknown'>;
} & (
  | {
      permission: 'location';
      pickCity: () => void;
      request: () => Promise<'ok' | 'denied' | 'error' | 'ignore'>;
    }
  | {
      permission: 'notifications';
      request: () => Promise<'ok' | 'denied' | 'error' | 'ignore'>;
    }
);

export function PermissionCard(props: Props) {
  const { top, onClose, permission, title, action, actionLabel, deniedMessage, request, recheck, fault } = props;
  const cardInsets = useCardInsets(space.lg);
  const c = useColors();
  const sky = useSkyGlass();
  const styles = useMemo(() => makeStyles(c), [c]);
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<State>(props.initial ?? 'ask');
  const [busy, setBusy] = useState(false);
  const beginFeedback = useHapticFeedback();
  const location = permission === 'location';
  const inFlight = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const onReturn = useEffectEvent(async () => {
    const now = await recheck();
    if (!mounted.current || now === 'denied' || now === 'unknown') return;
    // A position allowed in the settings is in use by the time they are back. Reminders are
    // the reader's own choice as well as the system's: offer the button again, turn on nothing.
    // In a card about a fault they are on already, so the fault is over.
    if ((location || fault) && now === 'granted') onClose();
    else setState('ask');
  });
  useEffect(() => {
    if (state !== 'denied') return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void onReturn();
    });
    return () => subscription.remove();
  }, [state]);

  const onAllow = async () => {
    // Two taps in the same frame see the same busy state.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const feedback = beginFeedback();
    // A late answer still updates preferences. Only a visible card owns feedback.
    const result = await request();
    if (!mounted.current) return;
    if (result === 'ok') {
      feedback(hapticSuccess);
      onClose();
      return;
    }
    inFlight.current = false;
    setBusy(false);
    if (result === 'ignore') return;
    feedback(hapticWarning);
    setState(result);
  };

  const close = () => {
    if (!fault) void analytics.track(ANALYTICS_EVENTS.PERMISSION_CARD_CLOSED, { permission, state });
    onClose();
  };

  const icon = location
    ? state === 'ask' ? 'myLocation' : 'locationOff'
    : state === 'ask' && !fault ? 'notifications' : 'notificationsOff';
  const heading = state === 'error' ? props.errorTitle ?? title : title;
  const message = state === 'denied' ? deniedMessage : state === 'error' ? props.errorMessage : props.explanation;
  // The card arrives unprompted and changes in place. TalkBack has the live region below.
  useAnnouncement([heading, message].filter(Boolean).join('. '));

  return (
    <Animated.View
      // Skipped entirely under Reduce Motion — the card still appears, just without travel.
      entering={reduceMotion ? undefined : FadeInUp.duration(motion.base)}
      exiting={reduceMotion ? undefined : FadeOutUp.duration(motion.fast)}
      style={[styles.wrap, cardInsets, { top }]}
      // box-none so the map stays draggable everywhere except the card itself.
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
    >
      <GlassSurface style={styles.card} borderRadius={radius.xl} tint={sky.cardGlass}>
        <View style={styles.header}>
          <Icon name={icon} size={20} color={c.accent} style={styles.icon} />
          <Text style={styles.title} numberOfLines={2}>
            {heading}
          </Text>
          <CloseButton onPress={close} tint={sky.cardGlass} />
        </View>

        {message && <Text style={styles.body}>{message}</Text>}
        {state !== 'denied' && (
          <Pressable
            onPress={() => { void onAllow(); }}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={state === 'error' ? undefined : actionLabel}
            accessibilityState={{ disabled: busy }}
            style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
          >
            <Text style={styles.ctaText}>{state === 'error' ? 'Försök igen' : action}</Text>
          </Pressable>
        )}

        {state === 'denied' && (
          <Pressable
            onPress={location ? openSystemSettings : openNotificationSettings}
            accessibilityRole="button"
            accessibilityLabel={openSystemSettingsA11yLabel(location ? 'plats' : 'notiser')}
            style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
          >
            <Text style={styles.linkText}>{location ? openSystemSettingsLabel() : openNotificationSettingsLabel()}</Text>
            <Icon name="externalLink" size={18} color={c.accent} />
          </Pressable>
        )}

        {location && (
          <Pressable
            onPress={props.pickCity}
            accessibilityRole="button"
            style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
          >
            <Text style={styles.linkText}>Välj en ort i stället</Text>
            <Icon name="chevronRight" size={18} color={c.accent} />
          </Pressable>
        )}
      </GlassSurface>
    </Animated.View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    // Inset from both edges like NotificationHint — a callout floating over the map, not
    // a bar welded across it. `top` comes from the caller (it depends on the safe area).
    wrap: {
      position: 'absolute',
    },
    card: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.hairline,
      padding: space.lg,
      gap: space.md,
      ...shadow.card,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
    },
    // Nudged down a hair so the glyph sits on the title's optical centre, not its box top.
    icon: { marginTop: 1 },
    title: { ...type.headline, color: c.ink, flex: 1 },
    body: { ...type.caption, color: c.inkMuted },
    // Filled indigo action — the app's interactive accent, same as NotificationHint's.
    cta: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: touchTarget,
      paddingHorizontal: space.lg,
      borderRadius: radius.round,
      backgroundColor: c.accent,
    },
    ctaPressed: { opacity: 0.85 },
    ctaText: { ...type.bodyStrong, color: c.onAccent },
    link: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
      minHeight: touchTarget,
    },
    linkPressed: { opacity: 0.6 },
    linkText: { ...type.bodyStrong, color: c.accent },
  });
}
