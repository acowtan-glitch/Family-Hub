package com.familyhub.app;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.regex.Pattern;

// Bank alerts -> pending transactions. Android only runs this after the person turns on
// "Notification access" for Family Hub. It keeps notifications that mention a dollar amount (nothing else),
// on this phone, until the app reads them; the app keeps only the ones from apps the person chose.
public class BankNotifService extends NotificationListenerService {
    static final String PREFS = "fh_bank_notif";
    private static final Pattern MONEY = Pattern.compile("\\$\\s?\\d");

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || getPackageName().equals(sbn.getPackageName())) return;
            Notification n = sbn.getNotification(); if (n == null) return;
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle x = n.extras; if (x == null) return;
            String title = str(x.getCharSequence(Notification.EXTRA_TITLE));
            String text = str(x.getCharSequence(Notification.EXTRA_BIG_TEXT));
            if (text.isEmpty()) text = str(x.getCharSequence(Notification.EXTRA_TEXT));
            if (!MONEY.matcher(title + " " + text).find()) return;
            JSONObject o = new JSONObject();
            o.put("pkg", sbn.getPackageName());
            o.put("app", label(this, sbn.getPackageName()));
            o.put("title", cut(title, 200));
            o.put("text", cut(text, 600));
            o.put("at", sbn.getPostTime());
            add(this, o);
            BankNotifPlugin.live(o);
        } catch (Exception ignored) { }
    }

    private static String str(CharSequence c) { return c == null ? "" : c.toString().trim(); }
    private static String cut(String s, int n) { return s.length() > n ? s.substring(0, n) : s; }

    static String label(Context c, String pkg) {
        try { PackageManager pm = c.getPackageManager(); ApplicationInfo ai = pm.getApplicationInfo(pkg, 0); return pm.getApplicationLabel(ai).toString(); }
        catch (Exception e) { return pkg; }
    }

    static synchronized void add(Context c, JSONObject o) throws Exception {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray a = new JSONArray(p.getString("q", "[]")), out = new JSONArray();
        String sig = o.optString("pkg") + "|" + o.optString("title") + "|" + o.optString("text");
        for (int i = Math.max(0, a.length() - 199); i < a.length(); i++) {
            JSONObject e = a.getJSONObject(i);
            // the same alert re-posted (updated) within 10 minutes counts once
            if ((e.optString("pkg") + "|" + e.optString("title") + "|" + e.optString("text")).equals(sig) && Math.abs(e.optLong("at") - o.optLong("at")) < 600000) return;
            out.put(e);
        }
        out.put(o);
        p.edit().putString("q", out.toString()).apply();
    }

    static synchronized JSONArray take(Context c) throws Exception {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray a = new JSONArray(p.getString("q", "[]"));
        p.edit().putString("q", "[]").apply();
        return a;
    }
}
