// Service worker : permet l'installation et l'ouverture de l'appli sans réseau.
// Change VERSION à chaque mise à jour des fichiers pour forcer le rafraîchissement.
const VERSION = "v60";
const FICHIERS = ["/", "/index.html", "/app.js", "/terrain.js", "/objections.js", "/maj.js", "/lot.js", "/menu.js", "/accueil.js", "/theme.js", "/style.css", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-180.png", "/icon-fonce-180.png", "/icon-fonce.svg", "/manifest-fonce.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Ni le serveur de l'appli (/api/) ni le Google Sheet : toujours en direct
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  // Autres sites (Google, adresses, carte) : en direct, sauf la bibliothèque de carte (unpkg)
  if (url.origin !== self.location.origin && url.hostname !== "unpkg.com") return;
  // Réseau d'abord, cache si hors ligne
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || (e.request.mode === "navigate" ? caches.match("/index.html") : Response.error())))
  );
});

// Notification du matin (envoyée par /api/push)
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { texte: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titre || "Débrief Terrain", {
    body: d.texte || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: d.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((liste) => {
    const ouvert = liste.find((c) => new URL(c.url).origin === self.location.origin);
    if (ouvert) { ouvert.focus(); return ouvert.navigate(url); }
    return self.clients.openWindow(url);
  }));
});
