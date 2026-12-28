package io.github.cmcomp.app;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(CircleSession.class);
        registerPlugin(CMCompFiles.class);
        super.onCreate(state);
        if (bridge == null) return;
        BrowserInsets.install(getWindow());
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            private boolean pending;

            @Override
            public void handleOnBackPressed() {
                if (pending) return;
                pending = true;
                bridge.getWebView().evaluateJavascript(
                    "window.dispatchEvent(new Event('cmcomp-back', {cancelable:true}))",
                    result -> {
                        pending = false;
                        if (!"true".equals(result) || isFinishing() || isDestroyed()) return;
                        setEnabled(false);
                        try {
                            getOnBackPressedDispatcher().onBackPressed();
                        } finally {
                            setEnabled(true);
                        }
                    });
            }
        });
    }
}
