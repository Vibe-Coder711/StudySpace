# Build notes (for the project owner)

Pushing to `main` builds **both** apps and publishes them in one release:

| Job | Output |
| --- | --- |
| `windows` | `StudySpace-Setup-x.y.z.exe` |
| `android` | `StudySpace-Android-x.y.z.apk` (Android 10 or newer) |
| `release` | one GitHub release with both files |

If the Android job fails, the Windows release is still published.

## GitHub Secrets (Settings -> Secrets and variables -> Actions)

| Secret | Used for | Required |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in and Drive backup on Windows ("Desktop app" client) | optional |
| `GOOGLE_ANDROID_CLIENT_ID` | Google sign-in and Drive backup on Android ("Android" client) | optional |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | sign the APK with your own private key | optional |

Without the Google secrets the apps work normally and only the Google buttons are switched off.
Keys are never stored in the code. The build stops if it finds one in the repository.

## Android signing key
The APK is signed with the key in `mobile/signing/` unless you add your own private key through the secrets above.
Keep the same key for every release so new versions install over old ones.

## Google client for Android
In Google Cloud -> Credentials -> **Create client ID -> Android**:
- Package name: `com.faizullah.studyspace`
- SHA-1 certificate fingerprint: the fingerprint of the key that signs the APK
