// Publish ONLY at the old app scope. Keep its document URL and storage
// container while sourcing each release from the renamed Pages project.
const root = new URL("./", self.location.href);
if (root.pathname !== "/little-art-studio/")
  throw Error("Wrong installation path");
const source = new URL("/GamesForMyKids/", root);
importScripts(new URL("offline-shell.js", source).href);
const prefix = "little-art-compat-shell-";
const shell = prefix + SHELL_VERSION;
const art = "little-art-studio-art-v1";

async function fromRelease(url) {
  const remote = new URL(url.href.slice(root.href.length), source);
  if (!remote.href.startsWith(source.href)) throw Error("Outside release");
  const response = await fetch(remote, {
    cache: "no-cache",
    redirect: "error",
  });
  if (!response.ok) throw Error("Unavailable release file");
  // A synthetic response keeps relative module and stylesheet references
  // within the installed scope, including on an offline restart.
  return new Response(response.body, {
    headers: {
      "Content-Type":
        response.headers.get("Content-Type") || "application/octet-stream",
    },
  });
}
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shell);
      const files = SHELL_FILES.filter((path) => path !== "./");
      let cursor = 0;
      async function copy() {
        while (cursor < files.length) {
          const url = new URL(files[cursor++], root);
          const response = await fromRelease(url);
          if (
            url.pathname === root.pathname + "index.html" &&
            !(await response.clone().text()).includes(
              "app.js?v=" + SHELL_VERSION,
            )
          )
            throw Error("Incomplete release");
          await cache.put(url.href, response);
        }
      }
      await Promise.all(Array.from({ length: 5 }, copy));
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== shell) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data === "check-release")
    event.ports[0]?.postMessage("release-ready");
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(root.href)) return;
  event.respondWith(
    (async () => {
      const url = new URL(request.url);
      if (request.mode === "navigate")
        return (await caches.open(shell)).match(
          new URL("index.html", root).href,
        );
      const retry = url.searchParams.has("imageRetry");
      url.searchParams.delete("imageRetry");
      const artwork =
        url.pathname.startsWith(root.pathname + "assets/coloring/") &&
        !url.pathname.endsWith("/catalog.js");
      const cache = await caches.open(artwork ? art : shell);
      const hit = await cache.match(url.href);
      if (hit && !retry) return hit;
      try {
        const response = await fromRelease(new URL(request.url));
        event.waitUntil(cache.put(url.href, response.clone()).catch(() => {}));
        return response;
      } catch (error) {
        if (hit) return hit;
        if (request.destination === "image" && artwork) {
          const previous = await cache.match(url.href, { ignoreSearch: true });
          if (previous) return previous;
        }
        throw error;
      }
    })(),
  );
});
