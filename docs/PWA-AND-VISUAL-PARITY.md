# FRAME Audio PWA 與視覺一致性驗收

## 目標

- Web、桌面 PWA、Android PWA、iOS／iPadOS 主畫面網頁 App 使用同一份 `pages/index.html`、CSS 與 JavaScript。
- 不複製另一套 PWA 播放器，不在安裝模式下重新設計頁面；PWA 只增加安裝描述、Service Worker、圖示與必要的安全區域適配。
- 現有 Android 原生 WebView 外殼暫時保留，避免在 PWA 尚未實機驗收前失去原生 MediaSession／Foreground Service 功能。

## 像素一致性的邊界

「同一 UI 原始碼」可以保證各平台共用相同 DOM、CSS 規則、元件狀態與播放器行為；在相同瀏覽器引擎、viewport、device scale factor、字型與縮放設定下，可以對固定畫面做像素級截圖比對。

不同作業系統／瀏覽器的系統字型、字型光柵化、DPI、動態 viewport、安全區域與原生視窗裝飾不同，因此不能只靠 PWA 宣稱所有設備的每一個實體像素都相同。現有設計沿用系統字型堆疊，若日後要求跨 OS 的字形輪廓也完全一致，需先決定是否接受改用並隨站點載入統一字型，並重新驗收所有中文字寬、換行與版面；不得私自更換字型造成舊版外觀漂移。

## 固定視覺參考尺寸

驗收時以 CSS viewport 為準，不以設備面板的物理像素混比：

| 類型 | CSS viewport | 檢查重點 |
|---|---:|---|
| 桌面寬版 | 1440 × 900 | 側欄寬度、主欄、Hero、底部播放列 |
| 筆電 | 1280 × 800 | 主欄比例、文字換行、播放控制 |
| 平板橫向 | 1024 × 768 | 桌面／手機斷點附近的導覽與內容寬度 |
| 手機標準 | 390 × 844 | 手機導覽、Hero、底部播放列、安全區域 |
| 手機窄版 | 360 × 800 | 長歌曲名稱、Podcast 標題、窄欄位溢位 |
| Android 大螢幕 | 412 × 915 | Web/PWA/WebView 同尺寸比較及手勢安全區 |

比較截圖前，須固定瀏覽器版本、字型載入完成狀態、縮放 100%、DPR、登入狀態、資料集、播放狀態及動畫時間點。系統狀態列、瀏覽器工具列與主畫面手勢區不屬於網站內容像素。

## PWA 安裝及平台驗收

- Chrome／Edge 桌面：安裝後確認 standalone 視窗、icon、theme/background color、重新啟動與更新流程。
- Android Chrome：安裝 PWA 後確認 icon 遮罩、Access 登入、音訊播放、螢幕熄滅、通知／鎖屏媒體資訊、耳機與藍牙控制。
- iOS／iPadOS Safari：加入主畫面並以網頁 App 開啟，確認 icon、viewport、安全區、Access Cookie、背景播放限制與音訊續播。
- macOS Safari／Chromium：安裝或加入 Dock，確認獨立視窗、鍵盤操作、媒體鍵及視窗尺寸變化。
- 原生 Android WebView：確認 Service Worker 註冊不干擾現有 MediaSession bridge、背景播放服務及 Access Cookie。

## 快取與資料安全

Service Worker 僅 cache 同源應用外殼與版本化靜態資源。以下請求必須 network-only，不得放進 Cache Storage：

- 所有 `/api/`，包括曲庫、掃描、收聽進度、Artwork API。
- Cloudflare Access 登入與驗證回應。
- 所有音訊 raw URL、跨來源媒體請求及任何 HTTP Range 請求。
- 其他不在靜態 `/assets/` 白名單中的請求。

離線只代表可載入先前快取的 UI 外殼；API 和原始音訊仍需網路。快取升版時以新 Cache 名稱替換舊版，不能清除 D1、IndexedDB 或使用者播放器偏好。

## 目前實作狀態

- 已加入 Manifest、PNG 安裝圖示、root-scoped Service Worker、PWA 註冊程式與 safe-area CSS。
- 已加入靜態檢查工作流，驗證 Manifest、圖示實際尺寸、核心預載資源存在及 API／Range 不快取規則。
- 上線後仍須完成上表的真實瀏覽器／設備截圖與播放驗收；CI 靜態檢查不等於實機像素驗收。
