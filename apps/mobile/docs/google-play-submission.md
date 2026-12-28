# Google Play submission guide (Android)

Getting **islam.se** (`se.islam.mobile`) onto Google Play. Unlike iOS, the Play *listing* can't be
managed as code (eas metadata is Apple-only), so most of this is the Play Console web UI. The build
and the automated submit path are wired through EAS.

Package: `se.islam.mobile` · EAS: `@edenmind/islam-se-mobile` · GCP service account: the one
EAS submits with (its address is in the Google Cloud console, under IAM → Service accounts)

---

## ▶ STATUS (2026-06-12)

- ✅ Android **AAB** built (versionCode **5**) → downloaded to `~/Downloads/islam-se-1.0.2-vc5.aab`
- ✅ Service account **key generated, gitignored** (`secrets/play-service-account.json`) and
  **wired into `eas.json`** (`serviceAccountKeyPath` + `track: internal`).
- ✅ `eas submit` **authenticated against the Play app** — so the app exists in Play Console and the SA
  already has the access it needs. It then returned the expected *"first submission must be manual"*.
- ✅ App **created** in Play Console (you did this) + SA granted access → API can manage it.
- ✅ **Store listing pushed via the Play API**: Swedish title/short/full description, 4 phone
  screenshots, 512 icon, and a generated 1024×500 feature graphic
  (`store/google/play-feature-graphic.png`). All committed.
- ⬜ **The one-time manual first AAB upload** (Internal testing) — Google still blocks the API here.
  After that, every release ships with `eas submit -p android --profile production --latest`.
- ⬜ Web-only forms with no API: **Content rating** (IARC), **Data safety**, **App access**,
  **Ads**, **Target audience** — answers in section 5–7 below.

---

## The first release must be uploaded MANUALLY

Google's Play Developer API — which `eas submit` uses — **cannot create the first release**. Until an
app has at least one release made through the Play Console UI, the API returns "only releases with
status draft may be created on draft app." So:

1. **First release → manual.** Download the AAB from the EAS build page and upload it by hand to an
   **Internal testing** track in the Play Console.
2. **Every release after that → automated:** `eas submit -p android --profile production --latest`.

---

## ☐ 1. Create the app in Play Console (web-only — no API for this)

Verified 2026-06-12 via the service account: the API returns **404 "Package not found:
se.islam.mobile"**, so the app does **not** exist yet. Google has no API to create an app, so this
is a manual click. The service account already has account access, so it'll be able to manage the
app once it exists.

