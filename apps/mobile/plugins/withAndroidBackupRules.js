// Keep the map's downloaded tiles out of Android's backups. They can be fetched again, they show
// where the reader has looked, and they grow to 96 MB (src/lib/map/offline.ts): a cloud backup
// over 25 MB is not made at all, so the reader's settings were lost with them.
const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

// MapLibre keeps its cache in Context.getFilesDir(), which is the »file« domain's root.
const TILES = '<exclude domain="file" path="mbgl-offline.db" />';

const RESOURCES = {
  // Android 12 and later. A section left out would mean that everything in it is copied.
  data_extraction_rules: `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        ${TILES}
    </cloud-backup>
    <device-transfer>
        ${TILES}
    </device-transfer>
</data-extraction-rules>
`,
  // Android 11 and earlier.
  full_backup_content: `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    ${TILES}
</full-backup-content>
`,
};

function useBackupRules(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
  application.$['android:fullBackupContent'] = '@xml/full_backup_content';
  return manifest;
}

function writeBackupRules(androidRoot) {
  const directory = path.join(androidRoot, 'app/src/main/res/xml');
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, xml] of Object.entries(RESOURCES)) fs.writeFileSync(path.join(directory, `${name}.xml`), xml);
}

module.exports = function withAndroidBackupRules(config) {
  config = withAndroidManifest(config, (android) => {
    useBackupRules(android.modResults);
    return android;
  });
  return withDangerousMod(config, ['android', (android) => {
    writeBackupRules(android.modRequest.platformProjectRoot);
    return android;
  }]);
};
module.exports.useBackupRules = useBackupRules;
module.exports.writeBackupRules = writeBackupRules;
