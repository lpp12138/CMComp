package io.github.cmcomp.app;

import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

/** Keep the dialog controls and the web page above the on-screen keyboard. */
final class BrowserInsets {
    private BrowserInsets() {}

    static void install(Window window) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            resizeLegacy(window);
            return;
        }
        WindowCompat.setDecorFitsSystemWindows(window, false);
        View root = window.findViewById(android.R.id.content);
        int left = root.getPaddingLeft(), top = root.getPaddingTop();
        int right = root.getPaddingRight(), bottom = root.getPaddingBottom();
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets visible = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(left + visible.left, top + visible.top,
                right + visible.right, bottom + visible.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(root);
    }

    // Android 7–10 rely on window resizing for keyboard avoidance.
    @SuppressWarnings("deprecation")
    private static void resizeLegacy(Window window) {
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    }
}
