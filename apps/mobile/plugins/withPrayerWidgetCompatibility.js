const fs = require('node:fs');
const path = require('node:path');
const { withFinalizedMod } = require('expo/config-plugins');

// Expo's configured WidgetBundle omits configurable widgets on iOS 16.4.
// Keep the original kind and layout there, without referencing iOS 17 intents.
function preserveWidget(directory) {
  const index = path.join(directory, 'index.swift');
  const widget = path.join(directory, 'PrayerTimesWidget.swift');
  const bundle = fs.readFileSync(index, 'utf8');
  if (bundle.includes('enum PrayerWidgetEntryPoint')) return;
  const source = fs.readFileSync(widget, 'utf8');
  const options = source.match(/\.configurationDisplayName\([^\n]+\n\s*\.description\([^\n]+\n\s*\.supportedFamilies\([^\n]+/);
  if (!bundle.includes('@main\nstruct ExportWidgets0') || !options || !source.includes('// AppIntent')) {
    throw new Error('Review the Expo widget template before generating Bönetider for iOS 16.');
  }
  fs.writeFileSync(widget, source
    .replace('Bönetider Configuration', 'Bönetider')
    .replace(/^(struct PrayerTimesWidget(?:ConfigurationAppIntent|TimelineEntry|TimelineProvider|EntryView):)/gm,
      '@available(iOS 17.0, *)\n$1'));
  fs.writeFileSync(index, bundle.replace('@main\nstruct ExportWidgets0', `@main
enum PrayerWidgetEntryPoint {
  @MainActor static func main() {
    if #available(iOS 17.0, *) {
      ExportWidgets0.main()
    } else {
      LegacyPrayerBundle.main()
    }
  }
}

struct LegacyPrayerBundle: WidgetBundle {
  var body: some Widget {
    LegacyPrayerWidget()
    WidgetLiveActivity()
  }
}

struct LegacyPrayerProvider: TimelineProvider {
  private let provider = WidgetsTimelineProvider(name: "PrayerTimesWidget")

  func placeholder(in context: Context) -> WidgetsTimelineEntry {
    provider.placeholder(in: context)
  }

  func getSnapshot(in context: Context, completion: @escaping @Sendable (WidgetsTimelineEntry) -> Void) {
    let empty = placeholder(in: context)
    provider.getTimeline(in: context) { timeline in
      let now = Date()
      completion(timeline.entries.last(where: { $0.date <= now }) ?? empty)
    }
  }

  func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<WidgetsTimelineEntry>) -> Void) {
    provider.getTimeline(in: context, completion: completion)
  }
}

struct LegacyPrayerWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "PrayerTimesWidget", provider: LegacyPrayerProvider()) { entry in
      WidgetsEntryView(entry: entry)
    }
    ${options[0]}
  }
}

struct ExportWidgets0`));
}

module.exports = function withPrayerWidgetCompatibility(config) {
  return withFinalizedMod(config, ['ios', result => {
    preserveWidget(path.join(result.modRequest.platformProjectRoot, 'ExpoWidgetsTarget'));
    return result;
  }]);
};
module.exports.preserveWidget = preserveWidget;
