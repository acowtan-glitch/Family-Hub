package com.familyhub.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

// Home-screen widget: today's plan at a glance. Tap the list to open Today, "+" to add something.
public class TodayWidget extends AppWidgetProvider {
    static final String PREFS = "fh_widget";

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { draw(c, m, ids); }

    static PendingIntent open(Context c, String tab, int req) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("familyhub://tab/" + tab), c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void draw(Context c, AppWidgetManager m, int[] ids) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String lines = p.getString("lines", "");
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
            v.setTextViewText(R.id.w_title, p.getString("title", "Family Hub"));
            v.setTextViewText(R.id.w_lines, lines.isEmpty() ? "Open Family Hub to load today's plan." : lines);
            v.setOnClickPendingIntent(R.id.w_root, open(c, "today", 1));
            v.setOnClickPendingIntent(R.id.w_add, open(c, "add", 2));
            m.updateAppWidget(id, v);
        }
    }
}
