import { error, json, readJson, requireAdmin } from "../../../../_lib/api.js";
import { disconnect139, import139Authorization, Provider139Error } from "../../../../_lib/139-cloud.js";

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    if (new URL(origin).origin !== new URL(request.url).origin) return false;
  } catch { return false; }
  const fetchSite = request.headers.get("sec-fetch-site");
  return !fetchSite || fetchSite === "same-origin";
}

function mapFailure(cause) {
  if (cause instanceof Provider139Error) {
    return json({ error: { code: cause.code, message: cause.message } }, cause.status);
  }
  return error("中國移動雲盤 139 連線失敗，請稍後再試。", 502);
}

export async function onRequest({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!sameOrigin(request)) return error("139 授權匯入只允許從 FRAME Music 同源頁面發出。", 403);

  if (request.method === "DELETE") {
    try {
      return json(await disconnect139(env));
    } catch (cause) {
      return mapFailure(cause);
    }
  }

  if (request.method !== "POST") {
    return error("此端點只接受 POST 或 DELETE。", 405);
  }

  const contentType = (request.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return error("只接受 application/json。", 415);

  let body;
  try { body = await readJson(request, 12288); }
  catch (cause) { return error(cause.message || "授權匯入資料格式錯誤。", 400); }

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || typeof body.authorization !== "string") {
    return error("匯入資料只能包含 authorization 欄位。", 400);
  }

  try {
    return json(await import139Authorization(env, body.authorization));
  } catch (cause) {
    return mapFailure(cause);
  }
}
