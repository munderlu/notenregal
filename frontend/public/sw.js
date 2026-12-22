const SHELL_CACHE = 'notenregal-shell-v1';
const DATA_CACHE = 'notenregal-content-v1';
const SHELL_URLS = [
    '/', '/index.html', '/favicon.ico', '/app.webmanifest',
    '/apple-touch-icon.png', '/pwa-icon-192.png', '/pwa-icon-512.png',
];

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(SHELL_CACHE);
        await cache.addAll(SHELL_URLS);

        const html = await (await cache.match('/index.html')).text();
        const assets = [...html.matchAll(/(?:src|href)=["']([^"']*\/assets\/[^"']+)["']/g)]
            .map(match => new URL(match[1], self.location.origin).href);
        await cache.addAll(assets);

        const stylesheets = assets.filter(url => url.endsWith('.css'));
        const fonts = new Set();
        for (const stylesheet of stylesheets) {
            const css = await (await cache.match(stylesheet)).text();
            for (const match of css.matchAll(/url\(["']?([^)"']+)["']?\)/g)) {
                const url = new URL(match[1], stylesheet);
                if (url.origin === self.location.origin) fonts.add(url.href);
            }
        }
        await Promise.allSettled([...fonts].map(url => cache.add(url)));
    })());
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys => Promise.all(
            keys.filter(key => ![SHELL_CACHE, DATA_CACHE].includes(key)).map(key => caches.delete(key)),
        )),
    );
    self.clients.claim();
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
        if (url.pathname.startsWith('/api/auth/')) return;
        event.respondWith((async () => {
            const cache = await caches.open(DATA_CACHE);
            try {
                const response = await fetch(request);
                if (response.ok) await cache.put(request, response.clone()).catch(() => {});
                if (response.status >= 500 || response.status === 408) {
                    return (await cache.match(request)) || response;
                }
                return response;
            } catch {
                return (await cache.match(request)) || Response.error();
            }
        })());
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const response = await fetch(request);
                if (response.ok) {
                    const cache = await caches.open(SHELL_CACHE);
                    await cache.put('/index.html', response.clone()).catch(() => {});
                }
                return response;
            } catch {
                return (await caches.match('/index.html')) || Response.error();
            }
        })());
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
            const response = await fetch(request);
            if (response.ok) await cache.put(request, response.clone()).catch(() => {});
            return response;
        } catch {
            return Response.error();
        }
    })());
});
