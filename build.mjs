// Builds the website from content/content.json into dist/. Run: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createSite, slugOk, imageOk } from './render.mjs';

const data = JSON.parse(fs.readFileSync('content/content.json', 'utf8'));
const OUT = 'dist';

// Width and height of a webp, png or jpg file, so pages never jump while loading
function size(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >>> 14) & 0x3fff) + 1]; }
    return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  }
  if (b.readUInt16BE(0) === 0xffd8) for (let i = 2; i < b.length - 9;) {
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error(`Cannot read the size of ${file}`);
}

const images = {}, icons = {};
for (const f of fs.readdirSync('static/images').sort()) {
  const name = f.endsWith('.webp') ? f.slice(0, -5) : f;
  if (!imageOk(name)) { console.warn(`Skipped image with an unusable name: ${f}`); continue; }
  images[name] = size(`static/images/${f}`);
}
for (const f of fs.readdirSync('icons').sort()) icons[f.replace('.svg', '')] = fs.readFileSync(`icons/${f}`, 'utf8').replace(/<!--.*?-->/gs, '').replace(/class="[^"]*"/, 'class="icon" aria-hidden="true"').replace(/\s+/g, ' ').trim();

const seen = new Set();
for (const p of [...data.pages, ...data.posts]) {
  if (p.slug !== '' && !slugOk(p.slug)) throw new Error(`Page address not allowed: ${p.slug}`);
  if (seen.has(p.slug)) throw new Error(`Two pages share the address: ${p.slug || 'home'}`);
  seen.add(p.slug);
}
if (!seen.has('')) throw new Error('There is no home page');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync('static', OUT, { recursive: true });
const write = (f, s) => { fs.mkdirSync(path.dirname(`${OUT}/${f}`), { recursive: true }); fs.writeFileSync(`${OUT}/${f}`, s); };

const web = createSite(data, { images, icons });
const all = [...web.pages, ...web.posts];
for (const p of all) write(p.slug ? `${p.slug}/index.html` : 'index.html', web.page(p.slug));
write('404.html', web.missing(process.env.BASE || '/')); // GitHub Pages serves the site from a subfolder
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${data.site.url}/sitemap.xml\n`);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map(p => `<url><loc>${data.site.url}/${p.slug ? p.slug + '/' : ''}</loc></url>`).join('\n')}\n</urlset>\n`);
write('version.json', JSON.stringify({ commit: process.env.GITHUB_SHA || '' }));
if (fs.existsSync('static/admin')) {
  fs.copyFileSync('render.mjs', `${OUT}/admin/render.mjs`);
  write('admin/assets.json', JSON.stringify({ images, icons }));
}
console.log(`Built ${all.length} pages into ${OUT}/`);
