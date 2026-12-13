#if canImport(AlarmKit)
import ActivityKit
import SwiftUI
import WidgetKit

@available(iOS 26.0, *)
struct FajrActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AlarmAttributes<FajrMetadata>.self) { context in
      HStack {
        Label("Fajr", systemImage: "alarm.fill")
        Spacer()
        timer(context.state).font(.title2)
        Spacer()
        stop(context.state)
      }.padding()
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) { Label("Fajr", systemImage: "alarm.fill") }
        DynamicIslandExpandedRegion(.trailing) { timer(context.state) }
        DynamicIslandExpandedRegion(.bottom) { stop(context.state) }
      } compactLeading: {
        Image(systemName: "alarm.fill")
      } compactTrailing: {
        timer(context.state).frame(width: 48)
      } minimal: {
        Image(systemName: "alarm.fill")
      }
    }
  }

  @ViewBuilder private func timer(_ state: AlarmPresentationState) -> some View {
    if case .countdown(let value) = state.mode {
      Text(timerInterval: value.startDate...value.fireDate, countsDown: true)
        .monospacedDigit().multilineTextAlignment(.center).lineLimit(1).minimumScaleFactor(0.75)
    }
  }

  private func stop(_ state: AlarmPresentationState) -> some View {
    Button(intent: StopFajr(state.alarmID)) { Text("Stäng av").padding(.vertical, 6) }
      .buttonStyle(.bordered).fixedSize()
  }
}
#endif
