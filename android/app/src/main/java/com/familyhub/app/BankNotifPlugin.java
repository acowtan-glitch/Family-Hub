package com.familyhub.app;

import android.content.ComponentName;
import android.content.Intent;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;

// Lets the web app see whether bank-alert reading is on, open Android's Notification access screen,
// and collect the alerts BankNotifService kept. Live alerts arrive as "alert" events while the app is open.
@CapacitorPlugin(name = "BankNotif")
public class BankNotifPlugin extends Plugin {
    private static BankNotifPlugin me;

    @Override
    public void load() { me = this; }

    static void live(JSONObject o) {
        BankNotifPlugin p = me; if (p == null) return;
        try { p.notifyListeners("alert", JSObject.fromJSONObject(o)); } catch (Exception ignored) { }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("enabled", NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName()));
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i;
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            i.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(getContext(), BankNotifService.class).flattenToString());
        } else i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { getContext().startActivity(i); }
        catch (Exception e) { Intent j = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS); j.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(j); }
        call.resolve();
    }

    @PluginMethod
    public void take(PluginCall call) {
        try {
            JSONArray a = BankNotifService.take(getContext());
            JSObject r = new JSObject(); r.put("alerts", new JSArray(a.toString())); call.resolve(r);
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
}
