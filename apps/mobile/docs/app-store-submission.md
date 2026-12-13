# App Store submission guide (iOS)

Living checklist for taking **islam.se** from TestFlight to a public App Store release.
Most of the listing is managed as code in [`store.config.json`](../store.config.json) and pushed
with `eas metadata:push`. A few things are web-only (App Privacy, the App Review phone number,
pressing "Submit for Review") and are called out below.

App Store Connect app ID: **6774383118** · Bundle: `se.islam.mobile` · EAS: `@edenmind/islam-se-mobile`

---

## ▶ CURRENT STATUS (2026-06-22)

**v1.0.2 (build 12) is LIVE on the App Store.** The listing shows "islam.se" /
subtitle "Bönetider, qibla och karta", free, iPhone-only.

**Staged for the NEXT version — do NOT push to 1.0.2 (it's released and locked):**
- ⏳ **sv title → `islam.se - bönetider`** — changed in `store.config.json` (was `islam.se`).
  Renaming a live app requires a new version through App Review, so this can't go out via a
  metadata-only push. It rides along with the next version bump + build. `eas metadata:push`
  against 1.0.2 fails with *"version number has been previously used"* / *"age rating
  declaration is not editable"* — that's expected, not a bug.

When cutting the next release: bump `apple.version` (store.config.json) **and** `version`
(app.json) to e.g. `1.0.3`, build, then `eas metadata:push` creates the editable version and
pushes the new title, then Submit for Review.

**Done (v1.0.2, for the record):**
- ✅ Build **12** (iPhone-only, v1.0.2) built on EAS, uploaded, selected, **released**
- ✅ Listing copy (sv + en-US), categories, 4+ age rating, App Review contact + notes — pushed
- ✅ **4 screenshots** (1290×2796, `APP_IPHONE_67`) uploaded for both locales
- ✅ App Privacy → "Data Not Collected", IDFA = No (true for 1.0.2; the app has reported
  crashes to Sentry since Sept 2026 and usage events to Mixpanel since Nov 2026, so the next
  release declares the data types below)
- ✅ Privacy policy **live** at https://islam.se/integritetspolicy/

---

## What's automated via `eas metadata` (`store.config.json`)

- Title, subtitle, promotional text, description, keywords, release notes — **sv** (primary) + **en-US**
- Marketing / support / privacy-policy URLs
- Categories: Lifestyle (primary), Reference (secondary)
- Age rating: **4+** (every advisory flag is NONE/false)
- App Review contact + reviewer notes
- Screenshots (once generated — see below) get uploaded by `eas metadata:push`

Push it with:

```bash
cd apps/mobile
eas metadata:push        # validates, then writes the listing to App Store Connect
```

> `eas metadata` does **not** manage the App Privacy nutrition labels — that's the one web form below.

---

## ☐ App Privacy ("nutrition labels") — web-only, in App Store Connect

App Store Connect → your app → **App Privacy** → Edit.

**Answer (Sentry crash reports since Sept 2026, Mixpanel usage events since Nov 2026):**
declare these data types, each **Not linked to the user's identity** and **Not used for
tracking**:

| Data type | Purpose | Source |
|---|---|---|
| Diagnostics → Crash Data | App Functionality | Sentry reports (`src/lib/sentry.ts`) |
| Diagnostics → Other Diagnostic Data | App Functionality | Sentry release-health sessions, since Nov 2026 |
| Usage Data → Product Interaction | Analytics | Mixpanel events (`src/lib/analytics/events.ts`) |
| Identifiers → Device ID | Analytics, App Functionality | Mixpanel's random anonymous id (Analytics); the Sentry SDK's random installation id on sessions and reports (App Functionality) |
| Location → Coarse Location | Analytics | Mixpanel derives city/region/country from the request IP |

Usage statistics and diagnostics now start off. Readers can enable and withdraw them
separately under Inställningar → Om appen → Integritet. Keep the data types disclosed
because reporting continues automatically after opt-in. Before release, check the published
privacy policy and App Store Connect responses against the SDK settings, including the
installation identifiers and IP-derived approximate location.

The website change for version 1.3.21 is prepared in [privacy-policy.patch](privacy-policy.patch).
Apply it from the repository root with `git apply apps/mobile/docs/privacy-policy.patch` and
verify the live Swedish policy before submitting the build to either store. Keep the distinction
between older versions and the new defaults while older versions remain in use.

Why nothing else needs declaring:

- **Location** is used only to compute prayer times / qibla **on the device**. It is never
  transmitted to us or to a server, never stored off-device. Under Apple's definition, data that
  never leaves the device is **not "collected."** Crash reports carry no position either:
  `src/lib/sentry.ts` holds breadcrumbs to an allow-list of two kinds (screen changes, by
  route file name only, and moves between foreground and background), switches every native
  breadcrumb source off (network, touch, system events), and turns off screenshots, the view
  hierarchy and memory introspection, which is where it could leak. `sentry.test.ts` and
  `sentry-breadcrumbs.test.ts` fail on the edit that loosens any of them. Mixpanel events carry no position either (`events.ts` forbids
  it; the mosque-report event carries only the reason, and `location_source` says only
  gps/manual/default, never the place). The Coarse Location row above is Mixpanel's own
  server-side IP geolocation, not the device location.
- **Crash reports** hold the error, where in the code it happened, the app version and the
  device's model and OS, and the trail before it: which screens (route file names, never
  params) and when the app went to the background or came back. Crash Data, nothing more.
  No name, account, device name or IP address is attached, and Sentry is set not to store
  the IP it sees.
