# StudySpace

Offline-first study planner and progress tracker for Windows (Electron).
Your data stays on your PC. Optional: link a Google account for encrypted Google Drive backups.

## Install
1. Open **Releases** (right side of the repo page) and download `StudySpace-Setup-x.x.x.exe`.
2. If Windows says "protected your PC": **More info -> Run anyway** (the app is not code-signed).

## Features
- First-run setup wizard, light/dark + 7 color themes, resizable window (down to 1/3 of the screen)
- Several profiles on one PC (photo + personal info, separate data per profile)
- Encrypted backups (AES-256, your own password) to a folder on the PC and/or your Google Drive
  on a schedule: daily, 3 days, weekly, 2 weeks, 3 weeks, monthly. Restore from file or Drive.

## How releases are built (no secrets in the code)
Push to `main` -> GitHub Actions builds the installer -> a new Release appears.

### Turning on Google sign-in / Drive backup
The Google keys are **never** stored in this repo. They live in GitHub Secrets:
1. Repo -> **Settings -> Secrets and variables -> Actions -> New repository secret**
2. Add `GOOGLE_CLIENT_ID` (the Client ID from Google Cloud)
3. Add `GOOGLE_CLIENT_SECRET` (the Client secret)
4. Push any change (or Actions -> Run workflow). The build adds the keys to the installer.

Without the secrets the app still works; only the Google buttons are switched off.
The workflow also refuses to build if a Google key was committed by mistake.

> Note: a desktop app can never hide its Google client keys 100% - they must be inside the installed app.
> Google treats desktop client secrets as non-confidential. The keys alone cannot open anyone's Drive;
> every person still has to sign in and approve access, and the app can only touch its own hidden backup folder.

## Files you may want to edit
- `dist/glass.css`, `dist/pro.css` - look and layout
- `dist/pro.js` - setup wizard, profiles, Settings tabs
- `lib/` - profiles, encryption, Google Drive, backup schedule
- `main.js` - window behaviour
