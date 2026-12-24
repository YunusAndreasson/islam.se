const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { useBackupRules, writeBackupRules } = require('./withAndroidBackupRules');

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-rules-')); });
afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

describe('withAndroidBackupRules', () => {
  it('points the application at both rule files and leaves backup itself on', () => {
    const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true' } }] } };
    useBackupRules(manifest);
    expect(manifest.manifest.application[0].$).toEqual({
      'android:name': '.MainApplication',
      'android:allowBackup': 'true',
      'android:dataExtractionRules': '@xml/data_extraction_rules',
      'android:fullBackupContent': '@xml/full_backup_content',
    });
  });

  it('excludes the map cache from every kind of backup, and nothing else', () => {
    writeBackupRules(root);
    writeBackupRules(root);
    const read = name => fs.readFileSync(path.join(root, 'app/src/main/res/xml', name), 'utf8');
    const excludes = xml => xml.match(/<(?:ex|in)clude [^>]*>/g);
    const tiles = '<exclude domain="file" path="mbgl-offline.db" />';
    const rules = read('data_extraction_rules.xml');
    for (const section of ['cloud-backup', 'device-transfer']) {
      expect(excludes(rules.match(new RegExp(`<${section}>([^]*)</${section}>`))[1])).toEqual([tiles]);
    }
    expect(excludes(rules)).toHaveLength(2);
    expect(excludes(read('full_backup_content.xml'))).toEqual([tiles]);
  });
});
