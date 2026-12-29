// Показывает собранный сайт (dist/) в браузере. Доступен только с этого компьютера.
// Нужен командам «Опубликовать сайт» и «Вернуть прошлую версию»: посмотреть сайт до отправки.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

export async function startPreview(dist) {
  const server = http.createServer((req, res) => {
    let file;
    try { file = path.join(dist, decodeURIComponent(req.url.split('?')[0])); } catch { file = ''; }
    if (file.endsWith(path.sep)) file = path.join(file, 'index.html');
    // Отдаём только файлы самого сайта
    if (!file.startsWith(dist + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.writeHead(404, { 'Content-Type': TYPES['.html'] }).end('Страница не найдена');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((ready, fail) => { server.once('error', fail).listen(0, '127.0.0.1', ready); });
  return {
    address: `http://127.0.0.1:${server.address().port}/`,
    stop() { server.close(); server.closeAllConnections(); },
  };
}

export function openInBrowser(address) {
  const [command, args] = process.platform === 'darwin' ? ['open', ['-a', 'Safari', address]]
    : process.platform === 'win32' ? ['explorer', [address]] : ['xdg-open', [address]];
  // Если браузер не открылся, адрес всё равно напечатан в окне
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
