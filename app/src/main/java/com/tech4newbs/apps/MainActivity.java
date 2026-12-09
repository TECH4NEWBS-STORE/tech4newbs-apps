// SPDX-License-Identifier: GPL-3.0-or-later
package com.tech4newbs.apps;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The whole Android side of TECH4NEWBS Apps.
 *
 * What it does: shows the bundled web UI (assets/www) in a WebView and, when you tap a button,
 * hands a link to Obtainium or to your browser.
 *
 * What it does not do: it has no INTERNET permission, so it cannot send or fetch anything. It
 * downloads no APKs. The page can only ask for an app id that exists in assets/apps.json or
 * for one of a handful of fixed links; it can never make this app open an address of its own.
 */
public final class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/www/index.html";
    private static final int BACKGROUND = 0xFF070A1F;

    /** F-Droid clients that open market://details links: the full app and F-Droid Basic. */
    private static final String[] FDROID_CLIENTS = {"org.fdroid.fdroid", "org.fdroid.basic"};
    private static final Pattern FDROID_PAGE =
            Pattern.compile("^https://f-droid\\.org/packages/([A-Za-z0-9_.]+)/$");

    /** The page may only load its own files. Mirrors the CSP in index.html. */
    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self'; "
            + "font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; "
            + "form-action 'none'; frame-ancestors 'none'";

    /** Links the page can ask for by key. Anything else in here comes from apps.json "meta". */
    private final Map<String, String> fixedLinks = new HashMap<String, String>();

    /** One entry per app in apps.json, keyed by its id. */
    private final Map<String, Entry> entries = new HashMap<String, Entry>();

    /** App ids per category, in list order, for "add all to Obtainium". Key "all" holds every app. */
    private final Map<String, List<String>> groups = new LinkedHashMap<String, List<String>>();

    private String dataJson = "{\"schema\":1,\"categories\":[]}";
    private String selfLink = null;
    private WebView web;

    private static final class Entry {
        String sourceUrl = "";
        String website = "";
        String obtainiumLink = null;
        String fdroidPackage = null;
        String download = null;
        /** This app as one entry of an Obtainium import, or null if it can't be imported. */
        JSONObject importConfig = null;
    }

    // ------------------------------------------------------------------ lifecycle

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Always the newest stable 64-bit Obtainium, the right build for GrapheneOS phones.
        fixedLinks.put("obtainium",
                "https://github.com/ImranR98/Obtainium/releases/latest/download/app-arm64-v8a-release.apk");
        fixedLinks.put("appverifier", "https://github.com/soupslurpr/AppVerifier/releases/latest");
        fixedLinks.put("channel", "https://www.youtube.com/@tech4newbs");
        fixedLinks.put("site", "https://tech4newbs.com");
        loadData();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);

        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);          // needed for the UI; only our own files can run
        s.setDomStorageEnabled(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);

        web.setWebViewClient(new AssetClient());
        web.addJavascriptInterface(new Bridge(), "Android");
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        // Android 15+ draws apps edge to edge; keep the page clear of the system bars.
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @SuppressWarnings("deprecation")
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                            insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
                    return insets.consumeSystemWindowInsets();
                }
            });
        }

        web.loadUrl(START_URL);
    }

    @Override
    public void onBackPressed() {
        // Let the page close its sheet or go back to the list first.
        web.evaluateJavascript("window.T4N ? window.T4N.back() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) {
                    MainActivity.super.onBackPressed();
                }
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            ViewGroup parent = (ViewGroup) web.getParent();
            if (parent != null) {
                parent.removeView(web);
            }
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    // ------------------------------------------------------------------ data

    private void loadData() {
        try {
            dataJson = readAsset("apps.json");
            JSONObject root = new JSONObject(dataJson);

            JSONObject meta = root.optJSONObject("meta");
            if (meta != null) {
                String repo = meta.optString("repo", "");
                if (repo.startsWith("https://") && !repo.contains("YOUR-GITHUB-USERNAME")) {
                    fixedLinks.put("repo", repo);
                    selfLink = "obtainium://add/" + repo;
                }
                // Deals and guides that apps.json links to by key (meta.links). They can add
                // keys but never replace the built-in ones above.
                JSONObject links = meta.optJSONObject("links");
                if (links != null) {
                    JSONArray keys = links.names();
                    for (int i = 0; keys != null && i < keys.length(); i++) {
                        String key = keys.getString(i);
                        String url = links.optString(key, "");
                        if (url.startsWith("https://")) {
                            fixedLinks.putIfAbsent(key, url);
                        }
                    }
                }
            }

            List<String> all = new ArrayList<String>();
            groups.put("all", all);
            JSONArray categories = root.getJSONArray("categories");
            for (int i = 0; i < categories.length(); i++) {
                JSONObject category = categories.getJSONObject(i);
                List<String> group = new ArrayList<String>();
                JSONArray apps = category.getJSONArray("apps");
                for (int j = 0; j < apps.length(); j++) {
                    JSONObject app = apps.getJSONObject(j);
                    Entry e = toEntry(app);
                    entries.put(app.getString("id"), e);
                    if (e.importConfig != null) {
                        group.add(app.getString("id"));
                        all.add(app.getString("id"));
                    }
                }
                groups.put(category.getString("id"), group);
            }
        } catch (IOException e) {
            entries.clear();
            groups.clear();
        } catch (JSONException e) {
            entries.clear();
            groups.clear();
        }
    }

    /**
     * Builds the Obtainium link for one app.
     *
     * Plain apps:    obtainium://add/{source url}   (Obtainium opens its Add App page pre-filled)
     * Special cases: obtainium://app/{url-encoded app config JSON}  (adds the app with settings)
     * Settings such as NextDNS have source type "website" and get no Obtainium link.
     */
    private static Entry toEntry(JSONObject app) throws JSONException {
        Entry e = new Entry();
        JSONObject source = app.optJSONObject("source");
        if (source != null) {
            e.sourceUrl = source.optString("url", "");
        }
        e.website = app.optString("website", "");

        String download = app.optString("download", "");
        if (download.startsWith("https://")) {
            e.download = download;
        }

        Matcher fdroid = FDROID_PAGE.matcher(app.optString("fdroid", ""));
        if (fdroid.matches()) {
            e.fdroidPackage = fdroid.group(1);
        }

        JSONObject config = app.optJSONObject("obtainium");
        if (config != null) {
            JSONObject copy = new JSONObject(config.toString());
            JSONObject settings = copy.optJSONObject("additionalSettings");
            if (settings != null) {
                // Obtainium stores additionalSettings as a JSON string inside the JSON.
                copy.put("additionalSettings", settings.toString());
            }
            e.obtainiumLink = "obtainium://app/" + Uri.encode(copy.toString());
            e.importConfig = copy;
        } else if (source != null && !"website".equals(source.optString("type"))
                && e.sourceUrl.startsWith("https://")) {
            e.obtainiumLink = "obtainium://add/" + e.sourceUrl;
            String pkg = app.optString("package", "");
            if (!pkg.isEmpty()) {
                // The smallest app entry Obtainium imports; it fills in its usual defaults.
                JSONObject c = new JSONObject();
                c.put("id", pkg);
                c.put("url", e.sourceUrl);
                c.put("author", "github".equals(source.optString("type"))
                        ? Uri.parse(e.sourceUrl).getPathSegments().get(0) : "F-Droid");
                c.put("name", app.optString("name", pkg));
                c.put("additionalSettings", "{}");
                e.importConfig = c;
            }
        }
        return e;
    }

    private String readAsset(String path) throws IOException {
        InputStream in = getAssets().open(path);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    // ------------------------------------------------------------------ serving the UI

    /**
     * Serves assets/www at https://appassets.androidplatform.net/www/ and refuses everything else.
     * The page never touches the network: there is no INTERNET permission and any other
     * address is answered with 403 here.
     */
    private final class AssetClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost())
                    || !"GET".equals(request.getMethod())) {
                return reply(403, "Forbidden", "text/plain", null);
            }
            if (path == null || !path.startsWith("/www/") || path.contains("..")) {
                return reply(404, "Not Found", "text/plain", null);
            }
            try {
                InputStream in = getAssets().open(path.substring(1));
                return reply(200, "OK", mimeFor(path), in);
            } catch (IOException e) {
                return reply(404, "Not Found", "text/plain", null);
            }
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return true; // the page never navigates anywhere; every link goes through the bridge
        }
    }

    private static WebResourceResponse reply(int status, String reason, String mime, InputStream body) {
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Content-Security-Policy", CSP);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        String encoding = mime.startsWith("text/") || mime.equals("application/json") ? "utf-8" : null;
        if (body == null) {
            body = new ByteArrayInputStream(new byte[0]);
        }
        return new WebResourceResponse(mime, encoding, status, reason, headers, body);
    }

    private static String mimeFor(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".otf")) return "font/otf";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    // ------------------------------------------------------------------ what the page may ask for

    private final class Bridge {

        @JavascriptInterface
        public String getData() {
            return dataJson;
        }

        @JavascriptInterface
        public String versionName() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "unknown";
            }
        }

        @JavascriptInterface
        public boolean obtainiumInstalled() {
            return canOpen(new Intent(Intent.ACTION_VIEW, Uri.parse("obtainium://add/")));
        }

        /** Opens the app's Obtainium link. Returns false if Obtainium isn't installed. */
        @JavascriptInterface
        public boolean openObtainium(String id) {
            Entry e = entries.get(id);
            return e != null && e.obtainiumLink != null && openIfPossible(e.obtainiumLink);
        }

        /**
         * Adds every app in a category ("all" for the whole list) to Obtainium in one go, as a
         * single obtainium://apps/ import. Obtainium asks before importing; nothing is installed
         * until you choose to.
         */
        @JavascriptInterface
        public boolean openManyInObtainium(String categoryId) {
            List<String> ids = groups.get(categoryId);
            if (ids == null || ids.isEmpty()) {
                return false;
            }
            JSONArray list = new JSONArray();
            for (String id : ids) {
                list.put(entries.get(id).importConfig);
            }
            return openIfPossible("obtainium://apps/" + Uri.encode(list.toString()));
        }

        /** Adds this app itself to Obtainium, so list updates arrive like any other update. */
        @JavascriptInterface
        public boolean openSelf() {
            return selfLink != null && openIfPossible(selfLink);
        }

        /** Downloads the app's latest stable APK directly, for apps that list a download link. */
        @JavascriptInterface
        public boolean openDownload(String id) {
            Entry e = entries.get(id);
            if (e == null || e.download == null) {
                return false;
            }
            openHttps(e.download);
            return true;
        }

        /**
         * Opens the app's page in the F-Droid app, for people who prefer to install from there.
         * Returns false when no F-Droid app is installed; then f-droid.org opens in the browser.
         */
        @JavascriptInterface
        public boolean openFdroid(String id) {
            Entry e = entries.get(id);
            if (e == null || e.fdroidPackage == null) {
                return false;
            }
            for (String client : FDROID_CLIENTS) {
                Intent intent = new Intent(Intent.ACTION_VIEW,
                        Uri.parse("market://details?id=" + e.fdroidPackage)).setPackage(client);
                if (canOpen(intent)) {
                    launch(intent);
                    return true;
                }
            }
            openHttps("https://f-droid.org/packages/" + e.fdroidPackage + "/");
            return false;
        }

        /** kind is "obtainium" (the obtainium:// link) or "source" (the plain source address). */
        @JavascriptInterface
        public boolean copyLink(String id, String kind) {
            Entry e = entries.get(id);
            if (e == null) {
                return false;
            }
            String text = "obtainium".equals(kind) ? e.obtainiumLink : e.sourceUrl;
            return text != null && !text.isEmpty() && copy(text);
        }

        /** Only used for text this page itself displays (certificate fingerprints). */
        @JavascriptInterface
        public boolean copyText(String text) {
            return text != null && text.length() <= 200 && copy(text);
        }

        @JavascriptInterface
        public void openSource(String id) {
            Entry e = entries.get(id);
            if (e != null) {
                openHttps(e.sourceUrl);
            }
        }

        @JavascriptInterface
        public void openWebsite(String id) {
            Entry e = entries.get(id);
            if (e != null) {
                openHttps(e.website);
            }
        }

        @JavascriptInterface
        public void openFixed(String key) {
            openHttps(fixedLinks.get(key));
        }
    }

    // ------------------------------------------------------------------ helpers

    private boolean canOpen(Intent intent) {
        return intent.resolveActivity(getPackageManager()) != null;
    }

    private boolean openIfPossible(String link) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(link));
        if (!canOpen(intent)) {
            return false;
        }
        launch(intent);
        return true;
    }

    private void openHttps(String url) {
        if (url != null && url.startsWith("https://")) {
            launch(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        }
    }

    private void launch(final Intent intent) {
        // Open the other app (Obtainium, F-Droid, the browser) as itself, in its own task,
        // not stacked inside this one. Obtainium in particular can't install properly when
        // it runs inside another app's task.
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(intent);
                } catch (RuntimeException ignored) {
                    // no handler or blocked by the system; nothing sensible to do
                }
            }
        });
    }

    private boolean copy(final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("TECH4NEWBS Apps", text));
                }
            }
        });
        return true;
    }
}
