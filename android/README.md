# FRAME Audio for Android

這是 FRAME Audio 現有 Web 版的 Android WebView 外殼，不是 Flutter 重寫，也不會把曲庫或音訊下載到 App 內。

## 目前行為

- 啟動後載入 https://frame-audio.pages.dev/。
- 沿用 Cloudflare Access 登入頁，並由 Android WebView CookieManager 保存登入 Cookie。
- 啟用 JavaScript、DOM Storage 與網頁音訊播放，保留原本的網站 UI、曲庫、掃描及播放邏輯。每次建立 WebView 時先呼叫 `clearCache(true)`，並設定 `WebSettings.LOAD_NO_CACHE`，避免播放器重用 WebView HTTP cache；DOM Storage／IndexedDB 不受這項設定停用，曲庫、使用者狀態與封面 Blob 可持久保存。
- Launcher 使用黑色圓角底與六根紫色音柱圖形，對齊 Web 側欄、首頁主視覺與 favicon 共用的 SVG 品牌標誌；前景圖案以置中 72% 比例繪製，四周保留一致的黑色安全留白，避免 Android 自適應圖示遮罩下貼邊；通知列以相同六根音柱輪廓使用 Android 要求的單色白色版本。
- 關閉 Android WebView 的預設焦點裝飾，並只在 FRAME Audio 網站頁面停用觸控藍色高亮與觸控後的非鍵盤焦點外框；鍵盤導覽的 `:focus-visible` 提示保留。
- Android 返回鍵改由網站 UI 層級處理：先關閉對話框、手機導覽抽屜與播放佇列，再收起正在播放詳情、返回專輯／節目／資料夾／歌單上一層；其他主區域返回 Music。位於 Music 最上層時將 App 收到桌面，不呼叫 `finish()`，讓 WebView 與背景播放服務繼續存活。Cloudflare Access 等外部登入頁仍保留一般網頁歷史返回。網頁影片全螢幕可用返回鍵退出。
- 支援網頁檔案選擇器與 HTTPS 下載，下載交由 Android Download Manager 處理。
- Local OpenList 的登入、目錄列表與檔案資訊 API 在 Android 套殼中由原生受限網路橋接執行，使用 `HttpURLConnection` 連接使用者設定的 Base URL，避開 WebView 的跨來源 CORS／HTTPS 到 HTTP fetch 限制。橋接只接受固定的 `api/auth/login`、`api/fs/list`、`api/fs/get` 三種 POST，不接受 JavaScript 傳入任意 URL／路徑；仍只允許 loopback、RFC1918、link-local、Tailscale IPv4 的 HTTP，HTTPS 則使用系統 TLS 驗證。Bridge 限定 `https://frame-audio.pages.dev` 主頁框架，登入後 Token 仍由 Android Keystore AES-GCM 加密保存。此橋接只處理 JSON API，不代理音訊 bytes；HTML5 Audio 仍直接播放來源 `raw_url`，保留原有 302／Range／預載策略。Web／PWA／Firefox 不受此原生傳輸修改影響。
- WebView 只允許 HTTPS 公網流量；為 Local OpenList 明確允許 loopback、RFC1918 私有 LAN、link-local 與 Tailscale IPv4（100.64.0.0/10）的 HTTP。Android Network Security Config 在平台層開放 cleartext 後，由 MainActivity 同時攔截一般 WebView 與 Service Worker 請求，並限制 Download Manager：非本地 HTTP 一律 403／拒絕，其他來源必須 HTTPS。檔案 URL 讀取與忽略 TLS 憑證錯誤仍禁止；相機、麥克風等網頁權限預設拒絕。
- Android 原生 `MediaPlaybackService` 使用 Foreground Service 與唯一的原生 `MediaSession`，將 Web 播放器的歌曲／節目名稱、歌手／作者、專輯與封面同步到系統媒體控制；提供播放／暫停、上一首、下一首及進度定位，供鎖屏、通知欄與藍牙／耳機控制使用。原生服務會暫存媒體按鍵命令，等待 WebView 端以命令 ID 回報已處理；未收到回覆時採退避重試，Activity／頁面恢復時會補送。WebView 端直接呼叫播放佇列，不再模擬點擊 UI 按鈕，並以命令 ID 防止重試造成重複切歌。Android WebView 不再另註冊第二套瀏覽器 MediaSession action handlers。音訊本身仍由 WebView 的 HTML5 Audio 播放，不另行下載或複製音訊。從最近使用的 App 清單移除整個 App 工作階段時，會停止原生媒體服務、釋放 MediaSession 並移除通知；單純按 Home 退到背景不會觸發此清理，仍可繼續播放。

## PWA 與 Android 原生外殼的關係

