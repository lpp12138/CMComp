package io.github.cmcomp.app;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.assertion.ViewAssertions.doesNotExist;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static androidx.test.espresso.matcher.ViewMatchers.withContentDescription;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import android.app.Activity;
import android.app.Dialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.SdkSuppress;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class CircleSessionTest {
    @Test
    @SdkSuppress(minSdkVersion = 30)
    public void keyboardInsetsReplaceSystemBarPaddingAndRestoreItOnClose() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                Dialog dialog = new Dialog(activity);
                dialog.setContentView(new View(activity));
                dialog.show();
                try {
                    View root = dialog.findViewById(android.R.id.content);
                    root.setPadding(1, 2, 3, 4);
                    BrowserInsets.install(dialog.getWindow());
                    WindowInsetsCompat bars = new WindowInsetsCompat.Builder()
                        .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 20, 0, 40))
                        .build();
                    WindowInsetsCompat keyboard = new WindowInsetsCompat.Builder(bars)
                        .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, 280))
                        .build();
                    ViewCompat.dispatchApplyWindowInsets(root, bars);
                    assertEquals(44, root.getPaddingBottom());
                    ViewCompat.dispatchApplyWindowInsets(root, keyboard);
                    assertEquals(284, root.getPaddingBottom());
                    ViewCompat.dispatchApplyWindowInsets(root, bars);
                    assertEquals(44, root.getPaddingBottom());
                    assertEquals(22, root.getPaddingTop());
                } finally {
                    dialog.dismiss();
                }
            });
        }
    }

    @Test
    @SdkSuppress(minSdkVersion = 30)
    public void activityReservesKeyboardHeightOnlyOnce() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                View decor = activity.getWindow().getDecorView();
                View content = activity.findViewById(android.R.id.content);
                WindowInsetsCompat bars = new WindowInsetsCompat.Builder()
                    .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 20, 0, 40))
                    .build();
                WindowInsetsCompat keyboard = new WindowInsetsCompat.Builder(bars)
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, 280))
                    .setVisible(WindowInsetsCompat.Type.ime(), true)
                    .build();
                // Capacitor SystemBars and BrowserInsets must not both pad the WebView.
                ViewCompat.dispatchApplyWindowInsets(decor, keyboard);
                assertEquals(280, decor.getPaddingBottom() + content.getPaddingBottom());
                ViewCompat.dispatchApplyWindowInsets(decor, bars);
                assertEquals(40, decor.getPaddingBottom() + content.getPaddingBottom());
                assertEquals(20, decor.getPaddingTop() + content.getPaddingTop());
            });
        }
    }

    @Test
    public void connectionTimeoutDefaultsAndBounds() {
        assertEquals(55, CircleSession.connectionSeconds(null));
        JSObject input = new JSObject();
        assertEquals(55, CircleSession.connectionSeconds(input));
        assertEquals(90, CircleSession.connectionSeconds(input.put("connectionSeconds", 90)));
        assertEquals(5, CircleSession.connectionSeconds(input.put("connectionSeconds", 1)));
        assertEquals(120, CircleSession.connectionSeconds(input.put("connectionSeconds", 121)));
    }

    @Test
    public void previousPageFinishCannotStartTheNextCatalogRead() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                CircleSession session = (CircleSession) activity.getBridge()
                    .getPlugin("CircleSession").getInstance();
                CircleSession.Reader reader = session.new Reader("list");
                AtomicReference<JSObject> result = new AtomicReference<>();
                JSObject options = new JSObject().put("slot", "list")
                    .put("input", new JSObject().put("action", "resume"));
                PluginCall call = new PluginCall(null, "CircleSession", "-1", "run", options) {
                    @Override public void resolve(JSObject data) { result.set(data); }
                };
                try {
                    // Replay the WebView callback order observed when switching days.
                    reader.start(call, "about:blank");
                    reader.onPageFinished(reader.page, "about:blank");
                    assertTrue(reader.loading);
                    assertFalse(reader.evaluating);
                    reader.onPageStarted(reader.page, "about:blank", null);
                    assertNull(result.get());
                    reader.onPageFinished(reader.page, "about:blank");
                    assertFalse(reader.loading);
                    assertNotNull(result.get());
                } finally {
                    reader.close();
                }
            });
        }
    }

    @Test
    public void activityRegistersNativeCatalog() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                PluginHandle plugin = activity.getBridge().getPlugin("CircleSession");
                assertNotNull(plugin);
                assertTrue(plugin.getInstance() instanceof CircleSession);
            });
        }
    }

    @Test
    public void onlyWebLinksCanOpen() {
        assertTrue(SocialBrowser.isWebLink(Uri.parse("https://example.invalid/profile")));
        for (String invalid : new String[]{"intent://example.invalid", "file:///tmp/photo",
                "javascript:alert(1)", "https://user@host", "https:///profile"}) {
            assertFalse(SocialBrowser.isWebLink(Uri.parse(invalid)));
        }
    }

    @Test
    public void readerStaysInsideApp() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                CircleSession session = (CircleSession) activity.getBridge()
                    .getPlugin("CircleSession").getInstance();
                session.showSocial(Uri.parse("https://example.invalid/profile"));
            });
            assertDialogAndClose();
            scenario.onActivity(activity -> assertTrue(activity.getBridge().getWebView().isShown()));
        }
    }

    private void assertDialogAndClose() {
        onView(withText("example.invalid")).inRoot(isDialog()).check(matches(isDisplayed()));
        // Trigger the toolbar action on the UI thread. Coordinate-based taps
        // can hit the WebView while the system is animating the dialog.
        onView(withContentDescription(android.R.string.cancel)).inRoot(isDialog())
            .check((button, error) -> {
                if (error != null) throw error;
                assertTrue(button.isShown());
                assertTrue(button.performClick());
            });
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
        onView(withText("example.invalid")).check(doesNotExist());
    }

    @Test
    @SdkSuppress(minSdkVersion = 26)
    public void socialPageOpensOverCurrentActivity() throws Exception {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        AtomicReference<Intent> launched = new AtomicReference<>();
        Instrumentation.ActivityMonitor monitor = new Instrumentation.ActivityMonitor() {
            @Override public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                if (!Intent.ACTION_VIEW.equals(intent.getAction())) return null;
                launched.set(intent);
                return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null);
            }
        };
        instrumentation.addMonitor(monitor);
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            CountDownLatch opened = new CountDownLatch(1);
            scenario.onActivity(activity -> {
                CircleSession session = (CircleSession) activity.getBridge()
                    .getPlugin("CircleSession").getInstance();
                JSObject data = new JSObject().put("url", "https://example.invalid/profile");
                session.openSocial(new PluginCall(null, "CircleSession", "-1", "openSocial", data) {
                    @Override public void resolve() { opened.countDown(); }
                });
            });
            assertTrue(opened.await(10, TimeUnit.SECONDS));
            assertNull(launched.get());
            assertDialogAndClose();
            scenario.onActivity(activity -> assertTrue(activity.getBridge().getWebView().isShown()));
        } finally {
            instrumentation.removeMonitor(monitor);
        }
    }
}
