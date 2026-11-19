# StudySpace

Offline study planner and progress tracker for Windows (Electron). Data stays on your PC.

## Get the app
1. Open the **Releases** page of this repo (right side of the repo page).
2. Download `StudySpace-Setup-x.x.x.exe` and run it.
3. If Windows says "protected your PC": **More info -> Run anyway** (the app is not code-signed).

## How releases are made
Push to `main` -> GitHub Actions builds the installer -> a new Release appears automatically.
Progress: repo -> **Actions** tab (green check = done).

## Files you may want to edit
- `dist/glass.css` - the Apple liquid-glass look and the responsive layout
- `main.js` - window behaviour (resizes from full screen down to 1/3 of the screen)
