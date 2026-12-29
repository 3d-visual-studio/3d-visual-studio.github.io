// Панель выбора палитры для файла site-palettes_….html. На сам сайт не попадает.
import fs from 'node:fs';

const palettes = JSON.parse(fs.readFileSync(new URL('./palettes.json', import.meta.url), 'utf8'));

export function paletteSwitcher(css) {
  const keys = Object.keys(palettes[0]).filter((k) => k !== 'name');
  const current = Object.fromEntries(keys.map((key) => {
    const value = css.match(new RegExp(`--${key}:\\s*(#[0-9a-f]+)`, 'i'))?.[1];
    if (!value) throw new Error(`В стилях сайта не найден цвет --${key}`);
    return [key, value];
  }));
  // Текущую палитру сайта ставим первой; сборка может сократить #aabbcc до #abc
  const full = (c) => (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c).toLowerCase();
  const isCurrent = (p) => keys.every((k) => full(p[k]) === full(current[k]));
  const name = palettes.find(isCurrent)?.name ?? 'Цвета сайта';
  const all = [{ ...current, name: `${name} (сейчас)` }, ...palettes.filter((p) => !isCurrent(p))];

  return `
<style>
.palettes { position: fixed; z-index: 40; right: 16px; bottom: 16px; width: 236px; padding: 10px; border-radius: 14px; background: #fff; color: #222; box-shadow: 0 6px 28px rgb(0 0 0 / .22); font-size: 14px; line-height: 1.3; }
.palettes summary { padding: 4px 6px; font-weight: 500; cursor: pointer; }
.palettes button { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 4px 6px; border: 0; border-radius: 8px; background: none; text-align: left; }
.palettes button:hover { background: #f2f2f2; }
.palettes button[aria-pressed="true"] { background: #e9e9e9; font-weight: 500; }
.palettes i { flex: 0 0 46px; height: 24px; border: 1px solid rgb(0 0 0 / .2); border-radius: 6px; }
@media (max-width: 600px) { .palettes { right: 8px; bottom: 8px; } }
</style>
<details class="palettes" open>
<summary>Палитра</summary>
${all.map((p, i) => `<button type="button" data-palette="${i}"><i style="background:linear-gradient(90deg, ${p.bg} 50%, ${p.accent} 50% 80%, ${p.ink} 80%)"></i>${p.name}</button>`).join('\n')}
</details>
<script>
(() => {
  const palettes = ${JSON.stringify(all)};
  const buttons = [...document.querySelectorAll('[data-palette]')];
  const apply = (i) => {
    for (const [key, value] of Object.entries(palettes[i])) if (key !== 'name') document.documentElement.style.setProperty('--' + key, value);
    buttons.forEach((b, n) => b.setAttribute('aria-pressed', n === i));
    try { localStorage.setItem('palette', palettes[i].name); } catch {}
  };
  buttons.forEach((b, i) => b.addEventListener('click', () => apply(i)));
  let saved = null;
  try { saved = localStorage.getItem('palette'); } catch {}
  apply(Math.max(0, palettes.findIndex((p) => p.name === saved)));
  if (innerWidth <= 600) document.querySelector('.palettes').open = false;
})();
</script>`;
}
