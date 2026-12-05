#!/usr/bin/env python3
"""Run after `npx cap add android`. Adds the native timer plugin, permissions, icons, splash screen, Android 10+ settings
and the Google sign-in redirect to the generated Android project. Safe to run more than once."""
import json, os, re, shutil, sys

here = os.path.dirname(os.path.abspath(__file__))
mobile = os.path.dirname(here)
android = os.path.join(mobile, 'android')
main = os.path.join(android, 'app', 'src', 'main')
pkg_dir = os.path.join(main, 'java', 'com', 'faizullah', 'studyspace')
if not os.path.isdir(main):
    sys.exit('Android project not found - run "npx cap add android" first')

def read(p): return open(p, encoding='utf-8').read()
def write(p, s): open(p, 'w', encoding='utf-8').write(s)

# 1) native code
os.makedirs(pkg_dir, exist_ok=True)
for f in ('MainActivity.java', 'StudyTimerPlugin.java'):
    shutil.copy(os.path.join(here, f), os.path.join(pkg_dir, f))

# 2) icons + notification icon + colours
res_src, res_dst = os.path.join(here, 'res'), os.path.join(main, 'res')
for root, _, files in os.walk(res_src):
    for f in files:
        d = os.path.join(res_dst, os.path.relpath(root, res_src)); os.makedirs(d, exist_ok=True)
        shutil.copy(os.path.join(root, f), os.path.join(d, f))

# 3) splash screen: our logo on a calm background instead of the default Capacitor image
try:
    from PIL import Image
    logo = Image.open(os.path.join(here, 'splash-logo.png')).convert('RGBA')
    for root, _, files in os.walk(res_dst):
        if 'splash.png' in files:
            p = os.path.join(root, 'splash.png'); w, h = Image.open(p).size
            img = Image.new('RGBA', (w, h), (242, 242, 247, 255)); s = int(min(w, h) * 0.26)
            lg = logo.resize((s, s), Image.LANCZOS); img.alpha_composite(lg, ((w - s) // 2, (h - s) // 2)); img.convert('RGB').save(p)
except Exception as e:
    print('splash not replaced:', e)

# 4) manifest: permissions + Google sign-in redirect
mf = os.path.join(main, 'AndroidManifest.xml'); m = read(mf)
perms = ['POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM', 'RECEIVE_BOOT_COMPLETED', 'VIBRATE', 'WAKE_LOCK', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS']
add = ''.join(f'    <uses-permission android:name="android.permission.{p}" />\n' for p in perms if f'android.permission.{p}"' not in m)
if add: m = m.replace('</manifest>', add + '</manifest>')
cfgp = os.path.join(mobile, 'android-config.json')
if os.path.exists(cfgp):
    cid = (json.load(open(cfgp)).get('clientId') or '').replace('.apps.googleusercontent.com', '')
    if cid and 'com.googleusercontent.apps.' not in m:
        flt = f'''
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.googleusercontent.apps.{cid}" />
            </intent-filter>
'''
        i = m.index('</intent-filter>') + len('</intent-filter>'); m = m[:i] + flt + m[i:]
write(mf, m)

# 5) Android 10 (API 29) and up
vg = os.path.join(android, 'variables.gradle'); v = read(vg)
v = re.sub(r'minSdkVersion = \d+', 'minSdkVersion = 29', v); write(vg, v)

# 6) version
pj = json.load(open(os.path.join(mobile, 'package.json')))
bg = os.path.join(android, 'app', 'build.gradle'); b = read(bg)
b = re.sub(r'versionCode \d+', 'versionCode ' + os.environ.get('APP_VERSION_CODE', '1'), b)
b = re.sub(r'versionName "[^"]*"', 'versionName "' + pj['version'] + '"', b); write(bg, b)
print('Android project patched: min Android 10 (API 29), version', pj['version'])
