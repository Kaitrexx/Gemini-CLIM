package com.termux.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.provider.MediaStore;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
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
import java.util.Map;

public class ClimManager {

    private static final int REQ_STORAGE_PERMISSION = 4102;

    private final Activity activity;
    private FrameLayout climContainer;
    private WebView webView;

    private int lastPadLeft = -1;
    private int lastPadTop = -1;
    private int lastPadRight = -1;
    private int lastPadBottom = -1;
    private boolean storagePromptedThisSession = false;
    private boolean webPageReady = false;
    private String pendingShortcutAction = null;
    private ViewTreeObserver.OnGlobalLayoutListener globalLayoutListener;

    public ClimManager(Activity activity) {
        this.activity = activity;
    }

    public void attach() {
        setupBackendFiles();
        setupUiOverlay();
        handleIntent(activity.getIntent());
        if (climContainer != null) {
            climContainer.postDelayed(this::requestStoragePermissionIfNeeded, 700);
        }
    }

    public void handleIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("clim_shortcut_action");
        if (action == null || action.trim().isEmpty()) return;
        intent.removeExtra("clim_shortcut_action");
        pendingShortcutAction = action.trim();
        dispatchPendingShortcut();
    }

    private void dispatchPendingShortcut() {
        if (!webPageReady || pendingShortcutAction == null || webView == null) return;
        final String action = pendingShortcutAction.replace("'", "");
        pendingShortcutAction = null;
        webView.post(() -> webView.evaluateJavascript(
                "if (typeof window.climHandleShortcut === 'function') { window.climHandleShortcut('" + action + "'); }",
                null
        ));
    }

    private File getBackendDir() {
        File homeDir = new File(TermuxConstants.TERMUX_HOME_DIR_PATH);
        if (!homeDir.exists()) homeDir.mkdirs();
        File backendDir = new File(homeDir, "clim-backend");
        if (!backendDir.exists()) backendDir.mkdirs();
        return backendDir;
    }

    private void setupBackendFiles() {
        try {
            File homeDir = new File(TermuxConstants.TERMUX_HOME_DIR_PATH);
            if (!homeDir.exists()) homeDir.mkdirs();

            File backendDir = getBackendDir();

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

    private boolean hasStoragePermissionInternal() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int read = ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_EXTERNAL_STORAGE);
            int write = ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE);
            return read == PackageManager.PERMISSION_GRANTED && write == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private void requestStoragePermissionIfNeeded() {
        if (storagePromptedThisSession) return;
        if (hasStoragePermissionInternal()) return;
        storagePromptedThisSession = true;
        launchStoragePermissionPrompt();
    }

    private void launchStoragePermissionPrompt() {
        activity.runOnUiThread(() -> {
            if (hasStoragePermissionInternal()) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                    intent.setData(Uri.parse("package:" + activity.getPackageName()));
                    activity.startActivity(intent);
                } catch (Exception e) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                        activity.startActivity(fallback);
                    } catch (Exception ignored) {
                        // ignore if settings unavailable
                    }
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                ActivityCompat.requestPermissions(
                        activity,
                        new String[]{
                                Manifest.permission.READ_EXTERNAL_STORAGE,
                                Manifest.permission.WRITE_EXTERNAL_STORAGE
                        },
                        REQ_STORAGE_PERMISSION
                );
            }
        });
    }

    private void triggerSetupScriptAsync() {
        new Thread(() -> {
            try {
                File backendDir = getBackendDir();
                File pidFile = new File(backendDir, "clim.pid");
                if (pidFile.exists()) {
                    pidFile.delete();
                }

                File statusFile = new File(backendDir, "setup_status.json");
                writeTextFile(statusFile,
                        "{\"stage\":\"init\",\"percent\":5,\"message\":\"Quraşdırma yenidən başladılır...\",\"error\":\"\"}\n");

                File bashBin = new File(TermuxConstants.TERMUX_BIN_PREFIX_DIR_PATH, "bash");
                File setupScript = new File(backendDir, "setup.sh");
                if (!bashBin.exists() || !setupScript.exists()) {
                    return;
                }

                ProcessBuilder pb = new ProcessBuilder(bashBin.getAbsolutePath(), setupScript.getAbsolutePath());
                pb.directory(new File(TermuxConstants.TERMUX_HOME_DIR_PATH));
                Map<String, String> env = pb.environment();
                env.put("HOME", TermuxConstants.TERMUX_HOME_DIR_PATH);
                env.put("PREFIX", TermuxConstants.TERMUX_PREFIX_DIR_PATH);
                env.put("PATH", TermuxConstants.TERMUX_BIN_PREFIX_DIR_PATH + ":" +
                        TermuxConstants.TERMUX_HOME_DIR_PATH + "/.npm-global/bin:/system/bin");
                env.put("LD_LIBRARY_PATH", TermuxConstants.TERMUX_PREFIX_DIR_PATH + "/lib");
                env.put("TMPDIR", TermuxConstants.TERMUX_TMP_PREFIX_DIR_PATH);
                env.put("DEBIAN_FRONTEND", "noninteractive");

                File logFile = new File(backendDir, "clim.log");
                pb.redirectErrorStream(true);
                pb.redirectOutput(ProcessBuilder.Redirect.appendTo(logFile));
                pb.start();
            } catch (Exception e) {
                e.printStackTrace();
            }
        }).start();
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

        // Fullscreen container with status bar, notch & keyboard inset handling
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
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                webPageReady = true;
                dispatchPendingShortcut();
            }
        });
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

    public class AndroidBridge {

        @JavascriptInterface
        public String getSetupStatus() {
            try {
                File statusFile = new File(getBackendDir(), "setup_status.json");
                if (statusFile.exists()) {
                    String content = readTextFile(statusFile).trim();
                    if (!content.isEmpty()) {
                        return content;
                    }
                }
            } catch (Exception ignored) {
                // fall back to bootstrap status
            }
            return "{\"stage\":\"bootstrap\",\"percent\":8,\"message\":\"Mühit hazırlanır...\",\"error\":\"\"}";
        }

        @JavascriptInterface
        public void retrySetup() {
            triggerSetupScriptAsync();
        }

        @JavascriptInterface
        public String getSetupLogTail() {
            try {
                File logFile = new File(getBackendDir(), "clim.log");
                if (!logFile.exists()) return "";
                String full = readTextFile(logFile);
                if (full.length() > 12000) {
                    full = "...\n" + full.substring(full.length() - 12000);
                }
                return full;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String exportSetupLogToDownloads() {
            try {
                File backendDir = getBackendDir();
                File logFile = new File(backendDir, "clim.log");
                File statusFile = new File(backendDir, "setup_status.json");

                StringBuilder sb = new StringBuilder();
                String ts = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date());
                sb.append("=== Gemini CLIM Setup Log ===\n");
                sb.append("Timestamp: ").append(ts).append("\n");
                sb.append("Device: ").append(Build.MANUFACTURER).append(" ").append(Build.MODEL)
                  .append(" (Android ").append(Build.VERSION.RELEASE).append(" / API ").append(Build.VERSION.SDK_INT).append(")\n");
                if (statusFile.exists()) {
                    sb.append("Status JSON: ").append(readTextFile(statusFile).trim()).append("\n");
                }
                sb.append("\n--- clim.log ---\n");
                if (logFile.exists()) {
                    String content = readTextFile(logFile);
                    if (content.isEmpty()) {
                        sb.append("(clim.log boşdur)\n");
                    } else {
                        sb.append(content);
                    }
                } else {
                    sb.append("(clim.log hələ yaradılmayıb)\n");
                }

                byte[] data = sb.toString().getBytes(StandardCharsets.UTF_8);
                String fileName = "gemini-clim-log-" +
                        new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".txt";

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    ContentResolver resolver = activity.getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream os = resolver.openOutputStream(uri)) {
                            if (os != null) {
                                os.write(data);
                                os.flush();
                                return "{\"ok\":true,\"path\":\"Download/" + fileName + "\"}";
                            }
                        }
                    }
                }

                File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!downloadsDir.exists()) downloadsDir.mkdirs();
                File outFile = new File(downloadsDir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                    fos.write(data);
                    fos.flush();
                }
                return "{\"ok\":true,\"path\":\"Download/" + fileName + "\"}";
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage().replace("\"", "'").replace("\n", " ") : "Unknown error";
                return "{\"ok\":false,\"error\":\"" + msg + "\"}";
            }
        }

        @JavascriptInterface
        public boolean hasStoragePermission() {
            return hasStoragePermissionInternal();
        }

        @JavascriptInterface
        public void requestStoragePermission() {
            launchStoragePermissionPrompt();
        }

        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            if (url == null) return false;
            String trimmed = url.trim();
            if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
                return false;
            }
            activity.runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(trimmed));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
            return true;
        }
    }
}