- **Sessions** (release health, since Nov 2026): each time the app is opened the
  native SDK sends one session — when it started, how long it ran, whether it ended in a
  crash, the release. That is Other Diagnostic Data, for the crash-free rate per release. It
  carries no position, no breadcrumbs and no user. Sessions and reports are keyed by a random
  installation id the Sentry SDK creates (separate from Mixpanel's), hence App Functionality
  on the Device ID row. Not linked to identity, not tracking.
- **Usage events** go to Mixpanel (EU data residency, api-eu.mixpanel.com) under a random
  anonymous id: no `identify`, no people profile, automatic events off. They are not combined
  with other companies' data, so they are not "tracking" in Apple's sense. What they hold
  (Nov 2026): app opens and screens, the introduction's steps and how it ended, the answers to
  the location and notification permission dialogs and where they were asked, taps on a
  reminder or the widget, the first prayer reading, reminder and widget offers, and whether a future reminder or widget placement was verified. Setup events retain their observation time across offline retries to the EU endpoint. Foreground samples establish how long the first visit stays open. Session-one and day-seven checkpoints distinguish verified, absent and unknown outcomes. The full list with its properties is
  `src/lib/analytics/events.ts`.
- **No accounts, no advertising, no cross-app tracking.**
- **Settings** are stored locally (Expo's SQLite key-value store). The chosen place, the
  calculation method and the madhab never leave the device. Since Nov 2026 the usage events
  carry a few coarse setting STATES, as super properties and event properties: whether
  reminders are on and the OS lets them through, reminders per day, whether one plays the
  adhan, how the location is set (gps/manual/default), the install date and how the
  introduction ended; and on a change under Notiser, which prayer and its new on/off, lead
  minutes or sound. All of it is enums, counts and booleans about how the app is used, so it
  stays under Usage Data → Product Interaction, already declared above: nothing new to
  declare. The policy's »Användningsstatistik« section lists the same.

This matches the in-app text on the *Om*-screen: *"Din plats lämnar aldrig enheten. Inga konton,
ingen reklam och ingen spårning mellan appar. Appen skickar anonym användningsstatistik och
felrapporter."* and the »Felrapporter« and »Användningsstatistik« sections of
https://islam.se/integritetspolicy.

**One nuance to be aware of (you do not need to declare it, but know the reasoning):** the map
fetches tile images from MapTiler / OpenFreeMap. Like any web request, those CDNs see the
requesting IP. We do not send the user's GPS position to them and the requests aren't used to
identify or track the user. Coarse Location is already declared above (for Mixpanel's IP
geolocation); if a reviewer questions the tile requests, add **App Functionality** as a second
purpose on that row.

After answering: set **"Does this app use the Advertising Identifier (IDFA)?" → No.**

---

## ☐ Privacy-policy URL must be live before review

`store.config.json` points the listing at **https://islam.se/integritetspolicy**. The page has been
added to the website (`apps/web/src/pages/integritetspolicy.astro`) but must be **deployed** so the
URL resolves when Apple's reviewer opens it.

```bash
cd apps/web && pnpm build      # then deploy (Cloudflare)
```

Verify `https://islam.se/integritetspolicy` loads in a browser before submitting.

---

## App Review phone number — from the environment

`store.config.json` → `apple.review` has the contact name (Yunus Andreasson) and email
(support@islam.se). The phone number stays out of the repository: `eas.json` points EAS Metadata
at `store.config.js`, which adds it from `APP_REVIEW_PHONE`, so push with
`APP_REVIEW_PHONE=+46… eas metadata:push`.

---

## ☐ Export compliance — already handled

`app.json` sets `ITSAppUsesNonExemptEncryption: false`, so there's no per-submission encryption
question. Nothing to do.

---

## ☑ Screenshots — done (iPhone only)

The app is now **iPhone-only** (`ios.supportsTablet: false`), so only **iPhone 6.9"** screenshots
are required — no iPad set.

Four screenshots (shot on iPhone 16 Pro, resized to the accepted **1290×2796**) are wired into
`store.config.json` under `APP_IPHONE_67` for both `sv` and `en-US`, stored at
`store/apple/screenshot/<locale>/APP_IPHONE_67/01–04.png`:

1. Map of Sweden with the evening solar arc + prayer dock
2. Full prayer-times list (Fajr–Isha)
3. Qibla compass
4. Map with the dawn solar band

`eas metadata:push` uploads them.

---

## ☐ Version / build to ship

- TestFlight currently has **build 10 = v1.0.2** (commit `fbd5ac7`).
- `main` has commits **after** that build (widget modernization, React Compiler, perf, sweep-arc polish).
- ASC's editable version record still says **1.0**; `store.config.json` sets it to **1.0.2**.

**A fresh build is needed** (not just an OTA): the accessory **lock-screen widget families**
(`accessoryRectangular` / `accessoryCircular` / `accessoryInline`) are native and can't be shipped
over-the-air — they only exist in a rebuilt binary. React Compiler + the UI polish ride along too.

Marketing version stays **1.0.2** (it was never publicly released, only on TestFlight), and the
`production` profile has `autoIncrement: true`, so the build number bumps itself.

> **Build history this session:** build **11** was universal (`supportsTablet: true`). We then chose
> **iPhone-only** and set `ios.supportsTablet: false`, which needs a fresh binary → build **12** is
> the one to ship. (Build 11 is superseded; don't submit it, or the App Store will demand iPad
> screenshots.)

```bash
cd apps/mobile
eas build -p ios --profile production    # auto-increments to build 12, iPhone-only, stays v1.0.2
```

`apple.version` in `store.config.json` already matches (`1.0.2`). Leave it.

---

## ☐ Final submission

```bash
cd apps/mobile
eas submit -p ios --profile production --latest   # uploads the binary to App Store Connect / TestFlight
eas metadata:push                                 # pushes listing copy + screenshots
```

Then in App Store Connect: attach the build to the version, confirm App Privacy + screenshots are
in place, and press **Submit for Review** (this last click is web-only).
