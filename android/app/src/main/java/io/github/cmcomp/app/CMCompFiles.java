package io.github.cmcomp.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "CMCompFiles")
public class CMCompFiles extends Plugin {
    // The bridge task queue serializes staging, verification and cleanup.
    private ExportFile staged;
    private boolean choosing;

    @Override
    public void load() {
        execute(() -> ExportFile.prune(getContext().getCacheDir()));
        // Bridge.Builder replaces the listeners after loading plugins.
        getBridge().getWebView().post(() -> getBridge().addWebViewListener(new WebViewListener() {
            @Override public void onPageStarted(WebView webView) {
                execute(() -> { if (!choosing) discard(); });
            }
        }));
    }

    @Override protected void handleOnDestroy() {
        execute(this::discard);
    }

    // Never persist private backups or document data in activity saved state.
    @Override protected Bundle saveInstanceState() { return null; }

    private void discard() {
        if (staged != null) staged.remove();
        staged = null;
    }

    private boolean localPage() {
        Uri local = Uri.parse(getBridge().getLocalUrl());
        String url = getBridge().getWebView().getUrl();
        if (url == null) return false;
        Uri current = Uri.parse(url);
        return local.getScheme().equals(current.getScheme()) && local.getAuthority().equals(current.getAuthority());
    }

    private void fromApp(PluginCall call, Runnable task) {
        getActivity().runOnUiThread(() -> {
            if (!localPage()) {
                call.reject("Cannot export from this page");
                return;
            }
            execute(() -> {
                if (choosing) call.reject("A document picker is already open");
                else task.run();
            });
        });
    }

    @PluginMethod
    public void beginExport(PluginCall call) {
        fromApp(call, () -> {
            if (staged != null) {
                call.reject("Another export is in progress");
                return;
            }
            try {
                ExportFile.prune(getContext().getCacheDir());
                staged = new ExportFile(getContext().getCacheDir(), call.getString("name", ""),
                    call.getString("mimeType", ""), call.getInt("size", 0));
                call.resolve(new JSObject().put("id", staged.id));
            } catch (IOException | RuntimeException e) {
                call.reject("Cannot prepare export");
            }
        });
    }

    private boolean owns(PluginCall call) {
        return staged != null && staged.id.equals(call.getString("id"));
    }

    @PluginMethod
    public void appendExport(PluginCall call) {
        fromApp(call, () -> {
            if (!owns(call)) {
                call.reject("Unknown export");
                return;
            }
            try {
                staged.append(call.getInt("offset", -1), call.getString("base64", ""));
                call.resolve();
            } catch (IOException | RuntimeException e) {
                discard();
                call.reject("Cannot append export data");
            }
        });
    }

    @PluginMethod
    public void discardExport(PluginCall call) {
        fromApp(call, () -> {
            if (owns(call)) discard();
            call.resolve();
        });
    }

    @PluginMethod
    public void finishExport(PluginCall call) {
        fromApp(call, () -> {
            String action = call.getString("action", "");
            if (!owns(call) || !staged.complete() || !("share".equals(action) || "save".equals(action))) {
                call.reject("Invalid or incomplete export");
                return;
            }
            present(call, staged.file.getName(), staged.type, "share".equals(action) ? staged : null);
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "");
        String type = call.getString("mimeType", "");
        if (!name.matches("CMComp-personal-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.json") ||
            !"application/json".equals(type) || call.getString("text") == null) {
            call.reject("Invalid backup");
            return;
        }
        fromApp(call, () -> {
            if (staged != null) call.reject("Another export is in progress");
            else present(call, name, type, null);
        });
    }

    private void present(PluginCall call, String name, String type, ExportFile share) {
        choosing = true;
        getActivity().runOnUiThread(() -> {
            try {
                if (!localPage() || getActivity().isFinishing() || getActivity().isDestroyed())
                    throw new IllegalStateException();
                if (share != null) {
                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", share.file);
                    Intent send = new Intent(Intent.ACTION_SEND)
                        .setType(type)
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    send.setClipData(ClipData.newRawUri(name, uri));
                    getActivity().startActivity(Intent.createChooser(send, null));
                    execute(() -> {
                        // ACTION_SEND does not confirm delivery to another application.
                        staged = null;
                        choosing = false;
                        call.resolve(new JSObject().put("status", "presented"));
                    });
                } else {
                    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(type)
                        .putExtra(Intent.EXTRA_TITLE, name);
                    startActivityForResult(call, create, "documentChosen");
                }
            } catch (RuntimeException e) {
                execute(() -> {
                    choosing = false;
                    discard();
                    call.reject("Cannot open system picker");
                });
            }
        });
    }

    @ActivityCallback
    private void documentChosen(PluginCall call, ActivityResult result) {
        execute(() -> {
            if (!choosing) return;
            try {
                if (call == null) return;
                if (result.getResultCode() == Activity.RESULT_CANCELED) {
                    call.resolve(new JSObject().put("status", "cancelled"));
                    return;
                }
                Uri uri = result.getData() == null ? null : result.getData().getData();
                if (result.getResultCode() != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())
                    || (getContext().getPackageName() + ".fileprovider").equals(uri.getAuthority())) {
                    call.reject("Missing document URI");
                    return;
                }
                ContentResolver resolver = getContext().getContentResolver();
                Document document = () -> resolver.openInputStream(uri);
                if (staged == null) {
                    Document.writeVerified(call.getString("text"), resolver.openOutputStream(uri, "wt"), document);
                } else {
                    if (!owns(call) || !staged.complete()) throw new IOException("Missing export");
                    Document.copyVerified(() -> new FileInputStream(staged.file), resolver.openOutputStream(uri, "wt"), document);
                }
                call.resolve(new JSObject().put("status", "saved"));
            } catch (IOException | RuntimeException e) {
                if (call != null) call.reject("Cannot save or verify document");
            } finally {
                choosing = false;
                discard();
            }
        });
    }

    interface Document {
        InputStream read() throws IOException;

        static void writeVerified(String text, OutputStream output, Document document) throws IOException {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            copyVerified(() -> new ByteArrayInputStream(bytes), output, document);
        }

        static void copyVerified(Document source, OutputStream output, Document document) throws IOException {
            if (output == null) throw new IOException("No output stream");
            byte[] buffer = new byte[32768];
            try (OutputStream out = output; InputStream in = source.read()) {
                for (int n; (n = in.read(buffer)) != -1;) out.write(buffer, 0, n);
            }
            try (InputStream in = document.read(); InputStream expected = source.read()) {
                if (in == null) throw new IOException("No input stream");
                byte[] check = new byte[buffer.length];
                for (int n; (n = expected.read(buffer)) != -1;) {
                    for (int offset = 0; offset < n;) {
                        int count = in.read(check, offset, n - offset);
                        if (count <= 0) throw new IOException("Incomplete document");
                        offset += count;
                    }
                    for (int i = 0; i < n; i++) {
                        if (check[i] != buffer[i]) throw new IOException("Document differs");
                    }
                }
                if (in.read() != -1) throw new IOException("Excess data");
            }
        }
    }
}
