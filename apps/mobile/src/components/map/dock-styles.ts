import { StyleSheet } from 'react-native';

import { chipStyles } from '@/components/ui/chip';
import { SCRUB_RADIUS } from '@/lib/map/scrub-grab';
import { type Palette, radius, shadow, space, type } from '@/theme/tokens';
import { touchTarget } from '@/theme/touch';
import { DOCK_FOOTER_PAD, DOCK_HERO_GAP, dockMetrics, TRACK_BAND_H } from './dock-metrics';

/** The scrubber knob's diameter. Its centre is what sits on the track, so every `left` that
 *  places it subtracts half of this. */
export const THUMB = 16;
/** The diameter of a prayer's pip on the timeline. The schedule above it carries the same
 *  colours on the prayer NAMES, so the two read as one key without a second dot. */
export const PRAYER_DOT = 9; // 7dp ink with a 1dp rim to separate it from the track

/** The rail: tall enough to carry the day's sky (lib/solar/sky-track), centred 16 dp above the
 *  ruler like the thumb and the pips. */
const TRACK_BOX = { bottom: 13, height: 6, borderRadius: 3 } as const;

// Styles built from the active OS palette. Layout geometry is fixed; colours come from
// `c`, and typography/spacing snap to the design tokens (type.* / space.* / radius.*).
export function makeDockStyles(c: Palette, fontScale = 1) {
  const metrics = dockMetrics(fontScale);
  const chip = chipStyles(c);
  // The hairline both list divisions draw. Shared so a theme change to it cannot reach one
  // and miss the other — see nightRule / dayBreak below for what each adds on top.
  const GROUP_RULE = {
    paddingTop: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.hairline,
  } as const;
  // Both captions LABEL the rows beneath them, so both must sit closer to those rows than to
  // the ones they were separated from. They did the opposite. Measured on the open card: the
  // midnight caption had ~8 dp of air above it (marginTop 4 + paddingTop 4) and ~11 dp below
  // (marginBottom 4 + the next row's paddingVertical 7) — so by proximity it read as a footer
  // on the row above, which is exactly backwards, and worst on the day it matters most: when
  // the row above is the brass next-prayer row, its filled container draws a hard edge that
  // pulls the caption further up still. Zero margin below is not tight — `type.caption` leads
  // 18 over 13, so ~2.5 dp of that line box sits under the glyphs before the row's own 7 dp
  // of padding begins. The two rules keep their 4 dp difference in air above (see nightRule /
  // dayBreak); that gap is the whole visual distinction between "a new group" and "the list
  // continues", and it survives unchanged. Net height cost of the correction: zero.
  // (The night caption has since moved off this zero: its rows lost the 44 dp pitch whose
  // padding the zero relies on — see nightCaption.)
  const GROUP_CAPTION_BOTTOM = 0;
  return StyleSheet.create({
    shadowWrap: {
      position: 'absolute',
      borderRadius: radius.xl,
      ...shadow.card,
    },
    // The rim lives on this rounded, overflow-clipped container — NOT on the
    // GlassSurface backing (a square absoluteFill, see below). A border on the
    // square child gets corner-clipped by this radius so it can't trace the
    // rounding; on the rounded container it follows the corners exactly. The
    // OS-themed `c.hairline` (warm@0.10 in light / cool@0.12 in dark) keeps the
    // rim a subtle accent in both modes — unlike a fixed white@0.55 glass rim,
    // which was near-invisible on the light dock but glaring on the dark one.
    clip: {
      flex: 1,
      borderRadius: radius.xl,
      overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.hairline,
    },
    // Keep the handle clear of the calendar and the summary.
    content: { flex: 1 },
    // Leave room for the rows' 8dp highlight padding inside the clipping boundary.
    scheduleViewport: {
      position: 'absolute', top: metrics.handle,
      left: space.lg - space.sm, right: space.lg - space.sm,
      paddingHorizontal: space.sm,
      overflow: 'hidden', justifyContent: 'flex-end',
    },
    footer: { position: 'absolute', bottom: 0, left: 0, right: 0 },

    dateHeader: { flexShrink: 0, paddingBottom: space.md },
    dateRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    // Large text or a narrow phone: the stepper drops under the date instead of squeezing it.
    dateRowRoomy: { flexDirection: 'column', alignItems: 'flex-start', gap: space.sm },
    dateTapRoomy: { alignSelf: 'stretch', flex: 0 },
    scheduleDivider: { position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: c.hairline },
    // Both date lines are the target, so the header's typography is untouched by being tappable.
    dateTap: { flex: 1, justifyContent: 'center', minHeight: touchTarget },
    dateTitle: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    // Date crown. 18/700 — a step under the hero's 20 so the two bold lines on the open card
    // don't compete, and a clear step over the 15 pt rows it heads. The Hijri line under it is
    // one size up from `caption`: it is still read, not skimmed past.
    dateGreg: { ...type.subhead, color: c.ink, flexShrink: 1 },
    dateHijri: { ...type.footnote, color: c.inkMuted, marginTop: 1 }, // optical nudge

    // What the day is, when it is something. Under both dates and as wide as the card, since
    // the longest of them is a whole sentence.
    dayNote: { ...type.footnote, color: c.ink, marginTop: space.xs },

    alarmAction: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touchTarget,
      borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.hairline, marginTop: space.sm },
    alarmTime: { ...type.callout, color: c.accent, fontVariant: ['tabular-nums'] },
    list: { paddingBottom: space.sm },
    // Rows carry a symmetric bleed (padding in, margin out) so a row background can
    // extend past the text column without shifting any text: every row's label/time
    // stay aligned with the date header above, highlighted or not.
    // Rows meet edge to edge, so the row itself must cover the platform tap target.
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      paddingVertical: 6,
      minHeight: touchTarget,
      paddingHorizontal: space.sm,
      marginHorizontal: -space.sm,
      borderRadius: radius.md,
    },
    // The next prayer's row sits in a soft brass container (common region), so "what's
    // coming" reads as a place in the schedule, not just a recoloured line of text —
    // the same highlightSoft the qibla lock uses, so brass-tint still means "live now".
    listRowNext: { backgroundColor: c.highlightSoft },
    // The night rows. 44 is a TAP-TARGET pitch, and these two are the rows nobody can tap
    // (see NightGroup) — so at 44 they were paying for touch they never get, and the price
    // was the group's shape: ~29 dp of air between the two times against ~17 dp between the
    // caption and the first, so "Natten" and nattens mitt read as a pair and the last third
    // floated alone under them (user report, 2026-09-19). At 4 dp a side the pitch is 30 —
    // still a full 2× leading on 15 pt type — and the gap between the times (~15 dp) now
    // matches the caption's own (see nightCaption). Shurūq and the post-midnight prayer rows
    // are unpressable too, but they sit INSIDE the prayer list's rhythm and keep its pitch.
    listRowCompact: { minHeight: 0, paddingVertical: space.xs },
    listRowPressed: { opacity: 0.55 },
    // The default ink is for rows with no prayer hue to wear; the five obligations and
    // Shurūq override the colour per row (see ScheduleRow's nameColor).
    listLabel: { ...type.callout, flex: 1, color: c.ink },
    rowWeather: { marginRight: space.sm },
    listTime: { ...type.callout, color: c.ink, fontVariant: ['tabular-nums'] },
    // Voluntary rows step down one ink tier. That difference IS the hierarchy: the five
    // obligations keep `ink`, everything the reader is not obliged to pray reads quieter.
    listLabelMuted: { color: c.inkMuted },

    // The night group's separator. Its own rule + caption rather than another list row,
    // so a glance can tell where the obligations stop and the voluntary times begin.
    // One hairline-and-caption pair, used at both places the list is divided: above the night
    // group (a change of CATEGORY — obligation to voluntary) and at the midnight crossing (the
    // same list, a later day). Only the space above them differs, and that difference is the
    // whole visual distinction between "a new group" and "the list continues".
    nightRule: { ...GROUP_RULE, marginTop: space.md },
    // space.xs under it, where the midnight caption has none: that caption heads 44 dp rows
    // whose own padding supplies the air, while these head compact ones. With it, caption →
    // first time and time → time are the same ~15 dp, so the group reads as one even block.
    nightCaption: { ...type.caption, color: c.inkFaint, marginBottom: space.xs },
    // The midnight crossing takes the same rule with less air above it: it interrupts a single
    // list rather than introducing a new group, so the rows either side must still read as one
    // block. Composed from nightRule so a change to the hairline reaches both.
    dayBreak: { ...GROUP_RULE, marginTop: space.sm },
    dayBreakCaption: { ...type.caption, color: c.inkFaint, marginBottom: GROUP_CAPTION_BOTTOM },
    // The next prayer = brass everywhere (here, the countdown, the map pill), so
    // "what's coming" reads in one colour across the dock and the map.
    nextEmphasis: { color: c.highlightText, fontWeight: '700' },
    // The name's half of "next": weight only, so the prayer keeps its own colour. Brass is
    // the time's job (nextEmphasis above), where it answers "what's next" without costing
    // the name the hue that says WHICH prayer it is.
    nextWeight: { fontWeight: '700' as const },

    pressed: { opacity: 0.55 }, // same pressed step as listRowPressed — one dimming voice

    // Both hero states reserve the same font-scaled height, keeping the slider stationary.
    hero: { height: metrics.hero, marginHorizontal: space.lg, marginBottom: DOCK_HERO_GAP, justifyContent: 'center' },
    heroLayer: { position: 'absolute', left: 0, right: 0 },
    summaryName: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexShrink: 1 },
    prayerDay: { ...type.caption, color: c.inkMuted, flexShrink: 1 },
    stackedAside: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    heroTop: { flexDirection: 'row', alignItems: 'center' },
    heroTopStacked: { flexDirection: 'column', alignItems: 'flex-start' },
    // One step under `headline` (20/26): the collapsed card's lead line, sized so the whole
    // summary fits the 42 dp hero with the same proportions it had at 48. The open card's
    // date crown is also 18/700, so the two bold lines on the open card match.
    heroPrayer: { ...type.subhead, lineHeight: 23, color: c.ink },
    heroNone: { ...type.callout, color: c.inkMuted },
    // Tabular brass digits stay steady as the duration changes.
    countdown: { marginLeft: fontScale > 1.3 ? 0 : space.sm, fontSize: 16, fontWeight: '700', color: c.highlightText, fontVariant: ['tabular-nums'] },
    countdownPrefix: { fontSize: 12, fontWeight: '400', color: c.inkMuted },
    // Unit ("t" / "min") at ~65% of the digit size, medium-weight, same brass.
    // Flush against the digit (no inter-character space) — the hierarchy +
    // proximity that the old equal-weight string lacked.
    countdownUnit: { fontSize: 11, fontWeight: '600', color: c.highlightText },
    heroSub: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: 1 }, // optical nudge
    subTime: { ...type.caption, color: c.ink, fontWeight: '600', fontVariant: ['tabular-nums'] },
    subSep: { ...type.caption, color: c.inkMuted },
    // Let long place names yield space to the exact time and weather.
    cachedPlace: { color: c.inkMuted },
    subPlace: { ...type.caption, color: c.inkFaint, flexShrink: 1 },
    // The no-location offer that replaces the place name. Accent (the app's "verbs are
    // accent" rule) and semibold, so it reads as the one thing to tap on this line —
    // against subPlace's faint ink, which reads as settled fact. Caption-sized like its
    // siblings, so swapping one for the other never changes the hero's height.
    placePick: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, minWidth: 0 },
    placePickText: { ...type.caption, color: c.accent, fontWeight: '600', flexShrink: 1 },

    flex: { flex: 1 },
    previewControls: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginLeft: fontScale > 1.3 ? 0 : space.sm },
    previewTime: { minWidth: 44, textAlign: 'right', fontSize: 15, fontWeight: '600', color: c.ink, fontVariant: ['tabular-nums'] },
    // The "Nu" / "I dag" badge: the app's one small status chip (components/ui/chip, shared
    // with the settings "Standard" tag), laid out here as an icon-and-label row.
    previewBadge: {
      ...chip.box,
      marginLeft: space.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.xs,
    },
    previewBadgeText: chip.text,

    // The full card width accepts gestures, including the space beyond the
    // painted rail. The ruler and band share its inset content width.
    timelineTarget: { paddingHorizontal: SCRUB_RADIUS, paddingBottom: DOCK_FOOTER_PAD },
    trackBand: { height: TRACK_BAND_H },
    trackBase: {
      position: 'absolute',
      left: 0,
      right: 0,
      ...TRACK_BOX,
    },
    // The elapsed day: the same sky at full strength, where the hours ahead are faint.
    //
    // The band the fill is slid inside: the track's own rectangle, clipped. The fill is
    // always the full track width and is translated left by the unelapsed part, so the
    // drag animates a transform rather than a `width` (see fillStyle), and the clip's
    // left corner is what rounds the fill's start. Its sky is slid back by the same amount,
    // or the colours would travel with the thumb.
    trackFillClip: {
      position: 'absolute',
      left: 0,
      right: 0,
      ...TRACK_BOX,
      overflow: 'hidden',
    },
    trackFill: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
    // Taller than the track, thinner than a dot: a mark on a ruler, not another prayer.
    nowMark: {
      position: 'absolute',
      bottom: TRACK_BOX.bottom - 4,
      width: 2,
      height: TRACK_BOX.height + 8,
      marginStart: -1,
      borderRadius: 1,
      backgroundColor: c.inkMuted,
    },
    // Plain coloured dot on the axis. Same size/chrome for every prayer; past
    // dots draw at full opacity, future ones soften.
    // A prayer's pip brightens as the viewed time passes it — eased, not cut (Reanimated's
    // CSS transition, so a scrub across it reads as a sweep rather than a flicker).
    mark: {
      width: PRAYER_DOT,
      height: PRAYER_DOT,
      borderRadius: PRAYER_DOT / 2,
      borderWidth: 1,
      borderColor: c.surface,
      bottom: 16 - PRAYER_DOT / 2,
    },
    // The knob is the app mark in miniature: brand gold inside a brand blue ring (see
    // the scrubber block in theme/tokens.ts, which also explains why the RING is what
    // carries this control's contrast).
    // Placed by transform from the track's left edge (see thumbStyle), so `left` stays 0.
    thumb: {
      position: 'absolute',
      start: 0,
      width: THUMB,
      height: THUMB,
      borderRadius: THUMB / 2,
      bottom: 8,
      backgroundColor: c.scrubberKnob,
      borderColor: c.scrubberRing,
      borderWidth: 2,
      ...shadow.thumb,
      // Always the topmost layer — above the brass next-pip's zIndex — so "you are here"
      // is never covered when the thumb passes beneath a prayer pip.
      zIndex: 3,
    },
    // Anchor each label to its actual fraction, including on DST days.
    ticks: { height: metrics.ruler, marginTop: 0 },
    minorTick: {
      position: 'absolute',
      top: 4,
      width: 1,
      height: 6,
      marginStart: -0.5,
      borderRadius: 0.5,
      backgroundColor: c.inkMuted,
      opacity: 0.45,
    },
    // Hour-axis tick — 10px tabular, deliberately below `micro`; the smallest label in
    // the app and bespoke to the timeline.
    tick: {
      position: 'absolute',
      width: 44,
      marginStart: -22,
      textAlign: 'center',
      fontSize: 11,
      lineHeight: 14,
      color: c.inkMuted,
      fontVariant: ['tabular-nums'],
    },
    // Align the end labels inward to keep them clear of the rounded corners.
    tickStart: { start: 0, marginStart: 0, width: 'auto' },
    tickEnd: { end: 0, marginStart: 0, width: 'auto' },

    handleRow: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: metrics.handle,
      flexDirection: 'row',
    },
    handleHit: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg },
    grip: { width: 38, height: 5, borderRadius: radius.round, backgroundColor: c.handle },
    previewLabel: { ...type.caption, flexShrink: 1, fontWeight: '600', color: c.accent },
  });
}

export type DockStyles = ReturnType<typeof makeDockStyles>;
