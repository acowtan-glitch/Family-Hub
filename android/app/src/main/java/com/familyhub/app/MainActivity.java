package com.familyhub.app;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PhoneCalendarPlugin.class); // read-only phone calendars (Calendar tab)
        registerPlugin(BankNotifPlugin.class); // bank alerts -> pending transactions (Money)
        registerPlugin(HubWidgetPlugin.class); // home-screen widget (today's plan)
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Android Back: the web app closes an open sheet or returns to Today (window.fhBack);
        // only when it has nothing to close does the app go to the background.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv == null) { moveTaskToBack(true); return; }
                wv.evaluateJavascript("(window.fhBack && window.fhBack()) === true", v -> {
                    if (!"true".equals(v)) moveTaskToBack(true);
                });
            }
        });
        deliverShare(getIntent());
        deliverOpen(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        deliverShare(intent);
        deliverOpen(intent);
    }

    // Share -> Family Hub: hand the shared text (a recipe page link) to the web app, which imports it.
    // The page may still be loading or signing in, so try every half second for up to 20 seconds.
    private void deliverShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null || text.trim().isEmpty()) return;
        intent.removeExtra(Intent.EXTRA_TEXT); // only once, even if the activity is recreated
        if (text.length() > 2000) text = text.substring(0, 2000);
        final String js = "(window.fhShare && window.fhShare(" + JSONObject.quote(text) + ")) === true";
        tryShare(js, 40);
    }

    // familyhub://tab/<name> (shortcuts, widget, routes): open that screen once the web app is ready.
    private void deliverOpen(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return;
        android.net.Uri u = intent.getData();
        if (!"familyhub".equals(u.getScheme()) || !"tab".equals(u.getHost())) return;
        String name = u.getLastPathSegment();
        if (name == null || !name.matches("[a-z]{2,12}")) return;
        intent.setData(null); // only once
        tryShare("(window.fhOpen && window.fhOpen(" + JSONObject.quote(name) + ")) === true", 40);
    }

    private void tryShare(String js, int left) {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) { if (left > 0) handler.postDelayed(() -> tryShare(js, left - 1), 500); return; }
        wv.evaluateJavascript(js, v -> { if (!"true".equals(v) && left > 0) handler.postDelayed(() -> tryShare(js, left - 1), 500); });
    }
}
