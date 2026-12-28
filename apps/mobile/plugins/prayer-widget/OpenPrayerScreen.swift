import AppIntents
import Foundation

// Compiled into both targets. The control and shortcuts use the same handoff.
enum PrayerScreen: String, AppEnum {
  case qibla, times
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Sida"
  static var caseDisplayRepresentations: [PrayerScreen: DisplayRepresentation] = [
    .qibla: "Qibla", .times: "Bönetider"
  ]
}

struct OpenPrayerScreen: OpenIntent {
  static var title: LocalizedStringResource = "Öppna i islam.se"
  static var openAppWhenRun: Bool { true }
  @Parameter(title: "Sida") var target: PrayerScreen

  init() {}
  init(_ screen: PrayerScreen) { target = screen }

  @MainActor
  func perform() async throws -> some IntentResult {
    // The React tree may not have mounted yet on a cold launch.
    UserDefaults(suiteName: "group.se.islam.mobile")?.set(
      ["screen": target.rawValue, "at": Date().timeIntervalSince1970] as [String: Any],
      forKey: "PrayerScreenRequest")
    NotificationCenter.default.post(name: Notification.Name("PrayerScreenRequest"), object: nil)
    return .result()
  }
}
