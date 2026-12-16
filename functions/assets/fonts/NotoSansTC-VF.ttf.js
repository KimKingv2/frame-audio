const FONT_SOURCE_URL = "https://raw.githubusercontent.com/KimKingv2/frame-ebook/f526b8817a4de8fa4c1bac53db6db03247f413d0/pages/assets/fonts/NotoSansTC-VF.ttf";

export async function onRequest({ request }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: { "Allow": "GET, HEAD", "Cache-Control": "no-store" }
    });
  }

  let upstream;
  try {
    upstream = await fetch(FONT_SOURCE_URL, { method: request.method });
  } catch (_) {
    return new Response("Noto Sans TC font is temporarily unavailable.", {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store"
      }
    });
  }

  if (!upstream.ok) {
    return new Response("Noto Sans TC font source returned HTTP " + upstream.status + ".", {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store"
      }
    });
  }

  const headers = new Headers({
    "Content-Type": "font/ttf",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff"
  });
  const contentLength = upstream.headers.get("Content-Length");
  if (contentLength) headers.set("Content-Length", contentLength);
  const etag = upstream.headers.get("ETag");
  if (etag) headers.set("ETag", etag);

  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: 200,
    headers
  });
}
