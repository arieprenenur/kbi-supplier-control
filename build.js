const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = __dirname;
const output = path.join(root, 'dist');
const sourcePath = path.join(root, 'internal_kbi_control_receiving_system.html');
const supplierSourcePath = path.join(root, 'portal_supplier_pt_kbi.html');

function stripMarkedBlock(html, start, end, replacement = '') {
  const expression = new RegExp(
    `${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
    'g'
  );
  const result = html.replace(expression, replacement);
  if (result === html) throw new Error(`Build marker not found: ${start}`);
  return result;
}

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function insideRoundedRect(x, y, left, top, right, bottom, radius) {
  const nearestX = Math.max(left + radius, Math.min(x, right - radius));
  const nearestY = Math.max(top + radius, Math.min(y, bottom - radius));
  const dx = x - nearestX;
  const dy = y - nearestY;
  return dx * dx + dy * dy <= radius * radius;
}

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function makeIcon(size) {
  const scale = size / 512;
  const pixels = Buffer.alloc(size * size * 4);
  const polygons = [
    [[8, 26], [33, 16], [33, 84], [8, 74], [17, 50]],
    [[38, 14], [57, 6], [57, 94], [38, 86]],
    [[63, 6], [82, 14], [82, 86], [63, 94]],
    [[87, 16], [112, 26], [103, 50], [112, 74], [87, 84]]
  ].map((polygon) => polygon.map(([x, y]) => [(56 + x * 3.33) * scale, (86 + y * 3.33) * scale]));

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      pixels[offset] = 15;
      pixels[offset + 1] = 23;
      pixels[offset + 2] = 42;
      pixels[offset + 3] = 255;
    }
  }

  const left = 44 * scale;
  const top = 44 * scale;
  const right = 468 * scale;
  const bottom = 468 * scale;
  const radius = 84 * scale;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!insideRoundedRect(x + 0.5, y + 0.5, left, top, right, bottom, radius)) continue;
      const offset = (y * size + x) * 4;
      pixels[offset] = 255;
      pixels[offset + 1] = 255;
      pixels[offset + 2] = 255;
    }
  }

  for (const polygon of polygons) {
    const minX = Math.max(0, Math.floor(Math.min(...polygon.map(([x]) => x))));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(...polygon.map(([x]) => x))));
    const minY = Math.max(0, Math.floor(Math.min(...polygon.map(([, y]) => y))));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(...polygon.map(([, y]) => y))));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (!insidePolygon(x + 0.5, y + 0.5, polygon)) continue;
        const offset = (y * size + x) * 4;
        pixels[offset] = 244;
        pixels[offset + 1] = 42;
        pixels[offset + 2] = 0;
      }
    }
  }

  const scanlines = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    pixels.copy(scanlines, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(scanlines)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function build() {
  let internalHtml = fs.readFileSync(sourcePath, 'utf8');
  internalHtml = stripMarkedBlock(internalHtml, '/* KBI_LOCAL_MOCK_DATA_START */', '/* KBI_LOCAL_MOCK_DATA_END */');
  internalHtml = stripMarkedBlock(
    internalHtml,
    '/* KBI_LOCAL_MOCK_RPC_START */',
    '/* KBI_LOCAL_MOCK_RPC_END */',
    "return Promise.reject(new Error('Mode database lokal tidak tersedia pada versi produksi.'));"
  );

  let supplierHtml = fs.readFileSync(supplierSourcePath, 'utf8');
  supplierHtml = stripMarkedBlock(
    supplierHtml,
    '/* KBI_LOCAL_SUPPLIER_DATA_START */',
    '/* KBI_LOCAL_SUPPLIER_DATA_END */'
  );
  supplierHtml = stripMarkedBlock(
    supplierHtml,
    '/* KBI_LOCAL_SUPPLIER_RPC_START */',
    '/* KBI_LOCAL_SUPPLIER_RPC_END */',
    "return Promise.reject(new Error('Mode database lokal tidak tersedia pada versi produksi.'));"
  );
  supplierHtml = stripMarkedBlock(
    supplierHtml,
    '<!-- KBI_LOCAL_SUPPLIER_DEMO_START -->',
    '<!-- KBI_LOCAL_SUPPLIER_DEMO_END -->'
  );
  supplierHtml = stripMarkedBlock(
    supplierHtml,
    '/* KBI_LOCAL_SUPPLIER_DEMO_FUNCTION_START */',
    '/* KBI_LOCAL_SUPPLIER_DEMO_FUNCTION_END */'
  );

  function addPwaLinks(html, manifestPath) {
    const pwaLinks = [
      `<link rel="manifest" href="${manifestPath}" />`,
      '<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />',
      '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />',
      '<meta name="apple-mobile-web-app-capable" content="yes" />',
      '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />'
    ].join('\n  ');
    if (!html.includes('</head>')) throw new Error('HTML head closing tag not found.');
    return html.replace('</head>', `  ${pwaLinks}\n</head>`)
      .replace(/\r\n/g, '\n')
      .replace(/^[\t ]+$/gm, '');
  }
  internalHtml = addPwaLinks(internalHtml, '/internal.webmanifest');
  supplierHtml = addPwaLinks(supplierHtml, '/manifest.webmanifest');

  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(path.join(output, 'icons'), { recursive: true });
  fs.writeFileSync(path.join(output, 'index.html'), supplierHtml);
  fs.writeFileSync(path.join(output, 'kbi.html'), internalHtml);
  const pwaManifest = (name, shortName, startUrl, description) => ({
    name,
    short_name: shortName,
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#0F172A',
    theme_color: '#0F172A',
    description,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
    ]
  });
  fs.writeFileSync(path.join(output, 'manifest.webmanifest'), JSON.stringify(pwaManifest(
    'KBI Supplier Portal',
    'KBI Supplier',
    '/',
    'Portal Supplier Delivery Note dan Kanban — PT. Kyoraku Blowmolding Indonesia'
  ), null, 2));
  fs.writeFileSync(path.join(output, 'internal.webmanifest'), JSON.stringify(pwaManifest(
    'KBI Internal Control & Receiving',
    'KBI Internal',
    '/kbi.html',
    'Internal PPC, Master Part, dan Warehouse Receiving — PT. Kyoraku Blowmolding Indonesia'
  ), null, 2));
  fs.writeFileSync(path.join(output, 'sw.js'), `const CACHE_NAME = 'kbi-shell-v2';
const SHELL_FILES = ['/', '/kbi.html', '/manifest.webmanifest', '/internal.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('kbi-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, response.clone()));
        return response;
      }).catch(() => caches.match(url.pathname))
    );
    return;
  }

  if (SHELL_FILES.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
  }
});
`);
  fs.writeFileSync(path.join(output, 'icons', 'icon-192.png'), makeIcon(192));
  fs.writeFileSync(path.join(output, 'icons', 'icon-512.png'), makeIcon(512));
  fs.writeFileSync(path.join(output, 'icons', 'apple-touch-icon.png'), makeIcon(180));

  console.log(`Production app built in ${path.relative(root, output)}.`);
}

build();
