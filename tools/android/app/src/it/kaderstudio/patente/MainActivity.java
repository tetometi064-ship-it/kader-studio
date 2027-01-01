package it.kaderstudio.patente;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Patente IT: the live web app, served from assets under its own public origin.
 *
 * Every request to https://tetometi064-ship-it.github.io/kader-studio/patente/ is answered
 * from assets/web/, so the app runs with no network at all and keeps the exact origin the
 * licence Worker's CORS allowlist expects. The only real network traffic is the licence
 * Worker itself (trial, activate, checkin).
 */
public class MainActivity extends Activity {

    private static final String SITE = "https://tetometi064-ship-it.github.io/kader-studio/patente/";
    private static final String ORIGIN = "https://tetometi064-ship-it.github.io/kader-studio/patente";
    private static final int FILE_CHOOSER = 1001;

    private WebView web;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0A1020);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.setWebViewClient(new SiteClient());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener(new Downloads());
        web.addJavascriptInterface(new Bridge(), "PitNative");

        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        if (state == null) {
            web.loadUrl(SITE);
        } else {
            web.restoreState(state);
        }
    }

    /* ---------------- assets instead of the network ---------------- */

    private class SiteClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (u == null) return null;
            if (!"GET".equalsIgnoreCase(req.getMethod())) return null;
            String url = u.toString();
            if (!url.startsWith(ORIGIN)) return null;

            String path = url.substring(ORIGIN.length());
            int cut = path.indexOf('?');
            if (cut >= 0) path = path.substring(0, cut);
            cut = path.indexOf('#');
            if (cut >= 0) path = path.substring(0, cut);
            while (path.startsWith("/")) path = path.substring(1);
            if (path.isEmpty()) path = "index.html";

            /* the service worker is for the website: inside the app the bundle is already local,
               and a stale worker cache would shadow the packaged build */
            if (path.equals("sw.js")) return text(404, "not in app", "text/plain");

            if (path.equals("index.html")) {
                /* the app decides whether to offer the install prompt by reading window.PIT_NATIVE;
                   a user-agent check is a heuristic, this flag is a fact, so set it before any
                   app script runs rather than racing the page with evaluateJavascript */
                try {
                    String html = new String(readAll(getAssets().open("web/index.html")), "UTF-8");
                    /* guard on our own marker, not on "PIT_NATIVE": the app's isInstalled()
                       already mentions window.PIT_NATIVE, so a looser check would skip the injection */
                    if (html.indexOf("/*pit-native*/") < 0) {
                        int head = html.indexOf("<head>");
                        if (head >= 0) {
                            html = html.substring(0, head + 6)
                                 + "\n<script>/*pit-native*/window.PIT_NATIVE=true;</script>"
                                 + html.substring(head + 6);
                        }
                    }
                    return new WebResourceResponse("text/html", "utf-8",
                            new ByteArrayInputStream(html.getBytes("UTF-8")));
                } catch (IOException e) {
                    /* fall through to the plain asset below */
                }
            }
            try {
                InputStream in = getAssets().open("web/" + path);
                return new WebResourceResponse(mimeOf(path), charsetOf(path), in);
            } catch (IOException e) {
                return text(404, "not bundled: " + path, "text/plain");
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (u == null) return false;
            if (u.toString().startsWith(ORIGIN)) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (Exception ignored) {
            }
            return true;
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            try { in.close(); } catch (IOException ignored) { }
        }
    }

    private static WebResourceResponse text(int code, String body, String mime) {
        byte[] b = body.getBytes();
        WebResourceResponse r = new WebResourceResponse(mime, "utf-8", new ByteArrayInputStream(b));
        r.setStatusCodeAndReasonPhrase(code, code == 404 ? "Not Found" : "OK");
        return r;
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".m4a")) return "audio/mp4";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private static String charsetOf(String path) {
        String m = mimeOf(path);
        if (m.startsWith("text/") || m.equals("application/json") || m.equals("application/javascript")) {
            return "utf-8";
        }
        return null;
    }

    /* ---------------- file chooser (progress restore) ---------------- */

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb,
                                         FileChooserParams params) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
            }
            filePathCallback = cb;
            try {
                startActivityForResult(params.createIntent(), FILE_CHOOSER);
                return true;
            } catch (Exception e) {
                filePathCallback = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] out = null;
                if (result == RESULT_OK && data != null) {
                    if (data.getData() != null) {
                        out = new Uri[]{data.getData()};
                    } else if (data.getClipData() != null) {
                        int n = data.getClipData().getItemCount();
                        out = new Uri[n];
                        for (int i = 0; i < n; i++) {
                            out[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    }
                }
                filePathCallback.onReceiveValue(out);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(request, result, data);
    }

    /* ---------------- backup file download ---------------- */

    private class Downloads implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String ua, String disposition, String mime, long len) {
            if (url != null && (url.startsWith("blob:") || url.startsWith("data:"))) {
                String name = "patente-B-progress.json";
                if (disposition != null) {
                    int i = disposition.indexOf("filename=");
                    if (i >= 0) {
                        String n = disposition.substring(i + 9).replace("\"", "").trim();
                        if (n.length() > 0) name = n;
                    }
                }
                final String js = "(function(){var u=" + quote(url) + ";"
                        + "fetch(u).then(function(r){return r.blob()}).then(function(b){"
                        + "var f=new FileReader();f.onload=function(){var s=String(f.result);"
                        + "var i=s.indexOf(',');"
                        + "PitNative.save(s.slice(i+1)," + quote(name) + ",b.type||'application/octet-stream')};"
                        + "f.readAsDataURL(b)}).catch(function(){})})()";
                web.evaluateJavascript(js, null);
                return;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
            }
        }
    }

    private static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\');
            if (c >= 32) b.append(c);
        }
        return b.append('"').toString();
    }

    public class Bridge {
        @JavascriptInterface
        public void save(String base64, String name, String mime) {
            String where;
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) throw new IOException("no media row");
                    OutputStream os = getContentResolver().openOutputStream(uri);
                    if (os == null) throw new IOException("no stream");
                    os.write(bytes);
                    os.close();
                    where = "Downloads/" + name;
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) dir = getFilesDir();
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, name);
                    FileOutputStream fo = new FileOutputStream(f);
                    fo.write(bytes);
                    fo.close();
                    where = f.getAbsolutePath();
                }
            } catch (Exception e) {
                where = null;
            }
            final String msg = where == null ? "مش قادر أحفظ الملف" : "تم الحفظ: " + where;
            runOnUiThread(new Runnable() {
                public void run() {
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    /* ---------------- lifecycle ---------------- */

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.setWebChromeClient(null);
            web.destroy();
        }
        super.onDestroy();
    }
}
