#if canImport(AlarmKit)
import AlarmKit
import AppIntents

@available(iOS 26.0, *)
struct StopFajr: LiveActivityIntent {
  static var title: LocalizedStringResource = "Stäng av Fajr-larmet"
  static var isDiscoverable: Bool { false }
  @Parameter(title: "Larm") var identifier: String
  init() {}
  init(_ id: UUID) { identifier = id.uuidString }
  func perform() async throws -> some IntentResult {
    if let id = UUID(uuidString: identifier) {
      try AlarmManager.shared.cancel(id: id)
    }
    return .result()
  }
}
#endif
