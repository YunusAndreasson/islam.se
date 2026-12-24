/* global __dirname */
const { expect, it } = require('@jest/globals');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { preserveWidget, addShortcuts } = require('./withPrayerWidgetCompatibility');
const { PRAYER_LABELS } = require('../src/lib/prayer-times');

it('generates the same widget kind on both sides of the iOS 17 boundary', async () => {
  const generate = require('../node_modules/expo-widgets/plugin/build/ios/withWidgetSourceFiles').default;
  const app = require('../app.json').expo;
  const options = app.plugins.find(entry => entry[0] === 'expo-widgets')[1];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prayer-widget-'));
  const directory = path.join(root, 'ExpoWidgetsTarget');
  try {
    const config = generate({}, { ...options, targetName: 'ExpoWidgetsTarget', onFilesGenerated() {} });
    await config.mods.ios.dangerous({ ...app, modRequest: { platformProjectRoot: root }, modResults: {} });
    preserveWidget(directory);
    preserveWidget(directory);
    const bundle = fs.readFileSync(path.join(directory, 'index.swift'), 'utf8');
    const widget = fs.readFileSync(path.join(directory, 'PrayerTimesWidget.swift'), 'utf8');
    expect(bundle.match(/@main/g)).toHaveLength(1);
    expect(bundle).toContain('StaticConfiguration(kind: "PrayerTimesWidget"');
    expect(bundle).toContain('LegacyPrayerBundle.main()');
    expect(widget).toContain('@available(iOS 17.0, *)\nstruct PrayerTimesWidgetTimelineProvider');
    expect(widget).toContain('AppIntentConfiguration(kind: name');
    expect(widget).toContain('entries.last(where: { $0.date <= now })');
    expect(widget).toContain('context.isPreview');
    expect(bundle).toContain('PrayerControlBundle.main()');
    expect(bundle).toContain('@available(iOS 18.0, *)\nstruct PrayerControlBundle');
    expect(bundle).toContain('QiblaControl()');
    expect(bundle).toContain('FajrActivity()');
    expect(widget).toContain('AlarmAttributes<FajrMetadata>');
    expect(widget).toContain('struct StopFajr: LiveActivityIntent');
    expect(bundle).toContain('PrayerRing(date: entry.date, props: entry.props)');
    expect(widget).toContain('PrayerRing(date: entry.date, props: entry.props)');
    expect(widget).toContain('PrayerTimesWidgetTimelineEntry.scheduled(');
    expect(widget).toContain('policy: PrayerTimesWidgetTimelineEntry.policy(entries, now: Date())');
    expect(widget).not.toContain('policy: .atEnd)');
    // Both the widget and Siri refuse a schedule made for another time zone.
    expect(widget.match(/enum PrayerZone/g)).toHaveLength(1);
    expect(widget).toContain('if family == .accessoryRectangular && sample != "seconds" { continue }');
    expect(widget).toContain('var relevance: TimelineEntryRelevance?');
    expect(widget).toContain('Circle().trim(');
    expect(widget).not.toContain('ProgressView(');
    expect(widget).toContain('ControlWidgetButton(action: OpenPrayerScreen(.qibla))');
    const delegate = addShortcuts('import Expo\nclass AppDelegate {}');
    const shared = fs.readFileSync(path.join(__dirname, 'prayer-widget/OpenPrayerScreen.swift'), 'utf8');
    expect(widget).toContain(shared);
    expect(delegate).toContain(shared);
    expect(delegate).toContain('struct PrayerShortcuts: AppShortcutsProvider');
    expect(delegate).toContain('__expo_widgets_PrayerTimesWidget_timeline');
    expect(delegate.match(/enum PrayerZone/g)).toHaveLength(1);
    expect(delegate).toContain('props["maghribToday"]');
    expect(delegate).toContain('\\(\\.$target)');
    // Siri finds a prayer in the stored schedule by the app's own key for it, and a shortcut
    // saved with the older question about Maghrib still has it to run.
    const names = Object.entries(PRAYER_LABELS).filter(([key]) => key !== 'sunrise');
    expect(delegate).toContain(names.map(([key, name]) => `.${key}: "${name}"`).join(', '));
    expect(delegate).toContain('AppShortcut(intent: PrayerTimeIntent()');
    expect(delegate).toContain('struct MaghribTimeIntent: AppIntent');
    expect(delegate).not.toContain('\\\\(');
    const later = delegate + '// Other plugin';
    expect(addShortcuts(later)).toEqual(later);
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
});
