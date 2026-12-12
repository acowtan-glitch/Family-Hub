package com.familyhub.app;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// The web app hands the home-screen widget a short plan for today (titles and times only, never money),
// then the widget redraws. Kept in app-private SharedPreferences.
@CapacitorPlugin(name = "HubWidget")
public class HubWidgetPlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        Context c = getContext();
        String title = call.getString("title", "Today");
        JSArray lines = call.getArray("lines", new JSArray());
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Math.min(lines.length(), 5); i++) {
            String l = lines.optString(i, "");
            if (l.length() > 60) l = l.substring(0, 60);
            if (b.length() > 0) b.append('\n');
            b.append(l);
        }
        c.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).edit()
            .putString("title", title).putString("lines", b.toString()).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, TodayWidget.class));
        TodayWidget.draw(c, m, ids);
        call.resolve();
    }
}
