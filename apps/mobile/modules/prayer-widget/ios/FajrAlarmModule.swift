import ExpoModulesCore
import Foundation
#if canImport(AlarmKit)
import AlarmKit
import SwiftUI
#endif

public final class FajrAlarmModule: Module {
  private var observer: Task<Void, Never>?

  public func definition() -> ModuleDefinition {
    Name("FajrAlarm")
    #if canImport(AlarmKit)
    Constant("supported") { () -> Bool in
      if #available(iOS 26.0, *) { return true }
      return false
    }
    Events("onAlarmsChanged")
    OnStartObserving {
      guard #available(iOS 26.0, *) else { return }
      self.observer = Task { [weak self] in
        for await _ in AlarmManager.shared.alarmUpdates {
          if Task.isCancelled { break }
          self?.sendEvent("onAlarmsChanged", [:])
        }
      }
    }
    OnStopObserving { self.observer?.cancel() }
    OnDestroy { self.observer?.cancel() }

    AsyncFunction("authorize") { () async throws -> Bool in
      guard #available(iOS 26.0, *) else { return false }
      return try await AlarmManager.shared.requestAuthorization() == .authorized
    }
    AsyncFunction("snapshot") { () throws -> [String: Any] in
      guard #available(iOS 26.0, *) else { return [:] }
      let manager = AlarmManager.shared
      guard manager.authorizationState == .authorized else {
        return ["permission": manager.authorizationState == .denied ? "denied" : "unknown", "alarms": [] as [String]]
      }
      let alarms = try manager.alarms.compactMap { alarm -> [String: Any]? in
        let id = alarm.id.uuidString.lowercased()
        guard id.hasPrefix("fa170001-") else { return nil }
        // A snooze belongs to the system. Never cancel it when the rolling
        // window advances past the original wake-up time.
        guard alarm.state == .scheduled, case .fixed(let date)? = alarm.schedule else {
          return ["id": id, "active": true]
        }
        return ["id": id, "at": (date.timeIntervalSince1970 * 1000).rounded()]
      }
      return ["permission": "authorized", "alarms": alarms]
    }
    AsyncFunction("cancel") { (id: String) throws in
      guard #available(iOS 26.0, *) else { return }
      guard let uuid = UUID(uuidString: id) else { throw CocoaError(.coderInvalidValue) }
      try AlarmManager.shared.cancel(id: uuid)
    }
    AsyncFunction("schedule") { (id: String, at: Double, title: String) async throws -> String in
      guard #available(iOS 26.0, *) else { return "unavailable" }
      let date = Date(timeIntervalSince1970: at / 1000)
      guard let uuid = UUID(uuidString: id), date > Date() else { return "expired" }
      // Worded in src/lib/fajr-alarm.ts: an alarm before Fajr must not say that Fajr is here.
      let title = LocalizedStringResource(stringLiteral: title)
      let snooze = AlarmButton(text: "Snooza", textColor: .white, systemImageName: "zzz")
      let alert: AlarmPresentation.Alert
      if #available(iOS 26.1, *) {
        alert = .init(title: title, secondaryButton: snooze, secondaryButtonBehavior: .countdown)
      } else {
        alert = .init(title: title,
          stopButton: AlarmButton(text: "Stäng av", textColor: .white, systemImageName: "stop.fill"),
          secondaryButton: snooze, secondaryButtonBehavior: .countdown)
      }
      let attributes = AlarmAttributes<FajrMetadata>(
        presentation: AlarmPresentation(alert: alert, countdown: .init(title: "Fajr · Snoozar")),
        metadata: FajrMetadata(), tintColor: Color(red: 42 / 255, green: 85 / 255, blue: 127 / 255))
      let config = AlarmManager.AlarmConfiguration<FajrMetadata>(
        countdownDuration: .init(preAlert: nil, postAlert: 300),
        schedule: .fixed(date), attributes: attributes, sound: .default)
      do {
        _ = try await AlarmManager.shared.schedule(id: uuid, configuration: config)
        return "scheduled"
      } catch AlarmManager.AlarmError.maximumLimitReached {
        return "full"
      }
    }
    #endif
  }
}
