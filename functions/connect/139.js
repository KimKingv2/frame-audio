import { error, requireAdmin } from "../_lib/api.js";

function safeHeaders(nonce) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; script-src 'nonce-" + nonce +
      "'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  };
}

export async function onRequestGet({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const transferNonce = new URL(request.url).searchParams.get("nonce") || "";
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(transferNonce)) {
    return error("連線轉移碼缺失或格式不正確，請從 Firefox 擴充套件重新開始。", 400);
  }

  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>連結中國移動雲盤 139 | FRAME Music</title>
<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#0d0b12;color:#f0eaf5}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box}
main{width:min(520px,100%);box-sizing:border-box;border:1px solid #382e45;border-radius:18px;background:#15121b;padding:28px}
.brand{font-size:10px;letter-spacing:.18em;color:#b49bc9;font-weight:700}
h1{font-size:22px;margin:12px 0}
p{color:#b8afc3;line-height:1.65}
#status{margin-top:18px;padding:12px 14px;border-radius:10px;background:#211b2a;color:#ddcff0;min-height:24px;font-size:13px}
small{display:block;margin-top:18px;color:#8e8499;line-height:1.6}
</style>
</head>
<body>
<main>
<div class="brand">FRAME MUSIC</div>
<h1>連結中國移動雲盤 139</h1>
<p>這個頁面只接收 Firefox 擴充套件從你已登入的 139 官網分頁擷取的 Authorization，並透過目前的 Cloudflare Access 工作階段送到 FRAME Music。授權會先做唯讀驗證，再以 AES-256-GCM 加密保存。</p>
<div id="status" role="status" aria-live="polite">等待 Firefox 擴充套件傳送授權……</div>
<small>不要把授權值貼入聊天、網址或剪貼簿。本頁不會顯示或保存瀏覽器中的明文授權。</small>
</main>
<script nonce="${nonce}">
(() => {
  const status = document.getElementById("status");
  const transferNonce = new URL(location.href).searchParams.get("nonce") || "";
  let importing = false;
  const validNonce = /^[A-Za-z0-9_-]{16,128}$/.test(transferNonce);

  function report(success, code, displayLabel) {
    window.postMessage({
      source: "kim-provider-page",
      type: "IMPORT_RESULT",
      nonce: transferNonce,
      success,
      code: code || "",
      displayLabel: displayLabel || ""
    }, location.origin);
  }

  if (!validNonce) {
    status.textContent = "連線轉移碼無效，請從擴充套件重新開始。";
    return;
  }

  window.addEventListener("message", async (event) => {
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      !event.data ||
      event.data.source !== "kim-provider-extension" ||
      event.data.type !== "IMPORT_139_AUTHORIZATION" ||
      event.data.nonce !== transferNonce ||
      importing ||
      typeof event.data.authorization !== "string"
    ) return;

    importing = true;
    let authorization = event.data.authorization;
    if (!authorization || authorization.length > 8192) {
      authorization = "";
      status.textContent = "收到的授權資料無效，請重新擷取。";
      report(false, "INVALID_AUTHORIZATION", "");
      importing = false;
      return;
    }

    status.textContent = "正在驗證 139 授權並安全保存……";
    try {
      const response = await fetch("/v1/139/authorization/import", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ authorization })
      });
      authorization = "";
      let result = {};
      try { result = await response.json(); } catch {}

      if (!response.ok || result.status !== "connected") {
        const code = String(result?.error?.code || result?.code || "IMPORT_FAILED").slice(0, 64);
        status.textContent = String(result?.error?.message || result?.message ||
          "連線未完成，請回到擴充套件重新嘗試。").slice(0, 240);
        report(false, code, "");
        importing = false;
        return;
      }

      const label = String(result.account?.displayLabel || "中國移動雲盤 139").slice(0, 64);
      status.textContent = "已連結：" + label + "。返回 FRAME Music，重新開啟「連線設定」即可讀取最新狀態，再選擇 139 作為活動來源。";
      report(true, "", label);
    } catch {
      authorization = "";
      status.textContent = "無法連接 FRAME Music API，請確認 Cloudflare Access 登入狀態後重試。";
      report(false, "NETWORK_ERROR", "");
      importing = false;
    }
  });
})();
</script>
</body>
</html>`;

  return new Response(html, { status: 200, headers: safeHeaders(nonce) });
}
