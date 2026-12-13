import ExpoModulesCore
import WidgetKit

public final class PrayerWidgetModule: Module {
  private var screenObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("PrayerWidgetPlacement")
    Events("onPrayerScreen")
    OnStartObserving {
      self.screenObserver = NotificationCenter.default.addObserver(
        forName: Notification.Name("PrayerScreenRequest"), object: nil, queue: .main
      ) { [weak self] _ in
        self?.sendEvent("onPrayerScreen", [:])
      }
    }
    OnStopObserving {
      if let observer = self.screenObserver { NotificationCenter.default.removeObserver(observer) }
      self.screenObserver = nil
    }
    // Consume on the main queue shared by the foreground OpenIntent. Never
    // replay a control tap on an unrelated launch after onboarding or a crash.
    AsyncFunction("takePrayerScreen") { () -> String? in
      let defaults = UserDefaults(suiteName: "group.se.islam.mobile")
      guard let request = defaults?.dictionary(forKey: "PrayerScreenRequest") else { return nil }
      defaults?.removeObject(forKey: "PrayerScreenRequest")
      guard let time = request["at"] as? Double,
            (0..<60).contains(Date().timeIntervalSince1970 - time) else { return nil }
      return request["screen"] as? String
    }.runOnQueue(.main)
    AsyncFunction("snapshot") { (promise: Promise) in
      WidgetCenter.shared.getCurrentConfigurations { result in
        switch result {
        case .success(let widgets):
          let present = widgets.contains { $0.kind == "PrayerTimesWidget" }
          promise.resolve(["present": present, "receipts": []] as [String: Any])
        case .failure(let error):
          promise.reject("WIDGET_QUERY_FAILED", error.localizedDescription)
        }
      }
    }
  }
}
