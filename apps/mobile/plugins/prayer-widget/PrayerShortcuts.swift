// Read the same dated entries as WidgetKit, including the terminal expiry.
// Never answer with a sample, a previous day's clock time or another time zone.
private enum PrayerAnswer {
  static func current(at now: Date) -> [String: Any]? {
    let store = UserDefaults(suiteName: "group.se.islam.mobile")
    guard let entries = store?.array(forKey: "__expo_widgets_PrayerTimesWidget_timeline") as? [[String: Any]],
          let entry = entries.last(where: { row in
            guard let stamp = row["timestamp"] as? NSNumber else { return false }
            return stamp.doubleValue <= now.timeIntervalSince1970 * 1000
          }),
          let props = entry["props"] as? [String: Any], props["status"] == nil,
          props["timeZone"] is String, PrayerZone.matches(props, at: now)
    else { return nil }
    return props
  }
}

struct NextPrayerIntent: AppIntent {
  static var title: LocalizedStringResource = "När är nästa bön?"

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let now = Date()
    guard let props = PrayerAnswer.current(at: now),
          let at = props["nextAtMs"] as? NSNumber, at.doubleValue > now.timeIntervalSince1970 * 1000,
          let name = props["nextArabic"] as? String, !name.isEmpty,
          let time = props["nextTime"] as? String, time.count == 5 else {
      return .result(dialog: "Öppna islam.se för att uppdatera bönetiderna.")
    }
    if props["nextIsTomorrow"] as? Bool == true {
      return .result(dialog: "Nästa bön är \(name) i morgon klockan \(time).")
    }
    return .result(dialog: "Nästa bön är \(name) klockan \(time).")
  }
}

struct MaghribTimeIntent: AppIntent {
  static var title: LocalizedStringResource = "När är Maghrib i dag?"

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard let props = PrayerAnswer.current(at: Date()) else {
      return .result(dialog: "Öppna islam.se för att uppdatera bönetiderna.")
    }
    // Not the timetable's row: in Kiruna in June that can be the Maghrib after midnight,
    // which is tomorrow's. A schedule from before 1.3.35 only has the row.
    let row = (props["rows"] as? [[String: Any]])?.first { $0["key"] as? String == "maghrib" }?["time"] as? String
    let times = props["maghribToday"] as? [String] ?? [row].compactMap { $0 }.filter { $0.count == 5 }
    guard let time = times.first else {
      return .result(dialog: "Det finns ingen beräknad tid för Maghrib i dag.")
    }
    if times.count > 1 {
      return .result(dialog: "Maghrib infaller två gånger i dag: klockan \(time) och klockan \(times[1]).")
    }
    return .result(dialog: "Dagens tid för Maghrib är klockan \(time).")
  }
}

struct PrayerShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: NextPrayerIntent(), phrases: [
      "När är nästa bön enligt \(.applicationName)", "Nästa bön med \(.applicationName)"
    ], shortTitle: "Nästa bön", systemImageName: "clock")
    AppShortcut(intent: MaghribTimeIntent(), phrases: [
      "När är Maghrib i dag enligt \(.applicationName)"
    ], shortTitle: "Maghrib i dag", systemImageName: "sunset")
    AppShortcut(intent: OpenPrayerScreen(), phrases: [
      "Öppna \(\.$target) i \(.applicationName)", "Visa \(\.$target) i \(.applicationName)"
    ], shortTitle: "Öppna vy", systemImageName: "location.north")
  }
}
