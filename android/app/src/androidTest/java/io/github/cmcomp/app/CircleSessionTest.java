package io.github.cmcomp.app;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.PluginHandle;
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
}
