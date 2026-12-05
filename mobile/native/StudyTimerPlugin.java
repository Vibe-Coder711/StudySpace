package com.faizullah.studyspace;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Study timer notification: a live clock in the notification bar (the system draws and updates the clock itself,
 * so it keeps counting even when the app is closed) with Pause/Resume and Stop buttons.
 * Also: battery / exact-alarm status and shortcuts to the right Android settings screens.
 */
@CapacitorPlugin(name = "StudyTimer")
public class StudyTimerPlugin extends Plugin {
    private static final String CHANNEL = "study_timer";
    private static final int NOTIFICATION_ID = 7001;
    private String pendingCmd = "";

    @Override
    public void load() {
        try {
            String c = takeCommand(getActivity().getIntent());
            if (c != null) pendingCmd = c;
        } catch (Exception ignored) { }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String c = takeCommand(intent);
        if (c != null) {
            JSObject o = new JSObject();
            o.put("cmd", c);
            notifyListeners("timerCmd", o, true);
        }
    }

    private String takeCommand(Intent intent) {
        if (intent == null) return null;
        String c = intent.getStringExtra("ss_cmd");
        if (c != null) intent.removeExtra("ss_cmd");
        return c;
    }

    private void ensureChannel(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Study timer", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Shows the study session that is running");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
    }

    private static String fmt(long sec) {
        long h = sec / 3600, m = (sec % 3600) / 60, s = sec % 60;
        return h > 0 ? String.format("%d:%02d:%02d", h, m, s) : String.format("%02d:%02d", m, s);
    }

    private PendingIntent action(Context ctx, int code, String cmd) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (cmd != null) i.putExtra("ss_cmd", cmd);
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @PluginMethod
    public void show(PluginCall call) {
        Context ctx = getContext();
        ensureChannel(ctx);
        String label = call.getString("label", "Study session");
        String pomo = call.getString("pomo", "");
        Double elapsedD = call.getDouble("elapsedSec", 0.0);
        long elapsed = elapsedD == null ? 0 : elapsedD.longValue();
        Boolean runningB = call.getBoolean("running", true);
        boolean running = runningB == null || runningB;
        String color = call.getString("color", "#F4685B");

        int icon = ctx.getResources().getIdentifier("ic_stat_studyspace", "drawable", ctx.getPackageName());
        if (icon == 0) icon = android.R.drawable.ic_lock_idle_alarm;

        Notification.Builder b = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(icon)
                .setContentTitle(label)
                .setContentIntent(action(ctx, 1, null))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        try { b.setColor(Color.parseColor(color)); } catch (Exception ignored) { }

        if (running) {
            b.setWhen(System.currentTimeMillis() - elapsed * 1000L)
             .setShowWhen(true)
             .setUsesChronometer(true)
             .setContentText(pomo == null || pomo.isEmpty() ? "Studying" : pomo);
        } else {
            b.setShowWhen(false)
             .setUsesChronometer(false)
             .setContentText("Paused \u00b7 " + fmt(elapsed));
        }
        b.addAction(new Notification.Action.Builder(Icon.createWithResource(ctx, icon), running ? "Pause" : "Resume", action(ctx, 2, "toggle")).build());
        b.addAction(new Notification.Action.Builder(Icon.createWithResource(ctx, icon), "Stop", action(ctx, 3, "stop")).build());

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(NOTIFICATION_ID, b.build());
        call.resolve();
    }

    @PluginMethod
    public void hide(PluginCall call) {
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(NOTIFICATION_ID);
        call.resolve();
    }

    @PluginMethod
    public void pending(PluginCall call) {
        JSObject o = new JSObject();
        o.put("cmd", pendingCmd);
        pendingCmd = "";
        call.resolve(o);
    }

    @PluginMethod
    public void batteryStatus(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean ignoring = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        boolean exact = true;
        if (Build.VERSION.SDK_INT >= 31) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            exact = am != null && am.canScheduleExactAlarms();
        }
        JSObject o = new JSObject();
        o.put("ignoring", ignoring);
        o.put("exact", exact);
        call.resolve(o);
    }

    private void launch(Intent i) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        String pkg = getContext().getPackageName();
        try {
            launch(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg)));
        } catch (Exception e) {
            try { launch(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
            catch (Exception e2) { launch(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg))); }
        }
        call.resolve();
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        String pkg = getContext().getPackageName();
        try {
            if (Build.VERSION.SDK_INT >= 31) launch(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg)));
        } catch (Exception e) {
            launch(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
        }
        call.resolve();
    }
}
