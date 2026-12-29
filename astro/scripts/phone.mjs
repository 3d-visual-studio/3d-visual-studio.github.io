// Показывает сайт на телефоне через домашний Wi‑Fi: адрес и QR-код в окне Терминала.
// Запуск: «Посмотреть на телефоне.command» или `npm run phone`.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { encode } from 'uqr';

// en0, en1… на Mac — это Wi‑Fi и кабель, на Windows у них обычные названия. Адреса VPN сюда не попадают.
const names = process.platform === 'win32' ? [/^(wi-?fi|wlan|беспровод)/i, /^(ethernet|подключение по локальной)/i] : [/^en\d+$/];
const ip = names
  .flatMap((re) => Object.entries(networkInterfaces()).filter(([name]) => re.test(name)))
  .flatMap(([, list]) => list)
  .find((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address;

if (!ip) {
  console.error('\nКомпьютер не подключён к Wi‑Fi. Подключитесь к той же сети, что и телефон, и запустите снова.\n');
  process.exit(1);
}

// Цвета заданы явно, чтобы код читался и в тёмном, и в светлом окне Терминала.
// Один символ «▀» рисует две клетки: верхнюю цветом текста, нижнюю цветом фона.
function qr(url) {
  const { data } = encode(url, { border: 2 });
  const color = (dark) => (dark ? 16 : 231);
  const lines = [];
  for (let y = 0; y < data.length; y += 2) {
    const cells = data[y].map((top, x) => `\x1b[38;5;${color(top)};48;5;${color(data[y + 1]?.[x])}m▀`);
    lines.push(`  ${cells.join('')}\x1b[0m`);
  }
  return lines.join('\n');
}

const root = path.resolve(import.meta.dirname, '..');

// Обычный запуск Astro, но на адресе домашней сети. Два просмотра сразу портят друг другу
// временные файлы, поэтому Astro не даёт запустить второй. Ошибки в описаниях видны в этом окне.
const astro = spawn(process.execPath, [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'dev', '--host', ip], { cwd: root, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => astro.kill(signal));

let ready = false;
astro.on('exit', () => {
  if (!ready) {
    console.error('\nСайт не запустился. Если открыто другое окно с просмотром сайта, закройте его и запустите снова.\n');
  }
  process.exit(ready ? 0 : 1);
});

// Когда сайт готов, Astro записывает его порт в .astro/dev.json
const readPort = () => {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(root, '.astro/dev.json'), 'utf8'));
    return info.pid === astro.pid ? info.port : undefined;
  } catch {
    return undefined;
  }
};
let port;
while (!(port = readPort())) await new Promise((resolve) => setTimeout(resolve, 200));
ready = true;

const url = `http://${ip}:${port}/`;
console.log(`\n${qr(url)}\n
Наведите камеру телефона на код или откройте адрес: ${url}
Телефон должен быть в той же сети Wi‑Fi. Чтобы остановить, закройте это окно.\n`);
