package io.github.cmcomp.app;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/** Device-local catalog views. Neither page has access to the Capacitor bridge. */
@CapacitorPlugin(name = "CircleSession")
public class CircleSession extends Plugin {
    private static final String ORIGIN = "https://webcatalog.circle.ms";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, Reader> readers = new HashMap<>();
    private boolean destroyed;
    private SocialBrowser browser;

    @PluginMethod
    public void openSocial(PluginCall call) {
        ui.post(() -> {
            Uri url = Uri.parse(call.getString("url", ""));
            if (destroyed || getActivity().isFinishing() || browser != null
                    || !SocialBrowser.isWebLink(url)) {
                call.reject("Cannot open link");
                return;
            }
            browser = new SocialBrowser(getActivity(), url);
            browser.setOnDismissListener(dialog -> browser = null);
            browser.show();
            call.resolve();
        });
    }

    private static JSObject status(String value) {
        return new JSObject().put("status", value);
    }

    @PluginMethod
    public void run(PluginCall call) {
        ui.post(() -> {
            String slot = call.getString("slot");
            String url = call.getString("url");
            if (destroyed || (!"list".equals(slot) && !"work".equals(slot))
                    || (url != null && !url.startsWith(ORIGIN + "/"))
                    || call.getString("script") == null) {
                call.reject("无法读取官网，请确认目录已加载");
                return;
            }
            Reader reader = readers.get(slot);
            if (reader == null && url == null) {
                call.resolve(new JSObject().put("result", status("idle")));
                return;
            }
            if (reader == null) {
                reader = new Reader(slot);
                readers.put(slot, reader);
            }
            reader.start(call, url);
        });
    }

    @Override
    protected void handleOnDestroy() {
        getActivity().runOnUiThread(() -> {
            destroyed = true;
            if (browser != null) browser.dismiss();
            for (Reader reader : readers.values()) reader.close();
            readers.clear();
            ui.removeCallbacksAndMessages(null);
        });
    }

    private final class Reader extends WebViewClient {
        final String slot;
        final WebView page = new WebView(getActivity());
        final Runnable timeout = () -> fail("官网加载超时，请在目录窗口查看");
        PluginCall pending;
        AlertDialog login;
        boolean loading;
        boolean evaluating;
        boolean closed;

        Reader(String name) {
            slot = name;
            page.getSettings().setJavaScriptEnabled(true);
            page.getSettings().setDomStorageEnabled(true);
            page.setWebViewClient(this);
            park();
        }

        // Keep real bounds for getBoundingClientRect and infinite scrolling.
        void park() {
            page.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            ViewGroup root = getActivity().findViewById(android.R.id.content);
            root.addView(page, 0, new ViewGroup.LayoutParams(-1, -1));
        }

        void detach() {
            if (page.getParent() instanceof ViewGroup parent) parent.removeView(page);
        }

        void present() {
            if (login != null || getActivity().isFinishing()) return;
            detach();
            page.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            login = new AlertDialog.Builder(getActivity())
                .setTitle("Circle.ms")
                .setView(page)
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> cancel())
                .setOnCancelListener(dialog -> cancel())
                .show();
            // AlertDialog inspects native text editors before the HTML form
            // has focus. Undo its IME exclusion after show() installs the view.
            Window window = login.getWindow();
            window.clearFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM);
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            window.setLayout(-1, -1);
            page.requestFocus();
        }

        void cancel() {
            if (readers.remove(slot, this)) close();
        }

        void close() {
            closed = true;
            if (pending != null) finish(status("idle"));
            detach();
            if (login != null) login.dismiss();
            page.stopLoading();
            page.destroy();
        }

        void start(PluginCall call, String url) {
            if (pending != null) {
                call.reject("正在读取网页，请稍后再试");
                return;
            }
            pending = call;
            ui.postDelayed(timeout, 55000);
            if (url != null) {
                loading = true;
                page.loadUrl(url);
            } else if (!loading) evaluate();
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap icon) {
            loading = true;
            // Navigation invalidates an in-flight script. Never replay an edit.
            if (evaluating) finish(status("login"));
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (closed || !url.equals(view.getUrl())) return;
            loading = false;
            if (pending != null && !evaluating) evaluate();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) fail(error.getDescription().toString());
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() == 429 && pending != null)
                finish(status("limited"));
        }

        void evaluate() {
            if (page.getUrl() == null || !page.getUrl().startsWith(ORIGIN + "/")) {
                finish(status("login"));
                return;
            }
            evaluating = true;
            PluginCall call = pending;
            // evaluateJavascript does not await promises. Poll a per-call slot
            // rather than exposing a Java interface to login or catalog pages.
            String key = "window['cmcomp-" + UUID.randomUUID() + "']";
            String script = "(()=>{if(location.origin!=='" + ORIGIN + "')return false;"
                + key + "=null;(async()=>{\n" + call.getString("script") + "\n})().then("
                + "result=>" + key + "={result},e=>" + key + "={error:String(e?.message||e)});"
                + "return true})()";
            page.evaluateJavascript(script, ok -> {
                if (pending != call) return;
                if ("true".equals(ok)) poll(call, key);
                else fail("无法读取官网，请确认目录已加载");
            });
        }

        void poll(PluginCall call, String key) {
            if (pending != call) return;
            page.evaluateJavascript("(()=>{const v=" + key + ";if(v)delete " + key + ";return v})()", raw -> {
                if (pending != call) return;
                if (raw == null || raw.equals("null")) {
                    ui.postDelayed(() -> poll(call, key), 100);
                    return;
                }
                try {
                    JSONObject response = new JSONObject(raw);
                    if (response.has("error")) fail(response.getString("error"));
                    else finish(JSObject.fromJSONObject(response.getJSONObject("result")));
                } catch (JSONException error) {
                    fail("无法读取官网，请确认目录已加载");
                }
            });
        }

        PluginCall take() {
            ui.removeCallbacks(timeout);
            PluginCall call = pending;
            pending = null;
            evaluating = false;
            return call;
        }

        void fail(String message) {
            if (pending != null) take().reject(message);
        }

        void finish(JSObject result) {
            PluginCall call = take();
            String state = result.getString("status");
            if ("login".equals(state) && call.getBoolean("show", false)) present();
            if ("ready".equals(state) && login != null) {
                detach();
                login.dismiss();
                login = null;
                park();
            }
            call.resolve(new JSObject().put("result", result));
        }
    }
}
