# iPhone checks for 1.3.43

Use a native build with the widget extension, from TestFlight. An older install receiving only a JavaScript update does not get the Swift code. Open the app once to store the schedule.

None of this could be run on the Linux machine it was written on. The Swift schedule logic was compiled and checked there. The SwiftUI layout was not.

## Through a day

Add the small, medium and large widgets, and on the Lock Screen the circle, the rectangle and the line above the clock. All of them should say the same thing at the same time:

| When | Headline | Second line |
|---|---|---|
| Fajr to sunrise | Fajr slutar 08:37 | om … |
| Before a prayer | Maghrib 14:56 | om … |
| The first 10 minutes of a prayer | Dags för Maghrib 14:56 | Därefter ʿIshāʾ 17:23 |
| After ʿIshāʾ | I morgon, Fajr 06:11 | om … |

- After ʿIshāʾ the timetable holds tomorrow's times.
- The prayer whose time it is has a visible grey ground. The next one is bold and brown (gold in dark mode).
- In Ramaḍān, “Fastan bryts” stands above Maghrib and “Fastan börjar” above Fajr.
- Read the countdown with more than an hour left, in the small widget above all. It should be gold in dark mode and brown in light mode, in the same typeface as the rest. The small widget leaves out “om”, and a long one, “11 timmar, 42 minuter”, gets a little smaller there. Never cut with “…”. The same goes for “Därefter Maghrib 14:56” in a prayer's first 10 minutes.
- Set the rectangle to “Bara tider” (hold the Lock Screen, Anpassa, tap the widget). All five times should fit in two columns.

## Appearance

- **StandBy**: lock the app to the light theme, then charge the phone on its side. The widget should be light on black, larger, and without the sky.
- **Always-On Display**: no countdown when the screen is dimmed, only clock times.
- **Tinted and clear Home Screen**: the current prayer's ground should still be visible.
- **Text size**: try the largest ordinary size and one accessibility size. Names and rows grow, nothing is cut off, and the large time stays as it is.
- **VoiceOver**: each prayer is one phrase, such as “ʿAṣr, nästa bön, klockan 12:47” or “Ẓuhr, pågår nu, började 12:08”.

## Taps

A tap anywhere opens the live timetable, except the Hijri date (Månen), Qibla and Kalender.

## Time zone

Change the time zone in Settings without opening the app. Within about an hour the widget should say “Ny tidszon. Öppna appen för rätt tider.”, and Siri should ask you to open the app. Change it back: the times should return within an hour, or at once if you open the app. Stockholm to Paris should change nothing.

## Smart Stack, Siri and controls

- In a Smart Stack with Smart Rotate, the widget asks for the top in the final 30 minutes before what the headline counts down to, and for 10 minutes after a prayer begins. iOS decides.
- Ask “När är nästa bön enligt islam.se” and “När är Maghrib i dag enligt islam.se” in airplane mode. The next prayer is always a prayer, never the end of Fajr.
- Ask “När är Fajr enligt islam.se”, and the same for Ẓuhr, ʿAṣr, Maghrib and ʿIshāʾ. Siri has only these spellings to go by, so note any name it does not hear. All the phrases should be listed under islam.se in Shortcuts.
- With the app a week unopened, a question should be answered with “Öppna islam.se för att uppdatera bönetiderna.” in full, and not as an error.
- In Shortcuts, let “När är nästa bön?” feed a date action such as “Justera datum”. A shortcut saved with “När är Maghrib i dag?” before the update should still run.
- Open Qibla and Bönetider from Shortcuts, where the action is called “Öppna i islam.se”. On iOS 18 and later, also add Qibla to Control Center. Check a cold launch and a repeated tap.

## After a week without the app

The schedule covers seven days. After that the widget should say “Öppna appen”, and Siri should decline to answer.

## Live Activity

- Start a countdown within the final hour and lock the phone. Leave the app alone through the prayer. The banner should clear when the prayer begins.
- Force-quit the app with a banner showing and wait for a background refresh, or open the app again. The same banner should stay, without blinking.

## Fajr alarm

- Set an alarm some minutes before Fajr, lock the phone and turn on silent mode. The alarm should name the time of Fajr and not say that it has begun. Its buttons are blue.
- Press “Snooza”. The countdown is titled “Fajr · Snoozar”. The one on the Lock Screen says only “Fajr”: judge whether it can be taken for the time left until Fajr.
