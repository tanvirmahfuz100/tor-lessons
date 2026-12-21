const CACHE_NAME = "tor-shell-v9";
const DOWNLOAD_CACHE = "tor-downloads-v1";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/tokens.css",
  "./css/app.css",
  "./css/mobile.css",
  "./js/app.js",
  "./js/mobile.js",
  "./js/db.js",
  "./js/srs.js",
  "./js/importer.js",
  "./js/exporter.js",
  "./data/index.json",
  "./tor.png"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => ![CACHE_NAME, DOWNLOAD_CACHE].includes(key)).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("message", event => {
  const message = event.data;
  if (message?.type !== "DOWNLOAD_URLS" && message?.type !== "DOWNLOAD_CHAPTER") return;
  event.waitUntil((async () => {
    const cache = await caches.open(DOWNLOAD_CACHE);
    if (message.type === "DOWNLOAD_URLS") {
      if (!Array.isArray(message.urls) || !message.urls.length) throw new Error("No offline download URLs were provided.");
      for (const url of message.urls) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Offline download failed (${response.status}).`);
        await cache.put(url, response);
      }
    } else {
      if (!message.url || !message.chapterId) throw new Error("A pack URL and chapter id are required.");
      const response = await fetch(message.url);
      if (!response.ok) throw new Error(`Offline download failed (${response.status}).`);
      const pack = await response.json();
      const chapter = pack.chapters?.find(item => item.id === message.chapterId);
      if (!chapter) throw new Error("The selected chapter was not found in its learning pack.");

      const chapterUrl = new URL(`./data/offline/${pack.id}/${chapter.id}.json`, self.location.href);
      await cache.put(chapterUrl, new Response(JSON.stringify({ packId: pack.id, chapter }), {
        headers: { "Content-Type": "application/json" }
      }));
      const manifestUrl = new URL(`./data/offline/${pack.id}.json`, self.location.href);
      const previous = await cache.match(manifestUrl);
      const manifest = previous ? await previous.json() : { ...pack, chapters: [] };
      manifest.chapters = [...manifest.chapters.filter(item => item.id !== chapter.id), chapter];
      await cache.put(manifestUrl, new Response(JSON.stringify(manifest), {
        headers: { "Content-Type": "application/json" }
      }));
    }
    event.source?.postMessage({ type: "DOWNLOAD_COMPLETE" });
  })().catch(error => {
    event.source?.postMessage({ type: "DOWNLOAD_FAILED", message: error.message });
  }));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const path = new URL(request.url).pathname;
  if (path.includes("/data/packs/")) {
    event.respondWith(caches.open(DOWNLOAD_CACHE).then(async cache => {
      const saved = await cache.match(request);
      if (saved) return saved;
      try { return await fetch(request); }
      catch { return new Response("This chapter has not been downloaded for offline use.", { status: 503, statusText: "Offline" }); }
    }));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
    }
    return response;
  })));
});
