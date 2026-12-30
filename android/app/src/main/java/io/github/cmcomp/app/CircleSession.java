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
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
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
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** Device-local catalog views. Neither page has access to the Capacitor bridge. */
@CapacitorPlugin(name = "CircleSession")
public class CircleSession extends Plugin {
    private static final String ORIGIN = "https://webcatalog.circle.ms";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, Reader> readers = new HashMap<>();
    private boolean destroyed;
    private String readerSource;
    private SocialBrowser social;

    @Override
    public void load() {
        try (BufferedReader input = new BufferedReader(new InputStreamReader(
                getContext().getAssets().open("public/catalog-reader.js"), java.nio.charset.StandardCharsets.UTF_8))) {
            StringBuilder source = new StringBuilder();
            for (String line; (line = input.readLine()) != null;) source.append(line).append('\n');
            readerSource = source.toString();
        } catch (IOException error) {
            android.util.Log.e("CMComp", "Missing catalog reader", error);
        }
    }

    private boolean localPage() {
        String url = getBridge().getWebView().getUrl();
        if (url == null) return false;
        Uri current = Uri.parse(url);
        Uri local = Uri.parse(getBridge().getLocalUrl());
        return local.getScheme().equals(current.getScheme())
            && local.getAuthority().equals(current.getAuthority());
    }

    @PluginMethod
    public void openSocial(PluginCall call) {
        ui.post(() -> {
            Uri url = Uri.parse(call.getString("url", ""));
            if (destroyed || getActivity() == null || getActivity().isFinishing() || getActivity().isDestroyed()
                    || social != null || !localPage() || !SocialBrowser.isWebLink(url)) {
                call.reject("Cannot open link");
                return;
            }
            try {
                showSocial(url);
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Cannot open link", error);
            }
        });
    }

    void showSocial(Uri url) {
        if (!SocialBrowser.isWebLink(url)) throw new IllegalArgumentException("Invalid web link");
        SocialBrowser dialog = new SocialBrowser(getActivity(), url);
        dialog.setOnDismissListener(ignored -> social = null);
        dialog.show();
        social = dialog;
    }

    static int connectionSeconds(JSObject input) {
        if (input == null) return 55;
        return Math.min(120, Math.max(5, input.optInt("connectionSeconds", 55)));
    }

