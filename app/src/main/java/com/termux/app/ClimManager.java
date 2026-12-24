package com.termux.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.termux.shared.termux.TermuxConstants;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class ClimManager {

    private final Activity activity;
    private FrameLayout climContainer;
    private WebView webView;
    private Button returnToUiBtn;

    private int lastPadLeft = -1;
    private int lastPadTop = -1;
    private int lastPadRight = -1;
    private int lastPadBottom = -1;
    private ViewTreeObserver.OnGlobalLayoutListener globalLayoutListener;

    public ClimManager(Activity activity) {
        this.activity = activity;
    }

    public void attach() {
        setupBackendFiles();
        setupUiOverlay();
    }

    private void setupBackendFiles() {
        try {
            File homeDir = new File(TermuxConstants.TERMUX_HOME_DIR_PATH);
            if (!homeDir.exists()) homeDir.mkdirs();

            File backendDir = new File(homeDir, "clim-backend");
            if (!backendDir.exists()) backendDir.mkdirs();

            copyAssetTextLF("backend/setup.sh", new File(backendDir, "setup.sh"));
            copyAssetTextLF("backend/bridge.js", new File(backendDir, "bridge.js"));

            new File(backendDir, "setup.sh").setExecutable(true, false);

            // 1. Write idempotent auto-start block into ~/.bashrc (no pgrep needed)
            File bashrc = new File(homeDir, ".bashrc");
            String bashrcContent = readTextFile(bashrc);
            if (!bashrcContent.contains("Gemini CLIM Auto-Start v2")) {
                int oldIdx = bashrcContent.indexOf("# Gemini CLIM Auto-Start");
                if (oldIdx != -1) {
                    bashrcContent = bashrcContent.substring(0, oldIdx).trim() + "\n";
                }
                String autoStartCmd = "\n# Gemini CLIM Auto-Start v2\n" +
                        "if [ -f \"$HOME/clim-backend/setup.sh\" ]; then\n" +
                        "  nohup bash \"$HOME/clim-backend/setup.sh\" >> \"$HOME/clim-backend/clim.log\" 2>&1 </dev/null &\n" +
                        "fi\n";
                writeTextFile(bashrc, bashrcContent + autoStartCmd);
            }

            // 2. Ensure login shells (-bash / sh) also load ~/.bashrc
            String profileHook = "\n# Gemini CLIM Profile Hook\n" +
                    "if [ -f \"$HOME/.bashrc\" ]; then\n" +
                    "  . \"$HOME/.bashrc\"\n" +
                    "fi\n";
            ensureHookInFile(new File(homeDir, ".bash_profile"), "Gemini CLIM Profile Hook", profileHook);
            ensureHookInFile(new File(homeDir, ".profile"), "Gemini CLIM Profile Hook", profileHook);

        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void ensureHookInFile(File file, String marker, String hook) throws IOException {
        String existing = readTextFile(file);
        if (!existing.contains(marker)) {
            writeTextFile(file, existing + hook);
        }
    }

    private String readTextFile(File file) throws IOException {
        if (!file.exists()) return "";
        try (InputStream is = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int read;
            while ((read = is.read(buffer)) != -1) {
                bos.write(buffer, 0, read);
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void writeTextFile(File file, String content) throws IOException {
        try (FileOutputStream fos = new FileOutputStream(file, false)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
        }
    }

    private void copyAssetTextLF(String assetPath, File outFile) throws IOException {
        AssetManager assets = activity.getAssets();
        try (InputStream in = assets.open(assetPath);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int read;
            while ((read = in.read(buffer)) != -1) {
                bos.write(buffer, 0, read);
            }
            String text = new String(bos.toByteArray(), StandardCharsets.UTF_8)
                    .replace("\r\n", "\n")
                    .replace("\r", "\n");
            writeTextFile(outFile, text);
        }
    }

    private int getStatusBarHeightFallback() {
        int resId = activity.getResources().getIdentifier("status_bar_height", "dimen", "android");
        return resId > 0 ? activity.getResources().getDimensionPixelSize(resId) : 0;
    }

    private void updateSafeInsets() {
        if (climContainer == null) return;
        View decorView = activity.getWindow() != null ? activity.getWindow().getDecorView() : null;
        if (decorView == null) return;

        int insetLeft = 0;
        int insetTop = 0;
        int insetRight = 0;
        int insetBottom = 0;

        // Read directly from DecorView so TermuxActivityRootView (fitsSystemWindows) cannot swallow insets
        WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(decorView);
        if (rootInsets != null) {
            Insets topAndCutout = rootInsets.getInsets(
                    WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets navAndIme = rootInsets.getInsets(
                    WindowInsetsCompat.Type.navigationBars() | WindowInsetsCompat.Type.ime()
            );
            insetLeft = Math.max(topAndCutout.left, navAndIme.left);
            insetTop = topAndCutout.top;
            insetRight = Math.max(topAndCutout.right, navAndIme.right);
            insetBottom = navAndIme.bottom;
        }

        if (insetTop <= 0) {
            insetTop = getStatusBarHeightFallback();
        }

        int padLeft = insetLeft;
        int padTop = insetTop;
        int padRight = insetRight;
        int padBottom = insetBottom;

        // Measure visible display frame for 100% reliable keyboard + notch adjustment on Xiaomi/Samsung
        if (climContainer.getHeight() > 0 && decorView.getHeight() > 0) {
            int[] containerLoc = new int[2];
            climContainer.getLocationOnScreen(containerLoc);
            int containerTop = containerLoc[1];
            int containerBottom = containerTop + climContainer.getHeight();

            int[] decorLoc = new int[2];
            decorView.getLocationOnScreen(decorLoc);
            int decorBottom = decorLoc[1] + decorView.getHeight();

            // Prevent double top padding if content view already starts below status bar
            padTop = Math.max(0, insetTop - containerTop);

            Rect visibleFrame = new Rect();
            decorView.getWindowVisibleDisplayFrame(visibleFrame);

            int coveredByFrame = Math.max(0, containerBottom - visibleFrame.bottom);
            int alreadyAboveDecorBottom = Math.max(0, decorBottom - containerBottom);
            int coveredByInsets = Math.max(0, insetBottom - alreadyAboveDecorBottom);
            padBottom = Math.max(coveredByFrame, coveredByInsets);
        }

        if (padLeft != lastPadLeft || padTop != lastPadTop || padRight != lastPadRight || padBottom != lastPadBottom) {
            boolean keyboardOpened = lastPadBottom >= 0 && padBottom > lastPadBottom + 100;
            lastPadLeft = padLeft;
            lastPadTop = padTop;
            lastPadRight = padRight;
            lastPadBottom = padBottom;

            climContainer.setPadding(padLeft, padTop, padRight, padBottom);

            if (returnToUiBtn != null && returnToUiBtn.getLayoutParams() instanceof FrameLayout.LayoutParams) {
                FrameLayout.LayoutParams btnParams = (FrameLayout.LayoutParams) returnToUiBtn.getLayoutParams();
                int targetTopMargin = Math.max(padTop + 16, 48);
                if (btnParams.topMargin != targetTopMargin) {
                    btnParams.topMargin = targetTopMargin;
                    returnToUiBtn.setLayoutParams(btnParams);
                }
            }

            if (keyboardOpened && webView != null) {
                webView.post(() -> webView.evaluateJavascript(
                        "window.dispatchEvent(new Event('resize'));", null
                ));
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void setupUiOverlay() {
        ViewGroup root = activity.findViewById(android.R.id.content);
        if (root == null) return;

        if (activity.getWindow() != null) {
            activity.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }

        // 1. Fullscreen container with status bar, notch & keyboard inset handling
        climContainer = new FrameLayout(activity);
        climContainer.setBackgroundColor(Color.parseColor("#06070A"));
        climContainer.setPadding(0, getStatusBarHeightFallback(), 0, 0);

        webView = new WebView(activity);
        webView.setBackgroundColor(Color.parseColor("#06070A"));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());
        AndroidBridge bridge = new AndroidBridge();
        webView.addJavascriptInterface(bridge, "AndroidBridge");
        webView.addJavascriptInterface(bridge, "Android");
        webView.loadUrl("file:///android_asset/ui/index.html");

        climContainer.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        root.addView(climContainer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // 2. Floating button to return from Terminal to CLIM UI
        returnToUiBtn = new Button(activity);
        returnToUiBtn.setText("CLIM UI");
        returnToUiBtn.setAllCaps(false);
        returnToUiBtn.setTextColor(Color.WHITE);
        returnToUiBtn.setPadding(36, 16, 36, 16);

        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor("#2563EB"));
        btnBg.setCornerRadius(48f);
        returnToUiBtn.setBackground(btnBg);

        returnToUiBtn.setVisibility(View.GONE);
        returnToUiBtn.setOnClickListener(v -> showUi());

        FrameLayout.LayoutParams btnParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnParams.gravity = Gravity.TOP | Gravity.END;
        btnParams.setMargins(0, getStatusBarHeightFallback() + 16, 28, 0);
        root.addView(returnToUiBtn, btnParams);

        // Listen for both global layout (keyboard resize) and window insets
        View decorView = activity.getWindow() != null ? activity.getWindow().getDecorView() : null;
        if (decorView != null) {
            globalLayoutListener = this::updateSafeInsets;
            decorView.getViewTreeObserver().addOnGlobalLayoutListener(globalLayoutListener);

            climContainer.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
                @Override
                public void onViewAttachedToWindow(View v) {
                    v.post(ClimManager.this::updateSafeInsets);
                }

                @Override
                public void onViewDetachedFromWindow(View v) {
                    if (decorView.getViewTreeObserver().isAlive() && globalLayoutListener != null) {
                        decorView.getViewTreeObserver().removeOnGlobalLayoutListener(globalLayoutListener);
                    }
                }
            });
        }

        ViewCompat.setOnApplyWindowInsetsListener(climContainer, (v, windowInsets) -> {
            v.post(this::updateSafeInsets);
            return windowInsets;
        });

        climContainer.bringToFront();
        climContainer.post(this::updateSafeInsets);
        webView.requestFocus();
    }

    public void showTerminal() {
        activity.runOnUiThread(() -> {
            if (climContainer != null) climContainer.setVisibility(View.GONE);
            if (returnToUiBtn != null) {
                returnToUiBtn.setVisibility(View.VISIBLE);
                returnToUiBtn.bringToFront();
            }
        });
    }

    public void showUi() {
        activity.runOnUiThread(() -> {
            if (climContainer != null) {
                climContainer.setVisibility(View.VISIBLE);
                climContainer.bringToFront();
                climContainer.post(this::updateSafeInsets);
            }
            if (returnToUiBtn != null) returnToUiBtn.setVisibility(View.GONE);
            if (webView != null) webView.requestFocus();
        });
    }

    public class AndroidBridge {
        @JavascriptInterface
        public void toggleTerminal() {
            showTerminal();
        }

        @JavascriptInterface
        public void openTerminal() {
            showTerminal();
        }

        @JavascriptInterface
        public void showUiFromJs() {
            showUi();
        }
    }
}
