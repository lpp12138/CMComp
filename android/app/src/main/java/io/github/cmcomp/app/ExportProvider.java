package io.github.cmcomp.app;

import android.net.Uri;
import androidx.core.content.FileProvider;

// Keep the stream type consistent with ACTION_SEND. Some Android MIME maps
// advertise CSV as text/comma-separated-values to the receiving application.
public final class ExportProvider extends FileProvider {
    @Override
    public String getType(Uri uri) {
        String detected = super.getType(uri);
        String name = uri.getLastPathSegment();
        return name != null && name.endsWith(".csv") ? "text/csv" : detected;
    }
}