    private static JSObject status(String value) {
        return new JSObject().put("status", value);
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        Uri local = Uri.parse(getBridge().getLocalUrl());
        if (local.getScheme().equals(url.getScheme()) && local.getAuthority().equals(url.getAuthority())) return null;
        if (!destroyed && social == null && SocialBrowser.isWebLink(url) && localPage()) showSocial(url);
        return true;
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        ui.post(() -> {
            String id = call.getString("requestId");
            String slot = call.getString("slot", "list");
            boolean work = "work".equals(slot) || "detail".equals(slot) || "artwork".equals(slot);
            Reader reader = work || "list".equals(slot) ? readers.get(slot) : null;
            if (!destroyed && localPage() && id != null && reader != null && reader.login == null
                    && reader.pending != null && id.equals(reader.pending.getString("requestId"))) {
                String action = reader.pending.getObject("input").optString("action");
                if (work && !"mapCuts".equals(action) && !"tiles".equals(action)) {
                    call.resolve();
                    return;
                }
                if (work || reader.loading) reader.cancel();
                else reader.finish(status("idle"));
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void run(PluginCall call) {
        ui.post(() -> {
            String slot = call.getString("slot");
            String url = call.getString("url");
            if (destroyed || getActivity() == null || getActivity().isFinishing() || !localPage() || (!"list".equals(slot) && !"work".equals(slot) && !"detail".equals(slot) && !"artwork".equals(slot) && !"companies".equals(slot) && !"chat".equals(slot))
                    || (url != null && !url.startsWith(ORIGIN + "/"))
                    || readerSource == null || call.getObject("input") == null) {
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
        ui.post(() -> {
            destroyed = true;
            if (social != null) social.dismiss();
            for (Reader reader : readers.values()) reader.close();
            readers.clear();
            ui.removeCallbacksAndMessages(null);
        });
    }

    final class Reader extends WebViewClient {
        final String slot;
        final WebView page = new WebView(getActivity());
        PluginCall pending;
        AlertDialog login;
        final Runnable timeout = () -> fail(login != null && login.isShowing()
            ? "官网加载超时，请在目录窗口查看"
            : "官网加载超时，请检查网络后重试");
        boolean loading;
        boolean awaitingStart;
        boolean evaluating;
        boolean closed;
        WebMessagePort port;

        Reader(String name) {
            slot = name;
            page.getSettings().setJavaScriptEnabled(true);
            page.getSettings().setDomStorageEnabled(true);
            page.getSettings().setAllowContentAccess(false);
            page.getSettings().setAllowFileAccess(false);
            page.setWebViewClient(this);
            park();
        }

        // Keep real bounds for getBoundingClientRect and infinite scrolling.
        void park() {
            page.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            if (getActivity() == null) return;
            ViewGroup root = getActivity().findViewById(android.R.id.content);
            root.addView(page, 0, new ViewGroup.LayoutParams(-1, -1));
        }

        void detach() {
            if (page.getParent() instanceof ViewGroup parent) parent.removeView(page);
        }

        void present() {
            if (login != null || getActivity() == null || getActivity().isFinishing()) return;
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
            if (window == null) return;
            window.clearFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM);
            BrowserInsets.install(window);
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
            ui.postDelayed(timeout, connectionSeconds(call.getObject("input")) * 1000L);
            if (url != null) {
                awaitingStart = true;
                loading = true;
                page.loadUrl(url);
            } else if (!loading) evaluate();
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap icon) {
            awaitingStart = false;
            loading = true;
            // Navigation invalidates an in-flight script. Never replay an edit.
            if (evaluating) finish(status("login"));
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            // A reused WebView can finish the previous document after loadUrl
            // but before the new navigation starts, even for the same URL.
            if (closed || awaitingStart) return;
            loading = false;
            if (pending != null && !evaluating) evaluate();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) fail(String.valueOf(error.getDescription()));
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            fail("官网页面已关闭，请重新加载");
            cancel();
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            return !"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme);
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
            // Only the bundled reader runs in the catalog. Deliver arguments
            // and the reply port together after the listener is installed.
            String ticket = java.util.UUID.randomUUID().toString();
            String script = "(()=>{if(location.origin!=='" + ORIGIN + "')return false;"
                + "function receive(event){if(event.data!=='" + ticket + "')return;"
                + "const [port]=event.ports;if(!port)return;removeEventListener('message',receive);"
                + "const input=JSON.parse(" + JSONObject.quote(call.getObject("input").toString()) + ");(async()=>{\n" + readerSource + "\n})().then("
                + "result=>port.postMessage(JSON.stringify({result})),"
                + "e=>port.postMessage(JSON.stringify({error:String(e?.message||e)})));}"
                + "addEventListener('message',receive);return true})()";
            page.evaluateJavascript(script, ok -> {
                if (pending != call) return;
                if (!"true".equals(ok)) {
                    fail("无法读取官网，请确认目录已加载");
                    return;
                }
                WebMessagePort[] channel = page.createWebMessageChannel();
                port = channel[0];
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override
                    public void onMessage(WebMessagePort sender, WebMessage message) {
                        if (pending != call) return;
                        try {
                            JSONObject response = new JSONObject(message.getData());
                            if (response.has("error")) fail(response.getString("error"));
                            else finish(JSObject.fromJSONObject(response.getJSONObject("result")));
                        } catch (JSONException error) {
                            fail("无法读取官网，请确认目录已加载");
                        }
                    }
                });
                page.postWebMessage(new WebMessage(ticket,
                    new WebMessagePort[]{channel[1]}), Uri.parse(ORIGIN));
            });
        }

        PluginCall take() {
            ui.removeCallbacks(timeout);
            if (port != null) {
                port.close();
                port = null;
            }
            PluginCall call = pending;
            pending = null;
            evaluating = false;
            return call;
        }

        void fail(String message) {
            loading = false;
            if (pending != null) take().reject(message);
        }

        void finish(JSObject result) {
            PluginCall call = take();
            if (call == null) return;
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
