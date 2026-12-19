package io.github.cmcomp.app;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatDialog;
import androidx.appcompat.widget.Toolbar;

/** A separate web view keeps social navigation out of the app and catalog views. */
final class SocialBrowser extends AppCompatDialog {
    private final Uri url;
    private WebView page;

    SocialBrowser(Context context, Uri url) {
        super(context, androidx.appcompat.R.style.Theme_AppCompat_DayNight_Dialog);
        this.url = url;
    }

    static boolean isWebLink(Uri url) {
        return url.getHost() != null && !url.getHost().isEmpty() && url.getUserInfo() == null
            && ("https".equalsIgnoreCase(url.getScheme())
            || "http".equalsIgnoreCase(url.getScheme()));
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        supportRequestWindowFeature(android.view.Window.FEATURE_NO_TITLE);
        Context context = getContext();
        LinearLayout content = new LinearLayout(context);
        content.setOrientation(LinearLayout.VERTICAL);
        Toolbar bar = new Toolbar(context);
        bar.setNavigationIcon(android.R.drawable.ic_menu_close_clear_cancel);
        bar.setNavigationContentDescription(android.R.string.cancel);
        bar.setNavigationOnClickListener(v -> dismiss());
        bar.setTitle(url.getHost());
        content.addView(bar, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        ProgressBar progress = new ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal);
        content.addView(progress, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);

        page = new WebView(context);
        page.getSettings().setAllowFileAccess(false);
        page.getSettings().setAllowContentAccess(false);
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.getSettings().setBuiltInZoomControls(true);
        page.getSettings().setDisplayZoomControls(false);
        page.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isWebLink(request.getUrl());
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String currentUrl, boolean reload) {
                if (currentUrl != null) bar.setTitle(Uri.parse(currentUrl).getHost());
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value == 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });
        content.addView(page, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(content);
        getWindow().setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT);
        BrowserInsets.install(getWindow());
        getOnBackPressedDispatcher().addCallback(new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (page.canGoBack()) page.goBack();
                else dismiss();
            }
        });
        page.loadUrl(url.toString());
    }

    @Override
    public void dismiss() {
        super.dismiss();
        if (page != null) {
            ((LinearLayout) page.getParent()).removeView(page);
            page.destroy();
            page = null;
        }
    }
}
