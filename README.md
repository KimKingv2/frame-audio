# FRAME Audio

FRAME Audio 是以 VPS Alist 為音訊來源的私人音訊平台，包含 **Music** 與 **Podcasts**。兩者有獨立曲庫及掃描進度，共用播放核心、封面資產、續播與收聽統計服務。

## 產品功能

- Music：歌曲、專輯、歌手、資料夾歌單與連續播放。
- Podcasts：節目卡片、節目詳情、單集列表、播放佇列及續播。
- Music 與 Podcast 播放速度：0.6× 至 1.4×，每 0.1× 一檔；Podcast 仍分集保存播放速度與續播位置。
- 收聽報告：Music / Podcasts 分開統計播放次數、實際收聽時長、收聽項目數與完整聽完次數。
- 報告期間：近 7 日、近 30 日、近 365 日、全部時間。
- 索引修復：列出 Music 與 Podcast 失敗項目，可編輯檔案路徑後單獨重新索引，不必重掃整個目錄。
- 掃描進度：獨立保存 Music / Podcast 掃描游標、重試佇列及最近錯誤，可中斷續作。

## 資料安全原則

- 原始音訊留在中國移動雲盤，透過 VPS Alist 提供目錄、索引及播放連結；不搬移、不修改，也不把完整音訊上傳到 Cloudflare。
- 瀏覽器只透過有上限的 HTTP Range 讀取 metadata 所需區段。
- Music 曲目與 Podcast 節目／單集分開保存。
- D1 以新增／更新方式寫入；部分掃描、失敗掃描與路徑修復不會清空整個曲庫。
- R2 封面以 SHA-256 去重保存。
- 修復路徑時，先成功建立新索引，再將舊路徑的收聽事件及續播資料移轉到新索引。
- 四個互斥來源：VPS Alist、OpenList Worker、Mobile Device Alist（由 Pages Functions 使用 Pages Variables／Secrets）及區域網路 OpenList（瀏覽器直接以帳號密碼登入）。只有上次保存的活動來源會連線或測試；其他來源不會被探測。

## Cloudflare 資料表

| Migration | 用途 |
|---|---|
| `0001_catalog.sql` | Music 曲目、資料夾、掃描進度 |
| `0002_podcasts.sql` | Podcast 節目與單集 |
| `0003_listening.sql` | 播放進度、Podcast 播放速度、收聽事件 |
| `0005_catalog_meta.sql` | D1 預先計算各分類筆數與獨立版本號，支援游標分頁 |

前三個 migration 建立曲庫、Podcast 與收聽資料。`0004_connection_settings.sql` 已退役並改為 no-op；`0005_catalog_meta.sql` 是本次 D1 讀取最佳化所需的新增 migration，須在各環境既有前三個 migration 已執行後套用。VPS／Worker／Mobile Device 憑證不會寫入 D1；執行 0005 不會清空曲庫、播放進度或封面。

## 掃描規則

- Music：`/中國移動雲盤/Kim King/03 Music`
- Podcast：`/中國移動雲盤/Kim King/13 喜马拉雅`
- Podcast 根目錄的第一層資料夾 = 一個節目；其下所有子資料夾中的支援音訊檔 = 單集。
- 每批最多處理 10,000 個目錄項目、10,000 個新增／更新項目或 10,000 個資料夾，單批安全時限提高至 20,000 秒。
- 單個檔案最多嘗試 20 次；驗證及權限錯誤會立即停止。
- 路徑、大小及修改時間未變更時，增量掃描會跳過該項目。
- 不自動刪除來源中已不存在的曲目或單集。

## 曲庫同步與封面快取同步