- FRAME Audio 網站已加入 PWA Manifest 與 Service Worker；Android Chrome 可另外安裝網站 PWA，使用與 Web 完全相同的 HTML／CSS／JavaScript。
- 目前這個原生 WebView App 暫時保留，不會因為網站加入 PWA 就自動轉成 Chrome PWA。它仍負責目前的 JavaScript bridge、Android MediaSession、Foreground Service、通知列與鎖屏控制。
- Chrome PWA 與此 WebView App 是兩個獨立的 Android 應用程式儲存環境；Access Cookie、LocalStorage／IndexedDB 不保證互通。尚未完成實機驗收前，不應卸載現有 WebView App。
- PWA Cache Storage 僅涵蓋靜態 UI 外殼；`/api/`、Access 驗證、Artwork API、跨來源請求、`audio`／`video` destination 與 Range 請求都旁路。PWA 不能據此宣稱支援離線音樂；瀏覽器自己的 HTTP 媒體快取仍取決於最終音源回應標頭。
- Chrome PWA 使用瀏覽器媒體能力；原生外殼目前的 MediaPlaybackService 不會自動延伸至 Chrome PWA。背景播放、鎖屏、藍牙／耳機按鍵及省電策略需要在實際 Android 裝置分別驗收。

## 開啟與建置

以 Android Studio 開啟本資料夾。首次同步需要網路下載 Gradle 8.13 與 Android SDK 36。

macOS / Linux：

```bash
chmod +x gradlew
./gradlew :app:assembleDebug
```

Windows PowerShell：

```powershell
.\gradlew.bat :app:assembleDebug
```

Debug APK 輸出：

```text
app/build/outputs/apk/debug/app-debug.apk
```

也可在 GitHub Actions 的 **Android APK** 工作流程下載 `frame-audio-android-debug-apk` Artifact。此 APK 使用 Debug 簽署，只適合自行安裝測試，不是 Play Store 發行包。

## 原始音訊與快取邊界

- 播放仍直接使用 Alist／OpenList 的 `raw_url`，由 WebView HTML5 Audio 串流及自行緩衝；不把音訊改成整檔下載或原生播放器副本。
- 下一首的 `preload="auto"` 預熱機制保持不變。這是媒體引擎控制的暫時緩衝，不是 App 離線曲庫。
- 原生外殼的 `LOAD_NO_CACHE` 是 WebView 全域 HTTP cache 模式，因此封面等一般 HTTP 資源不依賴 HTTP cache。原生端改用 `frame-audio-catalog` IndexedDB 內獨立的 `artworks` store 保存 Artwork API 回傳的封面 Blob：每張最多 2 MiB、總量最多 64 MiB，超出容量時按最近使用時間淘汰；只處理 JPEG／PNG／WebP／GIF 封面，不快取任何音訊 bytes。曲庫、DOM Storage、MediaSession 與播放器偏好照常保留。一般 Web／PWA 仍依 Artwork API 的一年期私有 HTTP 快取標頭。
- App 啟動及從背景回到前景時，網站會核對 D1 各分類版本；版本改變才重同步受影響的曲庫類別。原生 Android 另在目錄版本變更時查詢 D1 仍引用的封面 Hash，清理本機不再被曲目、節目、單集或收聽進度引用的 Blob，並保留目前播放項目與佇列使用的封面。不同 App 安裝與設備各自保存 IndexedDB，不傳送封面 Blob；清理不會刪除 R2 原件或觸及音訊。
- Android 可避免 WebView 使用 HTTP cache，但無法替跟隨跳轉後的第三方音源強制改寫最終 200／206 回應標頭。若要讓所有 Web／PWA 來源也保證 `no-store`，必須由 Alist／OpenList／CDN 本身提供該標頭；前端 HTMLAudioElement 的 `src` 無法自行設定 Fetch cache mode。
- Android 的 HTTPS 手動下載仍是使用者明確觸發、交由 Download Manager 執行的獨立操作，不是播放器自動預載或離線快取。

## 限制

這個版本仍由 Android System WebView 與現有 Web 版負責音訊解碼及播放，原生層只承接系統媒體工作階段、鎖屏／通知欄資訊與控制，不是 Media3／ExoPlayer 原生解碼器，也尚未支援離線曲庫。MediaSession、Foreground Service 與媒體通知已加入工程並通過 CI 建置後，仍需在實際手機驗收鎖屏封面、通知欄媒體卡片、耳機／藍牙按鍵、背景播放、系統省電策略與不同廠牌 Android 行為。

首次安裝或清除 App 資料後，仍需完成 Cloudflare Access 登入；只要 WebView Cookie 未被系統清除，後續啟動會沿用該登入狀態。
