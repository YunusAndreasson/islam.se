@available(iOS 18.0, *)
struct QiblaControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "se.islam.mobile.qibla") {
      ControlWidgetButton(action: OpenPrayerScreen(.qibla)) {
        Label("Qibla", systemImage: "location.north.fill")
      }
    }
    .displayName("Qibla")
    .description("Öppna kompassen och se riktningen mot Kaba.")
  }
}