- App 啟動時先讀取本機 IndexedDB 摘要，再向 D1 `/api/catalog/home` 取得四個分類的版本號與筆數；進入 tracks、folders、shows 或 episodes 時，才按分類核對版本，必要時以每頁最多 500 筆更新本機目錄快取。
- App 從背景回到前景時，透過 `visibilitychange` 重新取得 D1 摘要，並以 15 秒節流避免短時間重複請求。版本或筆數有變更的分類會失效；目前正在瀏覽或先前已載入的分類立即重新同步，從未載入的分類則在首次進入時同步。不使用固定輪詢、WebSocket 或跨裝置傳送 IndexedDB 資料。若另一裝置在此 App 持續位於前景時修改 D1，不會即時推送，須等本 App 下次啟動或回到前景時核對。
- Music／Podcast 的一般批次掃描在每批收尾時更新當前 App 對應分類；完整重掃自動續批期間不觸發中間批次重同步，只在最後一批完成或暫停後更新。Music 對應 tracks／folders，Podcast 對應 shows／episodes。單首索引修復、路徑移轉也會依 D1 分類版本更新本機目錄。
- Android 原生 WebView 在目錄版本變更時，額外取得目前仍被曲目、Podcast 節目／單集及收聽進度引用的封面 SHA-256 清單，刪除本機 `artworks` store 中已無引用的封面 Blob。正在播放或仍在佇列中的封面會保留；每裝置獨立保存，不會把封面 Blob 跨裝置同步。64 MiB LRU 上限仍是最後一道容量保護。
- 封面清理只作用於 Android 本機 IndexedDB，不刪除 R2 物件；不會下載、搬移或持久化原始音訊。Web／PWA 的封面仍使用既有 Artwork API HTTP 快取策略。

- VPS Alist CORS：正式版與 Preview 的跨域來源、方法及標頭設定見 [docs/OPENLIST-CORS.md](docs/OPENLIST-CORS.md)。

## 專案結構

- `pages/`：Cloudflare Pages 靜態網站。
- `pages/assets/brand/frame-audio-mark.svg`：FRAME Audio 唯一品牌標誌，以黑色圓角底與六根紫色音柱構成；Web 側欄、首頁主視覺、瀏覽器 favicon 共用同一份 SVG，Android launcher／通知圖示使用同構的原生 Vector Drawable。
- `functions/`：Cloudflare Pages Functions，同源 API。
- `migrations/`：D1 資料表結構。
- `indexer/`：獨立的 Mac 本機唯讀索引器原型。
- `android/`：Android 原生 WebView 外殼，沿用現有 Web 版與 Access 登入。
- `schemas/`：Music / Podcasts JSON 資料契約。
- `docs/`：架構、部署與產品規格。

## PWA 安裝與快取邊界

- 網站共用同一份 HTML／CSS／JavaScript 播放器；PWA 不另寫一套 UI，也不改動 Music、Podcasts、播放佇列、續播、掃描、統計或 D1／R2 資料契約。
- `pages/manifest.webmanifest` 定義 FRAME Audio 的獨立視窗、啟動畫面顏色與黑底六根紫色音柱圖示；`pages/sw.js` 負責快取應用程式外殼。
- Service Worker 只預載及更新網站 HTML／CSS／JavaScript／品牌圖示等同源靜態資源。所有 `/api/` 請求、Cloudflare Access 驗證、Artwork API、跨來源請求、HTTP Range，以及 `request.destination` 為 `audio`／`video` 的媒體請求都明確旁路，不進入 Cache Storage。
- **字體：** Audio 使用與 FRAME Reader 相同的 Noto Sans TC Variable Font（100–900）。Audio 透過同源 Pages Function 串流 Reader Repository 固定 Commit `f526b8817a4de8fa4c1bac53db6db03247f413d0` 的字體檔，避免在兩個 Repository 重複保存約 11.4 MiB 二進位檔；瀏覽器只請求 Audio 自己的字體路徑。Service Worker 將字體存入獨立穩定 Cache Storage `frame-audio-fonts-v1`，先查本機、未命中才下載；一般 PWA shell 更新不會清除此快取。字體重新換版才更新 URL 版本。授權文件見 [Noto Sans TC OFL](pages/assets/licenses/NotoSansTC-OFL.txt)。
- 離線時可載入已快取的網站外殼；曲庫資料仍依現有 IndexedDB／D1 設計處理。PWA 不代表可離線串流原始音訊，也不會把音訊下載至 Cloudflare。瀏覽器自己的 HTTP 媒體快取仍取決於最終音源回應標頭，Service Worker 旁路不等於瀏覽器 HTTP cache 已停用。
- 安裝方式由瀏覽器／作業系統提供：Chrome／Edge 使用安裝功能；iPhone／iPad 使用 Safari 的「加入主畫面」並以網頁 App 開啟；macOS 可由 Safari 加入 Dock 或使用 Chromium 瀏覽器安裝。
- Android 原生 WebView 外殼先保留，繼續提供目前的 JavaScript bridge、原生 MediaSession 與 Foreground Service。從 Chrome 安裝的 PWA 是獨立 App 儲存環境，不與 WebView 的 CookieManager 或原生 MediaPlaybackService 共用；必須分別驗收 Access 登入、背景播放、鎖屏與耳機控制後，才決定是否調整原生外殼定位。
- 像素一致性以同一份 UI 原始碼、相同 viewport／縮放比例與相同字型環境為目標；作業系統字型光柵化、系統安全區、瀏覽器版本與螢幕 DPI 仍可能產生平台差異，不能宣稱不同設備的實體像素必然完全相同。對照規格見 [PWA 與視覺一致性驗收](docs/PWA-AND-VISUAL-PARITY.md)。

