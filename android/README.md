# FRAME Audio for Android

這是 FRAME Audio 現有 Web 版的 Android WebView 外殼，不是 Flutter 重寫，也不會把曲庫或音訊下載到 App 內。

## 目前行為

- 啟動後載入 https://frame-audio.pages.dev/。
- 沿用 Cloudflare Access 登入頁，並由 Android WebView CookieManager 保存登入 Cookie。
- 啟用 JavaScript、DOM Storage 與網頁音訊播放，保留原本的網站 UI、曲庫、掃描及播放邏輯。
- Launcher 使用與 Web 側欄、首頁主視覺及 favicon 相同的 FRAME Audio 品牌標誌，以 Android Vector Drawable 繪製。
- 關閉 Android WebView 的預設焦點裝飾，並只在 FRAME Audio 網站頁面停用觸控藍色高亮與觸控後的非鍵盤焦點外框；鍵盤導覽的 `:focus-visible` 提示保留。
- Android 返回鍵先回到網站上一頁；網頁影片全螢幕可用返回鍵退出。
- 支援網頁檔案選擇器與 HTTPS 下載，下載交由 Android Download Manager 處理。
- 不允許混合內容、檔案 URL 讀取或忽略 TLS 憑證錯誤；WebView 的相機、麥克風等網頁權限預設拒絕。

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

## 限制

這個版本的播放能力仍取決於 Android System WebView 與現有 Web 版。它尚未加入原生 Foreground Service、MediaSession 通知、鎖定畫面控制或離線曲庫，因此不能把它當成原生 Android 音訊播放器的完整替代品。背景播放是否穩定，需在實際手機上驗收；後續若需要原生鎖屏控制，再獨立補上 Android 音訊整合。

首次安裝或清除 App 資料後，仍需完成 Cloudflare Access 登入；只要 WebView Cookie 未被系統清除，後續啟動會沿用該登入狀態。
