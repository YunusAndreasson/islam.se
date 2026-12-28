/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');
const { withAppDelegate, withFinalizedMod } = require('expo/config-plugins');

const swift = name => fs.readFileSync(path.join(__dirname, 'prayer-widget', name + '.swift'), 'utf8');

function addShortcuts(source) {
  const marker = '// islam.se prayer shortcuts';
  const end = '// end islam.se prayer shortcuts';
  const block = [marker, swift('PrayerZone'), swift('OpenPrayerScreen'), swift('PrayerShortcuts'), swift('StopFajr'), end].join('\n\n');
  if (!source.includes(marker)) return source.trimEnd() + '\n\n' + block + '\n';
  if (!source.includes(end)) throw new Error('Missing end of prayer shortcuts in AppDelegate.');
  return source.slice(0, source.indexOf(marker)) + block + source.slice(source.indexOf(end) + end.length);
}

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
  const timeline = 'let entries = self.parseTimeline(configuration: configuration)';
  const policy = 'entries: entries, policy: .atEnd';
  const view = 'PrayerTimesWidgetEntryView(entry: entry)';
  const activity = '    WidgetLiveActivity()';
  if (!source.includes(timeline) || !source.includes(policy) || !source.includes(view) || !bundle.includes(activity)) {
    throw new Error('Review the Expo timeline and widget bundle before installing prayer controls.');
  }
  const configured = source
    .replace(timeline, 'let entries = PrayerTimesWidgetTimelineEntry.scheduled(self.parseTimeline(configuration: configuration), family: context.family, now: Date())')
    .replace(policy, 'entries: entries, policy: PrayerTimesWidgetTimelineEntry.policy(entries, now: Date())')
    .replace(view, view + '.overlay { PrayerRing(date: entry.date, props: entry.props) }')
    .replace('Bönetider Configuration', 'Bönetider')
    .replace(/^(struct PrayerTimesWidget(?:ConfigurationAppIntent|TimelineEntry|TimelineProvider|EntryView):)/gm,
      '@available(iOS 17.0, *)\n$1');
  fs.writeFileSync(widget, [configured, swift('PrayerZone'), swift('PrayerTimeline'), swift('OpenPrayerScreen'), swift('QiblaControl'),
    fs.readFileSync(path.join(__dirname, '../modules/prayer-widget/ios/FajrMetadata.swift'), 'utf8'),
    swift('StopFajr'), swift('FajrActivity')].join('\n\n'));
  fs.writeFileSync(index, bundle.replace('@main\nstruct ExportWidgets0', `@main
enum PrayerWidgetEntryPoint {
  @MainActor static func main() {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      FajrWidgetBundle.main()
      return
    }
    #endif
    if #available(iOS 18.0, *) {
      PrayerControlBundle.main()
    } else if #available(iOS 17.0, *) {
      ExportWidgets0.main()
    } else {
      LegacyPrayerBundle.main()
    }
  }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
struct FajrWidgetBundle: WidgetBundle {
  var body: some Widget {
    PrayerTimesWidget()
    WidgetLiveActivity()
    QiblaControl()
    FajrActivity()
  }
}
#endif

@available(iOS 18.0, *)
struct PrayerControlBundle: WidgetBundle {
  var body: some Widget {
    PrayerTimesWidget()
    WidgetLiveActivity()
    QiblaControl()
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
    let empty = placeholder(in: context)
    provider.getTimeline(in: context) { timeline in
      let now = Date()
      // This entry type cannot be made outside Expo's module. The placeholder says »Öppna appen«.
      guard PrayerZone.matches(timeline.entries.last(where: { $0.date <= now })?.props, at: now) else {
        completion(Timeline(entries: [empty], policy: .after(now.addingTimeInterval(3600))))
        return
      }
      completion(timeline)
    }
  }
}

struct LegacyPrayerWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "PrayerTimesWidget", provider: LegacyPrayerProvider()) { entry in
      WidgetsEntryView(entry: entry).overlay { PrayerRing(date: entry.date, props: entry.props) }
    }
    ${options[0]}
  }
}

struct ExportWidgets0`));
}

module.exports = function withPrayerWidgetCompatibility(config) {
  config = withAppDelegate(config, result => {
    if (result.modResults.language !== 'swift') throw new Error('Prayer shortcuts require a Swift AppDelegate.');
    result.modResults.contents = addShortcuts(result.modResults.contents);
    return result;
  });
  return withFinalizedMod(config, ['ios', result => {
    preserveWidget(path.join(result.modRequest.platformProjectRoot, 'ExpoWidgetsTarget'));
    return result;
  }]);
};
module.exports.preserveWidget = preserveWidget;
module.exports.addShortcuts = addShortcuts;