## 原始音訊串流與保護邊界

- 播放使用 HTML5 Audio 直接設定 Alist／OpenList 回傳的 `raw_url`；瀏覽器跟隨來源跳轉並由媒體引擎緩衝、解碼。Cloudflare Pages 不代理整段音訊，應保留這條低延遲直連串流路徑。
- 下一首預載保留既有策略：目前曲目剩餘約 30 秒時先取得下一首檔案資訊，建立 `Audio()` 並使用 `preload="auto"`；切換或取消時釋放預載元素。這是播放器的暫時性媒體預熱，不是離線下載功能；預載份量由瀏覽器／媒體引擎決定。
- 應用程式不把原始音訊 bytes、Blob 或 ArrayBuffer 寫入 IndexedDB、Cache Storage、localStorage 或 OPFS。IndexedDB `frame-audio-catalog` 保存 tracks、folders、shows、episodes 與 meta 目錄資料，並以獨立 `artworks` store 保存封面 Blob；封面快取只在 Android 原生 WebView 啟用，單張最多 2 MiB、總量最多 64 MiB，採 LRU 淘汰。Web／PWA 繼續使用 Artwork API 的一年期私有 HTTP 快取；任何端都不建立音訊原始檔儲存區。播放佇列、進度、歌單和偏好只保存使用者狀態。
- 封面與原始音訊分開處理。R2 artwork 使用內容雜湊去重，GET 回應目前允許一年期私有 HTTP 快取；封面不是原始媒體，不受音訊禁止持久化規則限制。
- HTMLAudioElement 的 `src` 不是 `fetch()`，前端不能單獨替其媒體請求指定 `cache: "no-store"`。最終 200／206 音訊回應的快取行為由 302／307 跳轉後的 Alist／OpenList／CDN 回應標頭決定。對可控制的來源，應在**最終媒體回應**設定 `Cache-Control: private, no-store, max-age=0`；只在最初 302 回應設定標頭不足以保證最終音訊 bytes 不被瀏覽器 HTTP cache 保存。
- Web／PWA 無法覆寫第三方最終音源的快取標頭，因此不能宣稱所有來源均已做到瀏覽器層級零快取。PWA Service Worker 明確旁路 audio／video、Range、API 與跨來源請求；Android WebView 則清除既有 HTTP cache 並使用 `LOAD_NO_CACHE`。Android 原生端的封面改由 `artworks` IndexedDB store 獨立持久化，因此不必重新開啟全域 HTTP cache；DOM Storage／IndexedDB 的曲庫與使用者資料及封面快取均可保留。

## 部署

- GitHub Repository：`KimKingv2/frame-audio`
- Production branch：`main`
- Preview branch：`cf-preview`
- Pages Root directory：留空
- Build command：留空
- Build output directory：`pages`

