# iPhone checks for 1.3.26

Use a native build with the widget extension. Open the app once to populate the shared prayer schedule. An older install receiving only a JavaScript update cannot install the Swift code.

## Lock Screen and Smart Stack

- Add the circular and rectangular widgets on an iPhone using English as its system language. The circle should contain a single prayer name and clock time, with a thin ring outside the lettering. The rectangle should show one countdown with “om”. Check the longest names, VoiceOver and Always-On Display.
- The ring advances in scheduled steps. In the first 24 hours the iOS 17+ provider aims for roughly ten minutes between steps, then roughly thirty. Prayer boundaries and nearby scheduled entries take precedence. iOS 16 uses the existing timeline dates.
- Put the Home Screen widget in a Smart Stack with Smart Rotate enabled. On iOS 17+ the widget signals greater relevance near prayer time and during the final ten minutes of Fajr. iOS decides when to surface it. During Fajr, confirm the Home Screen shows “Fajr slutar” with Ẓuhr marked next in the timetable.
- Compare the first entry after midnight with the app, including after ʿIshāʾ, at a daylight saving transition and in Kiruna in summer. The shared schedule covers seven days from its last refresh. After expiry the widget should prompt “Öppna appen” and Siri should decline to read expired times.

## Shortcuts and controls

- With Swedish Siri, try “När är nästa bön enligt islam.se” and “När är Maghrib i dag enligt islam.se”. Check the answers against the app in airplane mode, including tomorrow’s Fajr. The spoken answer for the next prayer always names an obligatory prayer.
- Find islam.se in Shortcuts and open Qibla and Bönetider. On iOS 18+ also add Qibla in Control Center or to the Lock Screen. Check a cold launch, a warm launch from Settings and a repeated tap. Confirm the compass opens once and Back returns to the map.
- Change location or calculation method, then verify the spoken answer and widget use the new schedule. Check for an update prompt if the device changes time zone before the app refreshes.

## Live Activity

Start a countdown within the final hour and lock the phone. Leave the app suspended through prayer time. The Lock Screen banner should clear at the prayer. The app ends the activity with delayed Lock Screen dismissal, so the Dynamic Island does not retain a persistent countdown.
