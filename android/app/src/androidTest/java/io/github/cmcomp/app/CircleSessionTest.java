package io.github.cmcomp.app;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.assertion.ViewAssertions.doesNotExist;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static androidx.test.espresso.matcher.ViewMatchers.withContentDescription;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class CircleSessionTest {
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
    public void socialPageOpensAndClosesOverCurrentActivity() throws Exception {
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
            onView(withText("example.invalid")).inRoot(isDialog()).check(matches(isDisplayed()));
            onView(withContentDescription(android.R.string.cancel)).inRoot(isDialog()).perform(click());
            onView(withText("example.invalid")).check(doesNotExist());
            scenario.onActivity(activity -> assertTrue(activity.getBridge().getWebView().isShown()));
        }
    }
}
