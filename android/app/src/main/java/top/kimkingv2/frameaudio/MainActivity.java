package top.kimkingv2.frameaudio;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.os.Handler;
import android.os.Looper;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.lang.ref.WeakReference;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.net.http.SslError;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.Locale;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 4107;
    private static final String SECURE_BRIDGE_ORIGIN = "https://frame-audio.pages.dev";
    private static final String SECURE_BRIDGE_NAME = "FrameAudioLocalOpenListSecure";
    private static final ExecutorService LOCAL_OPENLIST_EXECUTOR = Executors.newFixedThreadPool(2);
    private static final int COLOR_BACKGROUND = Color.rgb(21, 19, 29);
    private static final int COLOR_TEXT = Color.rgb(240, 237, 246);
    private static final int COLOR_MUTED = Color.rgb(163, 155, 173);
    private static final int COLOR_ACCENT = Color.rgb(197, 168, 239);

    private FrameLayout root;
    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout offlinePanel;
    private ValueCallback<Uri[]> fileChooserCallback;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private int previousSystemUiVisibility;
    private volatile String currentPageUrl = "";
    private boolean backRequestPending;
    private Object backInvokedCallback;
    private static volatile WeakReference<MainActivity> activeInstance = new WeakReference<>(null);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);
        buildLayout();
        configureSystemBars();
        configureWebView();
        if (Build.VERSION.SDK_INT >= 33) {
            backInvokedCallback = Api33BackCallback.register(this);
        }

        boolean restored = savedInstanceState != null && webView.restoreState(savedInstanceState) != null;
        if (!restored) {
            webView.loadUrl(BuildConfig.WEB_APP_URL);
        }
    }

    private void buildLayout() {
        root = new FrameLayout(this);
        root.setBackgroundColor(COLOR_BACKGROUND);
        setContentView(root);

        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_BACKGROUND);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // Remove Android's default focus decoration around the WebView surface.
        webView.setDefaultFocusHighlightEnabled(false);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        offlinePanel = createOfflinePanel();
        offlinePanel.setVisibility(View.GONE);
        root.addView(offlinePanel, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.setIndeterminate(false);
        progressBar.setProgressTintList(android.content.res.ColorStateList.valueOf(COLOR_ACCENT));
        progressBar.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.TRANSPARENT));
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(3),
                Gravity.TOP
        );
        root.addView(progressBar, progressParams);
    }

    private void configureSystemBars() {
        Window window = getWindow();
        window.setStatusBarColor(COLOR_BACKGROUND);
        window.setNavigationBarColor(COLOR_BACKGROUND);

        if (Build.VERSION.SDK_INT >= 29) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }

        if (Build.VERSION.SDK_INT >= 35) {
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            );
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets safe = insets.getInsets(
                            WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                    );
                    view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                } else {
                    Rect visible = new Rect();
                    window.getDecorView().getWindowVisibleDisplayFrame(visible);
                    view.setPadding(0, visible.top, 0, 0);
                }
                return insets;
            });
            root.requestApplyInsets();
        }
    }

    private void configureWebView() {
        // Do not reuse or persist WebView's HTTP resource cache for original media.
        // DOM Storage and IndexedDB stay enabled below for catalogue and user state.
        webView.clearCache(true);
        WebSettings settings = webView.getSettings();
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.addJavascriptInterface(new AndroidMediaBridge(), "FrameAudioAndroid");
        installSecureCredentialBridge(webView);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // HTTP is permitted only for explicitly configured loopback/LAN/Tailscale
        // OpenList endpoints. Both WebView and Service Worker requests are guarded below.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        settings.setLoadsImagesAutomatically(true);
        if (Build.VERSION.SDK_INT >= 26) {
            settings.setSafeBrowsingEnabled(true);
        }

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        // Keep the same local-only cleartext boundary for requests initiated
        // from a Service Worker as for ordinary WebView subresources.
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return guardNonLocalCleartextRequest(request);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse blocked = guardNonLocalCleartextRequest(request);
                if (blocked != null) return blocked;
                return super.shouldInterceptRequest(view, request);
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(Uri.parse(url));
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                currentPageUrl = url == null ? "" : url;
                offlinePanel.setVisibility(View.GONE);
                progressBar.setVisibility(View.VISIBLE);
                progressBar.setProgress(4);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progressBar.setProgress(100);
                progressBar.setVisibility(View.GONE);
                offlinePanel.setVisibility(View.GONE);
                suppressTouchHighlight(view, url);
                CookieManager.getInstance().flush();
                if (isFrameAudioPage(url)) {
                    MediaPlaybackService.onActivityReady();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    progressBar.setVisibility(View.GONE);
                    showOfflineMessage("目前無法連線到 FRAME Audio。請檢查網路後重試。");
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                progressBar.setVisibility(View.GONE);
                showOfflineMessage("目前無法連線到 FRAME Audio。請檢查網路後重試。");
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                progressBar.setVisibility(View.GONE);
                showOfflineMessage("安全連線驗證失敗，已停止載入。請確認網址與裝置日期時間。");
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = filePathCallback;
                try {
                    Intent chooserIntent = fileChooserParams.createIntent();
                    startActivityForResult(chooserIntent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception exception) {
                    fileChooserCallback = null;
                    filePathCallback.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "無法開啟檔案選擇器。", Toast.LENGTH_SHORT).show();
                    return true;
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                showFullscreen(view, callback);
            }

            @Override
            public void onHideCustomView() {
                hideFullscreen();
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
                startDownload(url, userAgent, contentDisposition, mimeType)
        );
    }

    /**
     * Exposes encrypted Local OpenList credential storage and a narrowly scoped
     * native API client only to the exact FRAME Audio HTTPS origin. The bridge
     * is main-frame only; arbitrary pages and third-party frames are rejected.
     */
    private void installSecureCredentialBridge(WebView target) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            return;
        }
        WebViewCompat.addWebMessageListener(
                target,
                SECURE_BRIDGE_NAME,
                Collections.singleton(SECURE_BRIDGE_ORIGIN),
                new WebViewCompat.WebMessageListener() {
                    @Override
                    public void onPostMessage(
                            WebView view,
                            WebMessageCompat message,
                            Uri sourceOrigin,
                            boolean isMainFrame,
                            JavaScriptReplyProxy replyProxy) {
                        if (!isMainFrame || sourceOrigin == null
                                || !"https".equalsIgnoreCase(sourceOrigin.getScheme())
                                || !SECURE_BRIDGE_ORIGIN.equalsIgnoreCase(
                                        sourceOrigin.getScheme() + "://" + sourceOrigin.getHost())) {
                            return;
                        }

                        final JSONObject request;
                        try {
                            request = new JSONObject(message.getData());
                        } catch (Exception error) {
                            return;
                        }
                        final String requestId = request.optString("requestId", "");
                        final String action = request.optString("action", "");

                        if ("api".equals(action)) {
                            LOCAL_OPENLIST_EXECUTOR.execute(() -> {
                                JSONObject response = new JSONObject();
                                try {
                                    JSONObject apiResponse = performNativeLocalOpenListRequest(request);
                                    response.put("requestId", requestId);
                                    response.put("ok", true);
                                    response.put("status", apiResponse.optInt("status", 0));
                                    response.put("bodyText", apiResponse.optString("bodyText", ""));
                                } catch (Exception error) {
                                    try {
                                        response.put("requestId", requestId);
                                        response.put("ok", false);
                                        response.put("error", describeNativeOpenListError(error));
                                    } catch (JSONException ignored) {}
                                }
                                try {
                                    replyProxy.postMessage(response.toString());
                                } catch (RuntimeException ignored) {
                                    // The originating WebView may have navigated away.
                                }
                            });
                            return;
                        }

                        JSONObject response = new JSONObject();
                        try {
                            response.put("requestId", requestId);
                            response.put("ok", true);
                            switch (action) {
                                case "load": {
                                    JSONObject credentials = EncryptedLocalOpenListStore.read(MainActivity.this);
                                    response.put("credentials", credentials == null ? JSONObject.NULL : credentials);
                                    break;
                                }
                                case "save": {
                                    String baseUrl = request.optString("baseUrl", "").trim();
                                    String token = request.optString("token", "");
                                    if (!isValidLocalOpenListBaseUrl(baseUrl)
                                            || token.trim().isEmpty() || token.length() > 8192) {
                                        throw new IllegalArgumentException("本地 OpenList 憑證格式不正確。");
                                    }
                                    EncryptedLocalOpenListStore.save(MainActivity.this, baseUrl, token);
                                    JSONObject verified = EncryptedLocalOpenListStore.read(MainActivity.this);
                                    if (verified == null
                                            || !baseUrl.equals(verified.optString("baseUrl", ""))
                                            || !token.equals(verified.optString("token", ""))) {
                                        throw new IllegalStateException("Android Keystore 憑證保存驗證失敗。");
                                    }
                                    response.put("saved", true);
                                    break;
                                }
                                case "clear": {
                                    EncryptedLocalOpenListStore.clear(MainActivity.this);
                                    response.put("cleared", true);
                                    break;
                                }
                                default:
                                    throw new IllegalArgumentException("不支援的安全儲存操作。");
                            }
                        } catch (Exception error) {
                            try {
                                response.put("ok", false);
                                response.put("error", "Android 安全憑證儲存失敗。");
                            } catch (JSONException ignored) {}
                        }
                        try {
                            replyProxy.postMessage(response.toString());
                        } catch (RuntimeException ignored) {
                            // The originating WebView may have navigated away.
                        }
                    }
                }
        );
    }

    /**
     * Performs only the three Local OpenList API operations needed by Audio.
     * URL, HTTP method and API path are selected natively, never supplied by JS.
     * HTTP is allowed only for the existing local/LAN/Tailscale host allowlist.
     */
    private JSONObject performNativeLocalOpenListRequest(JSONObject request) throws Exception {
        String baseUrl = request.optString("baseUrl", "").trim();
        if (!isValidLocalOpenListBaseUrl(baseUrl)) {
            throw new IllegalArgumentException("Local OpenList 網址不符合本機／HTTPS 連線規則。");
        }

        String operation = request.optString("operation", "");
        JSONObject input = request.optJSONObject("payload");
        if (input == null) input = new JSONObject();

        final String route;
        final JSONObject body = new JSONObject();
        String token = "";

        if ("login".equals(operation)) {
            route = "api/auth/login";
            String username = input.optString("username", "").trim();
            String password = input.optString("password", "");
            if (username.isEmpty() || username.length() > 256
                    || password.isEmpty() || password.length() > 4096) {
                throw new IllegalArgumentException("OpenList 帳號或密碼格式不正確。");
            }
            body.put("username", username);
            body.put("password", password);
        } else if ("list".equals(operation) || "get".equals(operation)) {
            route = "api/fs/" + operation;
            token = request.optString("token", "");
            if (token.trim().isEmpty() || token.length() > 8192) {
                throw new IllegalArgumentException("Local OpenList 尚未登入或 Token 格式不正確。");
            }
            String path = input.optString("path", "/");
            if (!path.startsWith("/") || path.length() > 4096 || path.indexOf('\0') >= 0) {
                throw new IllegalArgumentException("OpenList 目錄／檔案路徑格式不正確。");
            }
            body.put("path", path);
            body.put("password", "");
            if ("list".equals(operation)) {
                int page = input.optInt("page", 1);
                int perPage = input.optInt("per_page", 100);
                if (page < 1 || page > 10000000 || perPage < 1 || perPage > 500) {
                    throw new IllegalArgumentException("OpenList 目錄分頁參數超出允許範圍。");
                }
                body.put("page", page);
                body.put("per_page", perPage);
                body.put("refresh", false);
            }
        } else {
            throw new IllegalArgumentException("不支援的 Local OpenList API 操作。");
        }

        int timeoutMs = request.optInt("timeoutMs", 45000);
        timeoutMs = Math.max(1000, Math.min(180000, timeoutMs));
        URL base = new URL(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
        URL target = new URL(base, route);
        HttpURLConnection connection = (HttpURLConnection) target.openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(timeoutMs);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Cache-Control", "no-store");
            if (!token.isEmpty()) {
                connection.setRequestProperty("Authorization", token);
            }

            byte[] requestBytes = body.toString().getBytes(StandardCharsets.UTF_8);
            if (requestBytes.length > 16384) {
                Arrays.fill(requestBytes, (byte) 0);
                throw new IllegalArgumentException("Local OpenList API 請求內容超過大小限制。");
            }
            connection.setFixedLengthStreamingMode(requestBytes.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(requestBytes);
                output.flush();
            } finally {
                Arrays.fill(requestBytes, (byte) 0);
            }

            int status = connection.getResponseCode();
            InputStream responseStream = status >= 400
                    ? connection.getErrorStream()
                    : connection.getInputStream();
            String bodyText = readNativeOpenListResponse(responseStream);
            JSONObject response = new JSONObject();
            response.put("status", status);
            response.put("bodyText", bodyText);
            return response;
        } finally {
            connection.disconnect();
        }
    }

    private String readNativeOpenListResponse(InputStream input) throws Exception {
        if (input == null) return "";
        final int maxResponseBytes = 4 * 1024 * 1024;
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int total = 0;
            int count;
            while ((count = stream.read(buffer)) != -1) {
                total += count;
                if (total > maxResponseBytes) {
                    throw new IOException("OpenList API 回應超過 4 MiB 限制。");
                }
                output.write(buffer, 0, count);
            }
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private String describeNativeOpenListError(Exception error) {
        String type = error == null ? "Exception" : error.getClass().getSimpleName();
        String detail = error == null ? "" : String.valueOf(error.getMessage() == null ? "" : error.getMessage()).trim();
        detail = detail.replace('\n', ' ').replace('\r', ' ');
        if (detail.length() > 180) detail = detail.substring(0, 180);
        return "Android 原生 OpenList API 請求失敗（" + type + "）" + (detail.isEmpty() ? "。" : "：" + detail);
    }

    private boolean isValidLocalOpenListBaseUrl(String rawValue) {
        Uri uri;
        try {
            uri = Uri.parse(rawValue);
        } catch (Exception error) {
            return false;
        }
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null || host.isEmpty()
                || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))
                || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null) {
            return false;
        }
        return !"http".equalsIgnoreCase(scheme) || isAllowedLocalHttpHost(host);
    }

    private boolean isAllowedLocalHttpHost(String rawHost) {
        if (rawHost == null || rawHost.isEmpty()) return false;
        String host = rawHost.toLowerCase(Locale.ROOT);
        if ("localhost".equals(host) || "127.0.0.1".equals(host)
                || "::1".equals(host) || "0:0:0:0:0:0:0:1".equals(host)) return true;
        String[] octets = host.split("\\.", -1);
        if (octets.length != 4) return false;
        int[] values = new int[4];
        try {
            for (int i = 0; i < 4; i++) {
                if (octets[i].isEmpty() || octets[i].length() > 3) return false;
                values[i] = Integer.parseInt(octets[i]);
                if (values[i] < 0 || values[i] > 255) return false;
            }
        } catch (NumberFormatException error) {
            return false;
        }
        int a = values[0];
        int b = values[1];
        return a == 10 || a == 127
                || (a == 172 && b >= 16 && b <= 31)
                || (a == 192 && b == 168)
                || (a == 169 && b == 254)
                || (a == 100 && b >= 64 && b <= 127);
    }

    /**
     * HTTP is permitted only for user-configured loopback, private LAN,
     * link-local and Tailscale IPv4 endpoints. All other cleartext requests
     * are rejected before they reach the WebView network stack.
     */
    private WebResourceResponse guardNonLocalCleartextRequest(WebResourceRequest request) {
        if (request == null) return null;
        Uri uri = request.getUrl();
        if (!"http".equalsIgnoreCase(uri.getScheme()) || isAllowedLocalHttpHost(uri.getHost())) {
            return null;
        }
        byte[] body = "Cleartext HTTP is restricted to local network hosts.".getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("Content-Length", String.valueOf(body.length));
        return new WebResourceResponse(
                "application/json", "UTF-8", 403, "Forbidden", headers,
                new ByteArrayInputStream(body)
        );
    }

    private void suppressTouchHighlight(WebView view, String url) {
        Uri pageUri = Uri.parse(url);
        Uri appUri = Uri.parse(BuildConfig.WEB_APP_URL);
        String pageHost = pageUri.getHost();
        String appHost = appUri.getHost();

        // Apply the touch styling only to FRAME Audio, never to external pages.
        if (!"https".equalsIgnoreCase(pageUri.getScheme())
                || pageHost == null
                || appHost == null
                || !pageHost.equalsIgnoreCase(appHost)) {
            return;
        }

        String script =
                "(function() {" +
                "  var id = 'frame-audio-android-touch-feedback';" +
                "  var style = document.getElementById(id);" +
                "  if (!style) {" +
                "    style = document.createElement('style');" +
                "    style.id = id;" +
                "    (document.head || document.documentElement).appendChild(style);" +
                "  }" +
                "  style.textContent = " +
                "    'html, body, *, *::before, *::after {' +" +
                "    '-webkit-tap-highlight-color: transparent !important;' +" +
                "    '}' +" +
                "    '*:focus:not(:focus-visible) {' +" +
                "    'outline: none !important;' +" +
                "    '}';" +
                "})();";

        view.evaluateJavascript(script, null);
    }

    private boolean handleNavigation(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if ("https".equals(scheme)) {
            // Keep HTTPS navigation in this WebView so Cloudflare Access can
            // complete its redirects and persist its session cookies.
            return false;
        }
        if ("http".equals(scheme)) {
            if (isAllowedLocalHttpHost(uri.getHost())) return false;
            Toast.makeText(this, "安全限制：只允許連接本機或私有網路 OpenList 使用 HTTP。", Toast.LENGTH_LONG).show();
            return true;
        }

        if ("about".equals(scheme) || "blob".equals(scheme)) {
            return false;
        }

        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            Toast.makeText(this, "此連結無法由其他 App 開啟。", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private LinearLayout createOfflinePanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(32), dp(24), dp(32), dp(24));
        panel.setBackgroundColor(COLOR_BACKGROUND);

        TextView title = new TextView(this);
        title.setText("FRAME Audio");
        title.setTextColor(COLOR_TEXT);
        title.setTextSize(23);
        title.setGravity(Gravity.CENTER);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        panel.addView(title, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView detail = new TextView(this);
        detail.setTag("offline_detail");
        detail.setText("目前無法連線到 FRAME Audio。請檢查網路後重試。");
        detail.setTextColor(COLOR_MUTED);
        detail.setTextSize(14);
        detail.setGravity(Gravity.CENTER);
        detail.setLineSpacing(dp(4), 1.0f);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        detailParams.topMargin = dp(12);
        panel.addView(detail, detailParams);

        Button retry = new Button(this);
        retry.setText("重新連線");
        retry.setTextColor(Color.rgb(35, 28, 46));
        retry.setAllCaps(false);
        retry.setTextSize(14);
        GradientDrawable buttonBackground = new GradientDrawable();
        buttonBackground.setColor(COLOR_ACCENT);
        buttonBackground.setCornerRadius(dp(10));
        retry.setBackground(buttonBackground);
        retry.setOnClickListener(view -> {
            offlinePanel.setVisibility(View.GONE);
            progressBar.setVisibility(View.VISIBLE);
            webView.reload();
        });
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        buttonParams.topMargin = dp(22);
        panel.addView(retry, buttonParams);
        return panel;
    }

    private void showOfflineMessage(String message) {
        TextView detail = offlinePanel.findViewWithTag("offline_detail");
        if (detail != null) {
            detail.setText(message);
        }
        offlinePanel.setVisibility(View.VISIBLE);
    }

    private void startDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"https".equals(scheme)
                && !("http".equals(scheme) && isAllowedLocalHttpHost(uri.getHost()))) {
            Toast.makeText(this, "安全限制：只允許 HTTPS 或本機／私有網路 HTTP 下載。", Toast.LENGTH_LONG).show();
            return;
        }

        try {
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (manager == null) {
                throw new IllegalStateException("Download service unavailable");
            }

            String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setTitle(fileName);
            request.setDescription("FRAME Audio 下載");
            request.setMimeType(mimeType);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
            if (userAgent != null && !userAgent.isEmpty()) {
                request.addRequestHeader("User-Agent", userAgent);
            }
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null && !cookies.isEmpty()) {
                request.addRequestHeader("Cookie", cookies);
            }
            manager.enqueue(request);
            Toast.makeText(this, "已交給 Android 下載管理員。", Toast.LENGTH_SHORT).show();
        } catch (Exception exception) {
            Toast.makeText(this, "無法開始下載，請稍後再試。", Toast.LENGTH_LONG).show();
        }
    }

    private void showFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        if (fullscreenView != null) {
            callback.onCustomViewHidden();
            return;
        }
        fullscreenView = view;
        fullscreenCallback = callback;
        previousSystemUiVisibility = getWindow().getDecorView().getSystemUiVisibility();

        FrameLayout decor = (FrameLayout) getWindow().getDecorView();
        decor.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        );
    }

    private void hideFullscreen() {
        if (fullscreenView == null) {
            return;
        }
        FrameLayout decor = (FrameLayout) getWindow().getDecorView();
        decor.removeView(fullscreenView);
        fullscreenView = null;
        getWindow().getDecorView().setSystemUiVisibility(previousSystemUiVisibility);
        if (fullscreenCallback != null) {
            fullscreenCallback.onCustomViewHidden();
            fullscreenCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || fileChooserCallback == null) {
            return;
        }

        Uri[] selected = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                ClipData clip = data.getClipData();
                selected = new Uri[clip.getItemCount()];
                for (int index = 0; index < clip.getItemCount(); index++) {
                    selected[index] = clip.getItemAt(index).getUri();
                }
            } else if (data.getData() != null) {
                selected = new Uri[]{data.getData()};
            }
        }
        fileChooserCallback.onReceiveValue(selected);
        fileChooserCallback = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) {
            webView.saveState(outState);
        }
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        // Do not call WebView.onPause(): pausing the WebView here can interrupt
        // the existing web player audio lifecycle.
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        MediaPlaybackService.onActivityReady();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackPressed();
    }

    private void handleBackPressed() {
        if (backRequestPending) {
            return;
        }
        if (fullscreenView != null) {
            hideFullscreen();
            return;
        }
        if (webView == null) {
            moveTaskToBack(true);
            return;
        }

        if (isFrameAudioPage(currentPageUrl)) {
            backRequestPending = true;
            String script = "(function(){try{return typeof window.frameAudioHandleAndroidBack === 'function' && window.frameAudioHandleAndroidBack() === true;}catch(e){return false;}})();";
            webView.evaluateJavascript(script, value -> {
                backRequestPending = false;
                if (!"true".equals(value)) {
                    // Keep the WebView alive so the foreground audio session can
                    // continue after returning to the Android launcher.
                    moveTaskToBack(true);
                }
            });
            return;
        }

        // Access login and other external HTTPS pages retain ordinary WebView
        // history handling. The FRAME Audio SPA itself never navigates backward.
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    private boolean isFrameAudioPage(String url) {
        if (url == null || url.isEmpty()) {
            return false;
        }
        Uri page = Uri.parse(url);
        Uri app = Uri.parse(BuildConfig.WEB_APP_URL);
        String pageHost = page.getHost();
        String appHost = app.getHost();
        return "https".equalsIgnoreCase(page.getScheme())
                && pageHost != null
                && appHost != null
                && pageHost.equalsIgnoreCase(appHost);
    }

    public interface MediaCommandCallback {
        void onResult(boolean handled);
    }

    public static void dispatchMediaCommandFromService(
            String commandId,
            String action,
            long positionMs,
            MediaCommandCallback callback
    ) {
        WeakReference<MainActivity> reference = activeInstance;
        MainActivity activity = reference == null ? null : reference.get();
        if (activity == null) {
            if (callback != null) callback.onResult(false);
            return;
        }
        activity.runOnUiThread(() -> activity.dispatchMediaCommand(commandId, action, positionMs, callback));
    }

    private void dispatchMediaCommand(
            String commandId,
            String action,
            long positionMs,
            MediaCommandCallback callback
    ) {
        if (callback == null) return;
        WebView target = webView;
        if (target == null || !isFrameAudioPage(currentPageUrl)) {
            callback.onResult(false);
            return;
        }

        long safePosition = Math.max(0L, positionMs);
        String safeId = JSONObject.quote(commandId == null ? "" : commandId);
        String safeAction = JSONObject.quote(action == null ? "" : action);
        String script = "(function(){try{const handler=window.frameAudioHandleAndroidMediaCommand;"
                + "if(typeof handler!=='function')return false;"
                + "return handler(" + safeId + "," + safeAction + "," + safePosition + ")===true;"
                + "}catch(e){return false;}})();";
        try {
            target.evaluateJavascript(script, value -> callback.onResult("true".equals(value)));
        } catch (RuntimeException error) {
            callback.onResult(false);
        }
    }

    public final class AndroidMediaBridge {
        @JavascriptInterface
        public void updateMediaMetadata(String title, String artist, String album, String artworkDataUrl) {
            if (!isFrameAudioPage(currentPageUrl)) {
                return;
            }
            MediaPlaybackService.publishMetadata(
                    MainActivity.this,
                    title,
                    artist,
                    album,
                    artworkDataUrl
            );
        }

        @JavascriptInterface
        public void updatePlaybackState(
                String state,
                double positionSeconds,
                double durationSeconds,
                double rate
        ) {
            if (!isFrameAudioPage(currentPageUrl)) {
                return;
            }
            MediaPlaybackService.publishPlaybackState(
                    MainActivity.this,
                    state,
                    positionSeconds,
                    durationSeconds,
                    rate
            );
        }

        @JavascriptInterface
        public void clearMediaSession() {
            if (!isFrameAudioPage(currentPageUrl)) {
                return;
            }
            MediaPlaybackService.clear(MainActivity.this);
        }
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && backInvokedCallback != null) {
            Api33BackCallback.unregister(this, backInvokedCallback);
            backInvokedCallback = null;
        }
        WeakReference<MainActivity> reference = activeInstance;
        if (reference != null && reference.get() == this) {
            activeInstance = new WeakReference<>(null);
        }
        if (fullscreenView != null) {
            hideFullscreen();
        }
        if (fileChooserCallback != null) {
            fileChooserCallback.onReceiveValue(null);
            fileChooserCallback = null;
        }
        if (webView != null) {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) {
                parent.removeView(webView);
            }
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private static final class Api33BackCallback {
        static Object register(MainActivity activity) {
            OnBackInvokedCallback callback = activity::handleBackPressed;
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    callback
            );
            return callback;
        }

        static void unregister(MainActivity activity, Object callback) {
            activity.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(
                    (OnBackInvokedCallback) callback
            );
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
