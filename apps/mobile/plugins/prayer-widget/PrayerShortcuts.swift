// Read the same dated entries as WidgetKit, including the terminal expiry.
// Never answer with a sample, a previous day's clock time or another time zone.
private enum PrayerAnswer {
  private static var timeline: [[String: Any]] {
    let store = UserDefaults(suiteName: "group.se.islam.mobile")
    return store?.array(forKey: "__expo_widgets_PrayerTimesWidget_timeline") as? [[String: Any]] ?? []
  }

  private static func starts(_ entry: [String: Any], by date: Date) -> Bool {
    guard let stamp = entry["timestamp"] as? NSNumber else { return false }
    return stamp.doubleValue <= date.timeIntervalSince1970 * 1000
  }

  /// The entry that holds now, and those after it.
  static func entries(from now: Date) -> [[String: Any]] {
    let entries = timeline
    guard let current = entries.lastIndex(where: { starts($0, by: now) }) else { return [] }
    return entries[current...].compactMap { $0["props"] as? [String: Any] }
  }

  /// Whether the schedule ends before then. Its last entry is the expiry.
  static func ends(before date: Date) -> Bool {
    guard let last = timeline.last else { return true }
    return starts(last, by: date)
  }

  static func current(at now: Date) throws -> [String: Any] {
    guard let props = entries(from: now).first, props["status"] == nil,
          props["timeZone"] is String, PrayerZone.matches(props, at: now)
    else { throw NoPrayerTime.outdated }
    return props
  }

  static func next(_ props: [String: Any]) -> (at: Date, name: String, time: String)? {
    guard let ms = props["nextAtMs"] as? NSNumber,
          let name = props["nextArabic"] as? String, !name.isEmpty,
          let time = props["nextTime"] as? String, time.count == 5 else { return nil }
    return (Date(timeIntervalSince1970: ms.doubleValue / 1000), name, time)
  }
}

// Thrown and not only said, so that an automation stops instead of going on without a time.
private struct NoPrayerTime: Error, CustomLocalizedStringResourceConvertible {
  let localizedStringResource: LocalizedStringResource
  static let outdated = NoPrayerTime(localizedStringResource: "Öppna islam.se för att uppdatera bönetiderna.")
}

struct NextPrayerIntent: AppIntent {
  static var title: LocalizedStringResource = "När är nästa bön?"

  func perform() async throws -> some IntentResult & ReturnsValue<Date> & ProvidesDialog {
    let now = Date()
    let props = try PrayerAnswer.current(at: now)
    guard let next = PrayerAnswer.next(props), next.at > now else { throw NoPrayerTime.outdated }
    if props["nextIsTomorrow"] as? Bool == true {
      return .result(value: next.at, dialog: "Nästa bön är \(next.name) i morgon klockan \(next.time).")
    }
    return .result(value: next.at, dialog: "Nästa bön är \(next.name) klockan \(next.time).")
  }
}

// The raw values are the app's own keys (PrayerKey).
enum PrayerName: String, AppEnum {
  case fajr, dhuhr, asr, maghrib, isha
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Bön"
  static var caseDisplayRepresentations: [PrayerName: DisplayRepresentation] = [
    .fajr: "Fajr", .dhuhr: "Ẓuhr", .asr: "ʿAṣr", .maghrib: "Maghrib", .isha: "ʿIshāʾ"
  ]
}

struct PrayerTimeIntent: AppIntent {
  static var title: LocalizedStringResource = "När är en viss bön?"
  @Parameter(title: "Bön") var prayer: PrayerName

  func perform() async throws -> some IntentResult & ReturnsValue<Date> & ProvidesDialog {
    let now = Date()
    let props = try PrayerAnswer.current(at: now)
    let key = prayer.rawValue
    // Far north a prayer can be without a time for days.
    guard let entry = PrayerAnswer.entries(from: now).first(where: { $0["nextKey"] as? String == key }),
          let next = PrayerAnswer.next(entry), next.at > now,
          Calendar.current.isDateInToday(next.at) || Calendar.current.isDateInTomorrow(next.at) else {
      // Past the end of the schedule a time is not absent, only unknown.
      let tomorrowEnds = Calendar.current.startOfDay(for: now).addingTimeInterval(2 * 86_400)
      if PrayerAnswer.ends(before: tomorrowEnds) { throw NoPrayerTime.outdated }
      throw NoPrayerTime(localizedStringResource: "Det finns ingen beräknad tid för den bönen i dag eller i morgon.")
    }
    guard PrayerZone.matches(entry, at: next.at) else { throw NoPrayerTime.outdated }
    let today = Calendar.current.isDateInToday(next.at)
    let day = today ? "i dag" : "i morgon"
    let begun = (props["rows"] as? [[String: Any]])?
      .first { $0["key"] as? String == key && $0["isCurrent"] as? Bool == true }?["time"] as? String
    if let begun {
      return .result(value: next.at,
        dialog: "\(next.name) började klockan \(begun). Nästa gång är \(day) klockan \(next.time).")
    }
    let name = today ? next.name : "Nästa \(next.name)"
    return .result(value: next.at, dialog: "\(name) är \(day) klockan \(next.time).")
  }
}

// Kept beside PrayerTimeIntent for the shortcuts readers have already saved.
struct MaghribTimeIntent: AppIntent {
  static var title: LocalizedStringResource = "När är Maghrib i dag?"

  func perform() async throws -> some IntentResult & ReturnsValue<Date> & ProvidesDialog {
    let now = Date()
    let props = try PrayerAnswer.current(at: now)
    // Not the timetable's row: in Kiruna in June that can be the Maghrib after midnight,
    // which is tomorrow's. A schedule from before 1.3.35 only has the row.
    let row = (props["rows"] as? [[String: Any]])?.first { $0["key"] as? String == "maghrib" }?["time"] as? String
    let times = props["maghribToday"] as? [String] ?? [row].compactMap { $0 }.filter { $0.count == 5 }
    guard let time = times.first, let hour = Int(time.prefix(2)), let minute = Int(time.suffix(2)),
          let at = Calendar.current.date(bySettingHour: hour, minute: minute, second: 0, of: now) else {
      throw NoPrayerTime(localizedStringResource: "Det finns ingen beräknad tid för Maghrib i dag.")
    }
    if times.count > 1 {
      return .result(value: at,
        dialog: "Maghrib infaller två gånger i dag: klockan \(time) och klockan \(times[1]).")
    }
    return .result(value: at, dialog: "Dagens tid för Maghrib är klockan \(time).")
  }
}

struct PrayerShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: NextPrayerIntent(), phrases: [
      "När är nästa bön enligt \(.applicationName)", "Nästa bön med \(.applicationName)"
    ], shortTitle: "Nästa bön", systemImageName: "clock")
    AppShortcut(intent: PrayerTimeIntent(), phrases: [
      "När är \(\.$prayer) enligt \(.applicationName)", "Vilken tid är \(\.$prayer) enligt \(.applicationName)"
    ], shortTitle: "Bönetid", systemImageName: "moon.stars")
    AppShortcut(intent: MaghribTimeIntent(), phrases: [
      "När är Maghrib i dag enligt \(.applicationName)"
    ], shortTitle: "Maghrib i dag", systemImageName: "sunset")
    AppShortcut(intent: OpenPrayerScreen(), phrases: [
      "Öppna \(\.$target) i \(.applicationName)", "Visa \(\.$target) i \(.applicationName)"
    ], shortTitle: "Öppna i islam.se", systemImageName: "location.north")
  }
}
