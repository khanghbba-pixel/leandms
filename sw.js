// Service worker của LeanDMS: lưu sẵn giao diện (HTML, CSS, JS, biểu tượng) để mở nhanh và cài như app.
// KHÔNG lưu dữ liệu nghiệp vụ: mọi yêu cầu tới Supabase đi thẳng ra mạng (dữ liệu cá nhân của khách không nằm trong bộ nhớ đệm).
// Đổi VERSION mỗi lần phát hành để máy người dùng tải bản mới.
const VERSION = 'leandms-1.1.11';
// Giao diện cố định; file CSS / JS lấy từ index.html lúc cài (đúng số ?v=, không phải ghi tay)
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const shellFromIndex = async () => {
  try {
    const html = await (await fetch('index.html', { cache: 'reload' })).text();
    // Bỏ js/ntk-data.js (dữ liệu thật chỉ có trên máy, không lưu vào bộ nhớ đệm)
    return [...html.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('js/ntk-data'));
  } catch (_) { return []; }
};
const CDN = ['https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    const list = [...SHELL, ...(await shellFromIndex())];
    await Promise.all(list.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('leandms-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && !CDN.includes(url.origin)) return;
  if (same && url.searchParams.has('chk')) return; // kiểm tra bản mới (js/app.js): đi thẳng ra mạng, không lưu // Supabase và mọi nơi khác: không can thiệp
  // Mở trang: trả ngay bản đã lưu (mở app tức thì, không chờ mạng), đồng thời tải bản mới về để lần mở sau dùng.
  // Khi phát hành bản mới (đổi VERSION), service worker mới tự cài rồi trang tự tải lại (xem js/app.js).
  // Chỉ trang app (./ hoặc ./index.html) mới trả bản đã lưu; trang khác cùng tên miền (vd landing/) đi thẳng ra mạng
  const appPath = new URL('./', self.location).pathname;
  if (req.mode === 'navigate' && url.pathname !== appPath && url.pathname !== appPath + 'index.html') return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match('index.html');
      const net = fetch(req).then(r => { if (r.ok) c.put('index.html', r.clone()); return r; });
      if (hit) { e.waitUntil(net.catch(() => null)); return hit; }
      return net.catch(() => caches.match('index.html'));
    })());
    return;
  }
  // File tĩnh: trả bản đã lưu ngay, đồng thời tải bản mới ở nền (bản 7.0). Lỡ sửa file mà quên đổi ?v= hoặc VERSION
  // thì lần mở sau vẫn có bản mới, không kẹt bản cũ mãi. File trên CDN đã ghim đúng phiên bản nên không cần tải lại
  e.respondWith((async () => {
    const hit = await caches.match(req);
    const net = fetch(req).then(r => {
      if (r.ok && (same || r.type === 'cors')) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); }
      return r;
    });
    if (hit) { if (same) e.waitUntil(net.catch(() => null)); return hit; }
    return net;
  })());
});