[Play Console](https://play.google.com/console) → **Create app**:
- App name: **islam.se**
- Default language: **Swedish (svenska) – sv-SE**
- App or game: **App** · Free or paid: **Free**
- Accept the Developer Program Policies + US export declarations → **Create app**

The package name `se.islam.mobile` isn't typed in — it gets registered automatically when you upload
the first AAB in the next step.

## ☐ 2. Manual first upload (Internal testing)

1. Download the AAB from the EAS build page (the build that finished with versionCode 5).
2. Play Console → your app → **Testing → Internal testing → Create new release**.
3. Upload the `.aab`. Google will manage app signing (accept the Play App Signing enrollment).
4. Add a couple of testers (your own Google account) → roll out to Internal testing.

## ☐ 3. Service account for automated submits (after the first manual upload)

The service account already exists.
For `eas submit -p android` to work it needs (a) a JSON key available to EAS and (b) release access in
Play Console:

- **Key:** it was created for EAS, so the key is likely already stored in EAS credentials — try
  `eas submit -p android --latest` and see if it authenticates. If it asks for a key, generate one
  (this is a sensitive credential op — authorize it explicitly):
  ```bash
  gcloud iam service-accounts keys create apps/mobile/secrets/play-service-account.json \
    --iam-account=<service-account-email> \
    --project=<gcp-project-id>
  ```
  Then add `"serviceAccountKeyPath": "./secrets/play-service-account.json"` to the `android` submit
  profile and **gitignore `secrets/`** (never commit a service-account key).
- **Access:** Play Console → **Users and permissions → Invite new users** → the service-account email
  → grant app access with **Release** permissions (Release to testing tracks + Release to production).

## ☐ 4. Store listing (web — Swedish)

Reuse the copy from `store.config.json` (`apple.info.sv`):
- **App name:** islam.se
- **Short description** (≤80 chars): e.g. *"Sveriges bönetider, qibla och karta — utan konton och utan reklam."*
- **Full description:** the Swedish description from `store.config.json`.
- **Graphics:** app icon (512×512), **feature graphic (1024×500)** — required, needs to be made,
  and phone screenshots. The 4 iPhone screenshots at `store/apple/screenshot/sv/APP_IPHONE_67/*.png`
  (1290×2796) satisfy Play's phone screenshot specs and can be reused.
- **Privacy policy URL:** `https://islam.se/integritetspolicy/` (already live).

## ☐ 5. Content rating (IARC questionnaire)

Play Console → **Content rating** → fill the questionnaire. With no objectionable content this lands
at **Everyone / PEGI 3** — consistent with the iOS 4+ rating.

## ☐ 6. Data safety form

Mirror the iOS App Privacy answer. The app reports crashes to Sentry (Sept 2026) and usage
events to Mixpanel (Nov 2026). Declare, each **collected**, **not shared** (Sentry and Mixpanel
process the data on our behalf, which Play doesn't count as sharing), **not processed
ephemerally**, **optional** for builds with the two opt-in switches in Inställningar → Om appen → Integritet, encrypted in transit:

- **App info and performance → Crash logs** — purpose **App functionality** (Sentry, kept up
  to 90 days; each report carries the screens visited and the foreground/background moves
  before the error, never a position, URL or touch).
- **App info and performance → Diagnostics** — purpose **App functionality** (Sentry
  release-health sessions since Nov 2026: one per app open, with start, duration,
  whether it crashed and the release; kept up to 90 days).
- **App activity → App interactions** — purpose **Analytics** (app opens and screens, the
  introduction's steps, the answers to the permission dialogs, reminder and widget taps, first prayer readings and offers, verified scheduling and exact-alarm access, launcher support, verified widget placement, and first-visit foreground samples and coarse session-one and day-seven outcomes (including unknown), with the original observation time on offline retries, a few
  actions, and coarse setting states such as whether reminders are on; never the place, the
  calculation method or the madhab — see `src/lib/analytics/events.ts`).
- **Device or other IDs** — purpose **Analytics** (Mixpanel's random anonymous id) and **App
  functionality** (the Sentry SDK's random installation id on sessions and crash reports).
- **Location → Approximate location** — purpose **Analytics** (Mixpanel derives city, region
  and country from the request IP; the app never sends the device location or map position).

Verify the public policy and the behavior of all active releases before changing the form. Prayer times use location on-device and there are
no accounts and no ads. (Same reasoning as in `app-store-submission.md`.) If the form still says
"no data collected" from before Sentry and Mixpanel, update it with the next release.

## ☐ 7. Target audience, ads declaration, app category

- Target audience: 13+ (avoids the stricter "designed for children" requirements; the app isn't
  child-directed).
- Contains ads: **No**.
- Category: **Lifestyle**.

## ☐ 7b. Exact-alarm permission declaration (REQUIRED from the build that adds it)

`app.json` declares `USE_EXACT_ALARM`. The Expo plugin `withExactAlarmPermissions` limits the `SCHEDULE_EXACT_ALARM` fallback to API 32 and earlier.
Without one of these, `expo-notifications` falls back to `setAndAllowWhileIdle` on Android 12+ —
inexact alarms that Doze can batch and delay by minutes. For an app whose one job is "tell you it's
time to pray", that is a correctness bug, not a nicety.

`USE_EXACT_ALARM` is **policy-restricted**. Play Console → **App content → Exact alarm permission**
must be answered, declaring the app's core function as an alarm/reminder app:

> Appen visar islamiska bönetider, som infaller vid exakta klockslag som ändras varje dag och med
> platsen. Påminnelserna måste utlösas på minuten – en fördröjd notis om en bönetid har missat sitt
> syfte. Alla påminnelser schemaläggs lokalt på enheten.

Google Play reviews eligibility for this restricted permission. Verify the declaration against the [exact alarm policy](https://support.google.com/googleplay/android-developer/answer/16558241) before release.

From 1.1.0 a reader can also opt in to alarm-clock delivery (Påminnelser → »Skicka påminnelser som alarm«,
`AlarmManager.setAlarmClock`). It runs on the same exact-alarm permission and is off by default, so
the declaration above stands as written; nothing new needs declaring for it.

## 8. Releases after the first

Every release after the first manual upload goes out with one command:

```bash
cd apps/mobile
pnpm release:check     # every preflight, no build
pnpm release:android   # EAS build, then submit to Play production as a staged rollout
```

`submit.production.android` in `eas.json` sends each release to the **production** track at
`releaseStatus: "inProgress"`, so after review it reaches the `rollout` fraction of users (0.2),
not everyone. The release preflight refuses a production submission that is not staged. Watch
Sentry for the new release, then widen the rollout in the Play Console (Production → Releases →
Manage rollout → Update rollout) or halt it there. A new submission replaces a rollout that is
still in progress.
