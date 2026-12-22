// Signs Android release builds with the Google Play upload key. The keystore path, alias and password come from
// environment variables at build time (scripts/build-android-release.sh reads them from our credentials file), so no
// secret is ever written into the generated android/ project. A release build without them fails loudly instead of
// falling back to the debug key, which Play would reject.
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `
        release {
            def storePath = System.getenv("AETHERA_UPLOAD_STORE_FILE")
            if (storePath) {
                storeFile file(storePath)
                storePassword System.getenv("AETHERA_UPLOAD_STORE_PASSWORD")
                keyAlias System.getenv("AETHERA_UPLOAD_KEY_ALIAS")
                keyPassword System.getenv("AETHERA_UPLOAD_KEY_PASSWORD")
            }
        }`;

function addReleaseSigning(gradle) {
  if (gradle.includes('AETHERA_UPLOAD_STORE_FILE')) return gradle;
  const withConfig = gradle.replace(/signingConfigs\s*\{/, (match) => `${match}${RELEASE_SIGNING}`);
  const releaseType = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
  if (withConfig === gradle || !releaseType.test(withConfig)) {
    throw new Error('with-release-signing: app/build.gradle no longer has the expected signingConfigs/buildTypes blocks');
  }
  return withConfig.replace(releaseType, '$1signingConfig signingConfigs.release');
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') throw new Error('with-release-signing: expected a Groovy build.gradle');
    return { ...mod, modResults: { ...mod.modResults, contents: addReleaseSigning(mod.modResults.contents) } };
  });
};

module.exports.addReleaseSigning = addReleaseSigning;
