---
order: 2
---

# Building the Android app

## Building the app, and signing it

An APK can only be installed over (as an update of) another one if both are signed with **the same key**. The debug key Android's tools make is different on every computer, so an APK built on a second computer would not update the first one's. Use one key of your own instead, and keep it with you:

1. Once, on any computer: `bash apps/mobile/scripts/make-keystore.sh`. It asks for a password, writes `android/cave-notes.jks` and `android/keystore.properties` (git ignores both) and prints the key as base64 text.
2. Store in a password manager: the password, the alias (`cavenotes`) and the base64 text. Never put them in the repository.
3. On a computer that has no key yet, either save the base64 text to a file and set it for one build,

   ```
   CAVE_KEYSTORE_B64="$(cat key.b64)" CAVE_KEYSTORE_PASSWORD=… CAVE_KEY_ALIAS=cavenotes CAVE_KEY_PASSWORD=… bash apps/mobile/scripts/build-apk.sh
   ```

   or put the same four values in an `android/keystore.properties` file there (`storeFile=`, `storePassword=`, `keyAlias=`, `keyPassword=`).

The build script says which key it is using, and warns when it has none. The first time you switch to your own key, uninstall the old app once (its notes are in your folder, not in the app; only the app's saved settings and indexes go).

In a build service such as GitHub Actions the same four values are *secrets* and the build script gets them as environment variables.
