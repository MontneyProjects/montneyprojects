// MontneyPro service worker: makes the app installable and opens fast. Tries the network first (4 s limit),
// so changes on the site show up right away; falls back to the saved copy when there's no signal.
const CACHE = "montneypro-v84";
const SHELL = ["./", "index.html", "sendq.js", "draft.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "logo-cream.png", "truck.jpg", "flha.html", "pretrip.html", "toolbox.html"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;   // never touch Supabase, Google or form posts
  // Pages, scripts and the manifest always check the site for a newer copy (the site's own 10 min cache was hiding updates).
  const fresh = /\.(html|js|webmanifest)$|\/$/.test(u.pathname);
  // Pages are saved and looked up without the ?part. The home-screen icon opens /app/?source=homescreen and phone pings
  // open /app/?chat=... or ?orders=...; those never matched the saved /app/ page, so on one bar the app sat on a blank
  // screen waiting for the network instead of opening from the phone after 4 s.
  const key = r.mode === "navigate" ? u.origin + u.pathname : r;
  const net = fetch(fresh ? new Request(r, { cache:"no-cache" }) : r).then(res => {
    if (res.ok && u.pathname.startsWith("/app/")) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
    return res;
  });
  net.catch(() => {}); // the race below handles failures; this just keeps the console quiet
  const fallback = () => caches.match(key).then(m => m || caches.match("index.html"));
  // On one bar the network can hang for a minute with no error. After 4 s, use the saved copy if there is one;
  // the network answer still updates the saved copy for next time. No saved copy: keep waiting on the network.
  const slow = new Promise(ok => setTimeout(ok, 4000)).then(() => caches.match(key)).then(m => m || net);
  e.respondWith(Promise.race([net, slow]).catch(fallback));
});

// Phone pings: chat messages and daily reminders.
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
    const looking = d.tag && d.tag.startsWith("chat-") && wins.some(w => w.focused && w.url.includes("chat=" + d.tag.slice(5)));
    // Skip the banner if they're already looking at that chat. Not on iPhones and iPads: Safari turns off a site's
    // notifications for good when a ping arrives and nothing is shown, so after a few chats with the app open, that
    // phone stopped getting chat pings and reminders. There the banner is shown and taken away right after.
    const apple = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent);
    if (looking && !apple) return;
    await self.registration.showNotification(d.title || "MontneyPro", {
      body:d.body || "", tag:d.tag || undefined, renotify:!!d.tag && !looking, silent:looking || undefined, icon:"icon-192.png", badge:"icon-192.png", data:{ url:d.url || "/app/" }
    });
    if (looking) { try { (await self.registration.getNotifications({ tag:d.tag })).forEach(n => n.close()); } catch (err) {} return; }
    if (navigator.setAppBadge && d.tag && d.tag.startsWith("chat-")) { try { await navigator.setAppBadge(); } catch (err) {} }
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/app/", self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
    for (const w of wins) if (w.url.includes("/app/")) { await w.focus(); w.postMessage({ type:"open", url }); return; }
    await self.clients.openWindow(url);
  })());
});
