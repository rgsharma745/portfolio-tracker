// Renders the app icons in public/icons/ and public/favicon.ico (the ₹ brand mark) with headless Chromium.
// Run after changing the design: `node scripts/make-icons.mjs`. The PNGs are committed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { webDir } from './load-env.mjs';

const BLUE = '#0052ff';
const outDir = resolve(webDir, 'public/icons');
const faviconPath = resolve(webDir, 'public/favicon.ico');
// Browser tab sizes packed into favicon.ico (circle, like the 192/512 icons).
const FAVICON_SIZES = [16, 32, 48];
const fontDir = resolve(webDir, 'node_modules/@fontsource-variable/inter/files');

// name, size, shape, glyph size as a share of the icon
const ICONS = [
  ['icon-192.png', 192, 'circle', 0.56],
  ['icon-512.png', 512, 'circle', 0.56],
  // Maskable: full bleed; the launcher crops to its own shape, so keep the glyph in the middle 60%.
  ['maskable-512.png', 512, 'square', 0.42],
  // iOS rounds the corners itself and shows transparency as black.
  ['apple-touch-icon.png', 180, 'square', 0.5],
];

function page(size, shape, glyph) {
  const radius = shape === 'circle' ? '50%' : '0';
  return `<!doctype html><html><head><style>
    @font-face { font-family: Inter; font-weight: 100 900;
      src: url('file://${fontDir}/inter-latin-ext-wght-normal.woff2') format('woff2'),
           url('file://${fontDir}/inter-latin-wght-normal.woff2') format('woff2'); }
    html, body { margin: 0; background: transparent; }
    div { width: ${size}px; height: ${size}px; border-radius: ${radius}; background: ${BLUE};
      color: #fff; display: grid; place-items: center;
      font: 600 ${Math.round(size * glyph)}px/1 Inter, sans-serif; }
  </style></head><body><div>₹</div></body></html>`;
}

async function render(browser, size, shape, glyph, path) {
  const tab = await browser.newPage({ viewport: { width: size, height: size } });
  try {
    await tab.setContent(page(size, shape, glyph));
    await tab.evaluate(() => document.fonts.ready);
    return await tab.screenshot({ path, omitBackground: shape === 'circle' });
  } finally {
    await tab.close();
  }
}

// An ICO file whose images are PNGs (supported by every current browser).
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(([size, png]) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...pngs.map(([, png]) => png)]);
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  await Promise.all(
    ICONS.map(async ([name, size, shape, glyph]) => {
      await render(browser, size, shape, glyph, resolve(outDir, name));
      console.log(`make-icons: ${name}`);
    }),
  );
  const pngs = await Promise.all(
    FAVICON_SIZES.map(async (size) => [size, await render(browser, size, 'circle', 0.62)]),
  );
  writeFileSync(faviconPath, ico(pngs));
  console.log('make-icons: favicon.ico');
} finally {
  await browser.close();
}
