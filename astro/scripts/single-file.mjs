// Собирает готовый сайт из dist/ в один HTML-файл, который можно отправить и открыть без интернета.
// Запуск: «Собрать файл для показа.command» или `npm run single`.
// С ключом --palettes добавляет панель выбора палитры («Собрать файл с палитрами.command»).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { paletteSwitcher } from './palette-switcher.mjs';

const withPalettes = process.argv.includes('--palettes');

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, '..', 'Для показа');

const read = (p) => fs.readFileSync(path.join(dist, p), 'utf8');
const dataUri = (p, type) => `data:${type};base64,${fs.readFileSync(path.join(dist, p)).toString('base64')}`;
const pick = (html, re, what) => {
  const m = html.match(re);
  if (!m) throw new Error(`В собранной странице не найдено: ${what}`);
  return m[1];
};
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const setAttrs = (tag, attrs) => {
  let out = tag;
  for (const [name, value] of Object.entries(attrs)) {
    out = out.replace(new RegExp(`\\s${name}(="[^"]*")?(?=[\\s>/])`), '');
    if (value !== null) out = out.replace(/^<\w+/, (m) => `${m} ${name}="${value}"`);
  }
  return out;
};

const largest = (tag) => attr(tag, 'srcset')?.split(',').at(-1).trim().split(/\s+/)[0].replaceAll('&amp;', '&') ?? attr(tag, 'src');
// Каждое фото встраиваем один раз, повторы (например, на другом языке) ссылаются на первое
const embedded = new Map();
const imageType = (url) => (url.endsWith('.svg') ? 'image/svg+xml' : 'image/webp');
const embed = (tag, url) => {
  const clean = setAttrs(tag, { srcset: null, sizes: null, loading: null });
  if (embedded.has(url)) return setAttrs(clean, { src: null, 'data-same': embedded.get(url) });
  embedded.set(url, embedded.size);
  return setAttrs(clean, { src: dataUri(url, imageType(url)), 'data-image': embedded.get(url) });
};

// Внутренние адреса превращаем в #/адрес/#раздел: все страницы лежат в одном файле
const toHash = (html, url) => html
  .replace(/href="(\/(?!_astro)[^"]*)"/g, 'href="#$1"')
  .replace(/href="#(?!\/)([^"]+)"/g, `href="#${url}#$1"`);

function pageOf(html, url) {
  let body = pick(html, /<body[^>]*>([\s\S]*)<\/body>/, 'содержимое страницы').replace(/<script[\s\S]*?<\/script>/g, '');
  // Галерея: сразу вставляем крупную версию, она же откроется на весь экран
  body = body.replace(/(<a\b[^>]*data-photo[^>]*>)([\s\S]*?)(<\/a>)/g, (_, a, inner, end) =>
    setAttrs(a, { href: '#' }) + inner.replace(/<img\b[^>]*>/, (img) => embed(img, attr(a, 'href'))) + end);
  body = body.replace(/<img\b[^>]*\ssrc="\/[^>]*>/g, (img) => embed(img, largest(img)));
  // Метки градиентов в иконках делаем разными на каждой странице: если метка повторяется,
  // браузер берёт первую, а она на скрытой странице, и заливка пропадает
  for (const [, id] of body.matchAll(/<linearGradient\b[^>]*\sid="([^"]+)"/g)) {
    const own = `${id}-${url.replace(/[^\w-]+/g, '-')}`;
    body = body.replaceAll(`id="${id}"`, `id="${own}"`).replaceAll(`url(#${id})`, `url(#${own})`);
  }
  return toHash(body, url);
}

const pages = fs.readdirSync(dist, { recursive: true })
  .filter((f) => path.basename(f) === 'index.html')
  .map((f) => f.replaceAll('\\', '/')) // на Windows в путях обратная черта
  .map((f) => ({ url: `/${path.dirname(f) === '.' ? '' : `${path.dirname(f)}/`}`, html: read(f) }))
  .sort((a, b) => a.url.length - b.url.length);
const home = pages[0].html;
const lang = (html) => pick(html, /<html[^>]*\slang="([^"]+)"/, 'язык');
const title = (html) => pick(html, /<title>([\s\S]*?)<\/title>/, 'заголовок');

const css = [...home.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map((m) => read(attr(m[0], 'href')))
  .concat([...home.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]))
  .join('\n')
  .replace(/,\s*url\([^)]+\.woff\)\s*format\(["']?woff["']?\)/g, '')
  .replace(/url\(["']?(\/[^)"']+\.woff2)["']?\)/g, (_, p) => `url(${dataUri(p, 'font/woff2')})`);

const withGallery = pages.find((p) => p.html.includes('data-photo'));
const scripts = withGallery
  ? [...withGallery.html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
      .map(([, a, code]) => (attr(` ${a}`, 'src') ? read(attr(` ${a}`, 'src')) : code)).join('\n')
  : '';

const router = `
  const pages = [...document.querySelectorAll('[data-page]')];
  document.querySelectorAll('[data-same]').forEach((img) => { img.src = document.querySelector('[data-image="' + img.dataset.same + '"]').src; });
  document.querySelectorAll('[data-photo]').forEach((a) => { a.href = a.querySelector('img').src; });
  function route() {
    const [, url = '/', anchor] = decodeURIComponent(location.hash).match(/^#([^#]*)(?:#(.*))?$/) ?? [];
    const page = pages.find((p) => p.dataset.page === url) ?? pages[0];
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const behavior = page.hidden ? 'instant' : 'auto';
    pages.forEach((p) => { p.hidden = p !== page; });
    document.title = page.dataset.title;
    document.documentElement.lang = page.lang;
    const target = anchor && page.querySelector('[id="' + anchor + '"]');
    if (target) target.scrollIntoView({ behavior });
    else scrollTo({ top: 0, behavior });
  }
  addEventListener('hashchange', route);
  // Повторный щелчок по той же ссылке не меняет адрес, и hashchange не срабатывает
  addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#/"]');
    if (link && link.hash === location.hash && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); route(); }
  });
  route();`;

const html = `<!doctype html>
<html lang="${lang(home)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title(home)}</title>
<link rel="icon" href="${dataUri('favicon.svg', 'image/svg+xml')}">
<style>${css}</style>
</head>
<body>
${pages.map((p) => `<div data-page="${p.url}" lang="${lang(p.html)}" data-title="${title(p.html).replaceAll('"', '&quot;')}">${pageOf(p.html, p.url)}</div>`).join('\n')}
<script type="module">${router}
${scripts}</script>
${withPalettes ? paletteSwitcher(css) : ''}
</body>
</html>
`;

const left = html.match(/(?:src|href)="\/[^"]*"|url\(["']?\/[^)]*\)/);
if (left) throw new Error(`В файл не удалось встроить: ${left[0]}`);

const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Amsterdam' }).slice(0, 16).replace(' ', '_').replace(':', '-');
fs.mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, `site${withPalettes ? '-palettes' : ''}_${stamp}.html`);
fs.writeFileSync(file, html);
console.log(file);
// На Mac папку открывает сам файл .command
if (process.platform === 'win32') spawn('explorer', [outDir], { detached: true, stdio: 'ignore' }).unref();
