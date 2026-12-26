package io.github.cmcomp.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "CMCompFiles")
public class CMCompFiles extends Plugin {
    private boolean choosing;

    // A backup can exceed Android's saved-state limit and contains private data.
    @Override
    protected Bundle saveInstanceState() { return null; }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "");
        String type = call.getString("mimeType", "");
        if (name.isEmpty() || type.isEmpty() || call.getString("text") == null) {
            call.reject("Missing document data");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (choosing) {
                call.reject("A document picker is already open");
                return;
            }
            try {
                Uri local = Uri.parse(getBridge().getLocalUrl());
                Uri current = Uri.parse(getBridge().getWebView().getUrl());
                if (!local.getScheme().equals(current.getScheme()) || !local.getAuthority().equals(current.getAuthority())) {
                    call.reject("Cannot export from this page");
                    return;
                }
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type)
                    .putExtra(Intent.EXTRA_TITLE, name);
                choosing = true;
                startActivityForResult(call, create, "documentChosen");
            } catch (RuntimeException e) {
                choosing = false;
                call.reject("Cannot open document picker");
            }
        });
    }

    @ActivityCallback
    private void documentChosen(PluginCall call, ActivityResult result) {
        choosing = false;
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            call.resolve(new JSObject().put("status", "cancelled"));
            return;
        }
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            call.reject("Missing document URI");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        execute(() -> {
            try {
                Document.writeVerified(call.getString("text"), resolver.openOutputStream(uri, "wt"),
                    () -> resolver.openInputStream(uri));
                call.resolve(new JSObject().put("status", "saved"));
            } catch (IOException | RuntimeException e) {
                call.reject("Cannot save or verify document");
            }
        });
    }

    interface Document {
        InputStream read() throws IOException;

        static void writeVerified(String text, OutputStream output, Document document) throws IOException {
            if (output == null) throw new IOException("No output stream");
            byte[] expected;
            try (OutputStream out = output) {
                expected = text.getBytes(StandardCharsets.UTF_8);
                out.write(expected);
            }
            try (InputStream in = document.read()) {
                if (in == null) throw new IOException("No input stream");
                byte[] buffer = new byte[8192];
                int offset = 0;
                for (int n; (n = in.read(buffer)) != -1;) {
                    for (int i = 0; i < n; i++) {
                        if (offset >= expected.length || buffer[i] != expected[offset++]) {
                            throw new IOException("Document differs");
                        }
                    }
                }
                if (offset != expected.length) throw new IOException("Incomplete document");
            }
        }
    }
}
