const CACHE_NAME = "trackflow-static-v3";
const STATIC_ASSET_PREFIXES = ["/_next/static/", "/icons/"];
const IS_LOCALHOST =
  self.location.hostname === "localhost" ||
  self.location.hostname === "127.0.0.1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache private API responses, auth routes, or OAuth redirects
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/login") ||
    url.pathname.startsWith("/register")
  ) {
    return;
  }

  const isStaticAsset = STATIC_ASSET_PREFIXES.some((prefix) =>
    url.pathname.startsWith(prefix)
  );

  // Never serve cached _next JS/CSS chunks on localhost so dev rebuilds appear immediately
  if (IS_LOCALHOST && url.pathname.startsWith("/_next/static/")) {
    return;
  }

  if (isStaticAsset) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Network-first for navigation requests without caching private server data
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => {
        return new Response(
          `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>TrackFlow · Offline</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#09090b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;}
    .card{max-width:420px;border:1px solid #27272a;border-radius:14px;padding:24px;background:#18181b;}
    h1{font-size:18px;margin:0 0 8px;}
    p{font-size:13px;color:#a1a1aa;line-height:1.5;margin:0 0 16px;}
    button{background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:10px 14px;font-size:13px;font-weight:600;cursor:pointer;}
  </style>
</head>
<body>
  <div class="card">
    <h1>You are currently offline</h1>
    <p>Live project data, ticket claiming, and GitHub synchronization require an active server connection. Previously cached static assets remain available.</p>
    <button onclick="location.reload()">Retry Connection</button>
  </div>
</body>
</html>`,
          {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }
        );
      })
    );
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let data = { title: "TrackFlow Notification", body: "", url: "/" };
  try {
    data = Object.assign(data, event.data.json());
  } catch {
    data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body || undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || "trackflow",
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