正式環境與 Preview 環境各自保留 `DB`、`ARTWORKS` bindings。上游自動登入先在 Preview 部署：設定共用 KV namespace `media-platform-auth-cache`（binding `MEDIA_AUTH_TOKEN_CACHE`）、`FRAME_AUDIO_API_ADMIN_TOKEN` 及三個來源各自的帳密 Secrets／`*_API_BASE_URL` Variables；其他媒體專案可綁定同一 namespace，並遵循相同 Token 快取鍵與 `Client-Id` 規格。全部測試通過後才遷移 Production。Access 必須保護 `frame-audio.pages.dev` 與 `*.frame-audio.pages.dev`。詳細步驟見 [docs/CLOUDFLARE-STORAGE.md](docs/CLOUDFLARE-STORAGE.md)。

新增或修改環境變數及 Secret 後，必須觸發一次新的 Pages 部署，新的設定才會注入該部署。請確認 Secret 設定在正確的環境（Production 或 Preview），再重新部署對應分支。

## Android App

- Android 工程位於 `android/`，以 WebView 載入正式 Web 版，不複製曲庫或音訊到 App。
- Android launcher 與 Web 使用同一套黑底六根紫色音柱標誌；Android 使用原生 Vector Drawable，Web 使用 SVG。
- Cloudflare Access 登入仍由 WebView 處理，Cookie 保存在 App 的 WebView 儲存區。
- GitHub Actions 的 **Android APK** 工作流程會建立 Debug APK，Artifact 名稱為 `frame-audio-android-debug-apk`，保留 14 天。
- Android 原生 `MediaPlaybackService` 已接入 Foreground Service／MediaSession，提供鎖屏與通知欄媒體資訊及播放控制；Android 返回鍵依網站 UI 層級返回，Music 根層可退到桌面並保留背景播放。從 Android 最近使用清單滑除 App 時會清除媒體服務與通知。音訊仍由 WebView HTML5 Audio 直接串流，不另行建立播放器音檔副本；WebView 啟動時清除 HTTP cache 並使用 `LOAD_NO_CACHE`，DOM Storage／IndexedDB 仍啟用。此設定可能令封面 HTTP cache 在原生 WebView 內不被重用；最終音源回應標頭仍由上游控制。系統媒體控制與背景播放仍待實機驗收。建置與限制見 [android/README.md](android/README.md)。

## 播放延遲診斷

- 保留 Alist／OpenList API 取得檔案資訊、瀏覽器直接播放 `raw_url` 的架構，不改成 WebDAV，也不加入雲盤心跳。
- 播放診斷會分別記錄檔案資訊請求、Pages 上游 API 耗時、瀏覽器音訊載入里程碑，以及下一首預取緩衝狀態。
- 操作與指標解讀見 [docs/PLAYBACK-LATENCY-DIAGNOSTICS.md](docs/PLAYBACK-LATENCY-DIAGNOSTICS.md)。

## 連線速度測試

- `/playback-diagnostic.html` 列出四個來源，可自由勾選 2～4 個（包含一次測試全部四個）；載入頁面、讀取設定與勾選不會連接任何來源或中國移動雲盤。
- 只有按下「開始測試」後，才會依序測試被勾選的來源；未選的來源不會收到 API 請求。測試最多讀取 64 KiB，不播放歌曲、不掃描曲庫，也不寫入 D1／R2。

- 四個來源設定、活動來源隔離、LAN 帳號密碼登入及 IP 可見性說明見 [docs/MULTI-OPENLIST-SOURCES.md](docs/MULTI-OPENLIST-SOURCES.md)。

## VPS Alist endpoint

The canonical VPS Alist API base URL for this deployment is `https://drive.66888777.xyz`.
Set `ALIST_VPS_API_BASE_URL` to this URL separately in the Cloudflare Pages Preview and Production environments. Keep the existing upstream account credentials in Cloudflare Secrets; do not commit credentials or tokens.
