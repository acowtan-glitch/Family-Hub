package com.familyhub.app;

import android.Manifest;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

// Reads the phone's own calendars (Google, Samsung, Outlook...) so Family Hub can show them. Read-only:
// the app never adds, changes or deletes anything in the phone's calendars.
@CapacitorPlugin(
    name = "PhoneCalendar",
    permissions = { @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR }) }
)
public class PhoneCalendarPlugin extends Plugin {

    private boolean granted() { return getPermissionState("calendar") == PermissionState.GRANTED; }

    @PluginMethod
    public void access(PluginCall call) {
        if (granted() || !call.getBoolean("ask", false)) { answer(call); return; }
        requestPermissionForAlias("calendar", call, "accessCb");
    }

    @PermissionCallback
    private void accessCb(PluginCall call) { answer(call); }

    private void answer(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", granted());
        call.resolve(r);
    }

    @PluginMethod
    public void calendars(PluginCall call) {
        if (!granted()) { call.reject("No calendar permission", "denied"); return; }
        String[] proj = {
            CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME, CalendarContract.Calendars.CALENDAR_COLOR,
            CalendarContract.Calendars.VISIBLE
        };
        JSArray out = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, proj, null, null, null)) {
            while (c != null && c.moveToNext()) {
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("name", c.getString(1));
                o.put("account", c.getString(2));
                o.put("color", String.format("#%06X", 0xFFFFFF & c.getInt(3)));
                o.put("visible", c.getInt(4) == 1);
                out.put(o);
            }
        } catch (Exception e) { call.reject("Could not read calendars: " + e.getMessage()); return; }
        JSObject r = new JSObject();
        r.put("calendars", out);
        call.resolve(r);
    }

    // Every occurrence (repeats expanded by Android) between from and to (ms), for the given calendar ids.
    @PluginMethod
    public void events(PluginCall call) {
        if (!granted()) { call.reject("No calendar permission", "denied"); return; }
        long from = call.getLong("from", System.currentTimeMillis());
        long to = call.getLong("to", from + 90L * 86400000L);
        JSArray ids = call.getArray("ids", new JSArray());
        StringBuilder sel = new StringBuilder();
        try {
            for (int i = 0; i < ids.length(); i++) {
                long id = Long.parseLong(ids.getString(i)); // numbers only, so the query can't be changed
                sel.append(sel.length() == 0 ? "" : ",").append(id);
            }
        } catch (Exception e) { call.reject("Bad calendar id"); return; }
        if (sel.length() == 0) { JSObject r = new JSObject(); r.put("events", new JSArray()); call.resolve(r); return; }
        Uri.Builder b = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(b, from);
        ContentUris.appendId(b, to);
        String[] proj = {
            CalendarContract.Instances.EVENT_ID, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END,
            CalendarContract.Instances.TITLE, CalendarContract.Instances.EVENT_LOCATION, CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.CALENDAR_ID, CalendarContract.Instances.STATUS
        };
        JSArray out = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(b.build(), proj,
                CalendarContract.Instances.CALENDAR_ID + " IN (" + sel + ")", null, CalendarContract.Instances.BEGIN + " ASC")) {
            int n = 0;
            while (c != null && c.moveToNext() && n < 2000) {
                if (c.getInt(7) == CalendarContract.Instances.STATUS_CANCELED) continue;
                JSObject o = new JSObject();
                o.put("id", c.getLong(0) + "-" + c.getLong(1));
                o.put("begin", c.getLong(1));
                o.put("end", c.getLong(2));
                o.put("title", c.getString(3));
                o.put("loc", c.getString(4));
                o.put("allDay", c.getInt(5) == 1);
                o.put("cal", String.valueOf(c.getLong(6)));
                out.put(o);
                n++;
            }
        } catch (Exception e) { call.reject("Could not read events: " + e.getMessage()); return; }
        JSObject r = new JSObject();
        r.put("events", out);
        call.resolve(r);
    }
}
