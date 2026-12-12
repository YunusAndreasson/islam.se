const { expect, it } = require('@jest/globals');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { preserveWidget } = require('./withPrayerWidgetCompatibility');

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
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
});
