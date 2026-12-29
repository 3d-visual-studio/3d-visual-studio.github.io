// Пересоздаёт иконку для iPhone (public/apple-touch-icon.png) из public/favicon.svg.
// Запуск после смены цветов иконки: npm run icon
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = new URL('../public/', import.meta.url);
// iPhone сам скругляет углы, поэтому фон делаем квадратным
const svg = fs.readFileSync(new URL('favicon.svg', dir), 'utf8').replace(/ rx="\d+"/, '');
await sharp(Buffer.from(svg), { density: 400 }).resize(180, 180).png().toFile(fileURLToPath(new URL('apple-touch-icon.png', dir)));
console.log('Готово: public/apple-touch-icon.png');
