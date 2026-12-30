// Публикация на GitHub. На GitHub уходят только content/, astro/ и .github/.
// Запуск: «Опубликовать сайт.command» или `npm run publish-site`.
//   --pull      только забрать изменения с GitHub (перед просмотром и сборкой файла)
//   --restore   вернуть одну из прошлых версий
//
// История публикации отдельная, в astro/.publish: с локальным git проекта она не связана.
// Ветка main в ней указывает на последнюю версию GitHub, с которой сверена папка проекта.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { openInBrowser, startPreview } from './preview.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');
const astro = path.join(root, 'astro');
const gitDir = path.join(astro, '.publish');
const settingsFile = path.join(root, 'Запуск команд', 'github-settings.txt');
const PUBLISHED = ['content', 'astro', '.github'];
// Общий .gitignore раньше тоже публиковался. Убираем его с GitHub, а в папке проекта не трогаем
const LOCAL_ONLY = '.gitignore';
const HELP = 'Подробности: «Справочная информация/Публикация на GitHub.md».';

class Stop extends Error {}
const stop = (message) => { throw new Stop(message); };

function readSettings() {
  if (!fs.existsSync(settingsFile)) return null;
  const values = Object.fromEntries(
    fs.readFileSync(settingsFile, 'utf8').replace(/^\uFEFF/, '').normalize('NFC').split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('#') && line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')).trim().toLowerCase(), line.slice(line.indexOf('=') + 1).trim()]),
  );
  const login = values['логин'];
  const token = values['токен'];
  if (!login || !token) return null;
  if (!/^[a-z\d-]+$/i.test(login)) stop('В github-settings.txt логин указан неверно: нужен только логин, без адреса и @.');
  // Владелец репозитория: организация, если указана, иначе сам аккаунт. Его имя стоит в адресе сайта
  const owner = values['организация'] || login;
  if (!/^[a-z\d-]+$/i.test(owner)) stop('В github-settings.txt организация указана неверно: нужно только её имя из адреса github.com/<имя>.');
  if (!/^\w+$/.test(token)) stop('В github-settings.txt токен указан неверно: в нём только латинские буквы, цифры и «_».');
  return { owner, token };
}

let env = process.env;
function run(args, { input, allow = [0], timeout } = {}) {
  const r = spawnSync('git', ['--git-dir', gitDir, '--work-tree', root, ...args], { cwd: root, env, input, timeout, maxBuffer: 1 << 30 });
  if (r.error?.code === 'ENOENT') stop('На компьютере не установлен git. ' + HELP);
  if (r.error?.code === 'ETIMEDOUT') stop('GitHub не отвечает. Проверьте интернет и попробуйте ещё раз.');
  if (r.error) throw r.error;
  if (!allow.includes(r.status)) {
    const error = new Error(`git ${args[0]}: ${r.stderr}`);
    error.stderr = String(r.stderr);
    throw error;
  }
  return r;
}
const git = (...args) => String(run(args).stdout).trim();
const refOf = (name) => String(run(['rev-parse', '-q', '--verify', name], { allow: [0, 1] }).stdout).trim() || null;

function setup({ owner, token }) {
  const site = `${owner.toLowerCase()}.github.io`;
  // PUBLISH_REMOTE нужен только для проверки скрипта на локальном репозитории
  const remote = process.env.PUBLISH_REMOTE ?? `https://github.com/${owner}/${site}.git`;
  // Токен передаём через окружение: так он не попадает ни в настройки git, ни в список процессов
  const config = {
    'credential.helper': '',
    'http.https://github.com/.extraheader': `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    'http.lowSpeedLimit': '1000',
    'http.lowSpeedTime': '30',
    'core.quotepath': 'false',
    'core.autocrlf': 'false',
    'core.filemode': 'false',
    'core.precomposeunicode': 'true',
    'core.hooksPath': path.join(gitDir, 'no-hooks'),
    'commit.gpgsign': 'false',
  };
  env = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', GIT_CONFIG_COUNT: String(Object.keys(config).length) };
  for (const key of ['GIT_INDEX_FILE', 'GIT_DIR', 'GIT_WORK_TREE']) delete env[key];
  Object.entries(config).forEach(([key, value], i) => { env[`GIT_CONFIG_KEY_${i}`] = key; env[`GIT_CONFIG_VALUE_${i}`] = value; });
  // Имя владельца и служебная почта вместо настоящей: история открытого репозитория видна всем
  for (const who of ['AUTHOR', 'COMMITTER']) {
    env[`GIT_${who}_NAME`] = owner;
    env[`GIT_${who}_EMAIL`] = `${owner}@users.noreply.github.com`;
  }
  if (!fs.existsSync(path.join(gitDir, 'HEAD'))) {
    const r = spawnSync('git', ['init', '-q', '--bare', '-b', 'main', gitDir], { env });
    if (r.error?.code === 'ENOENT' || r.status !== 0) stop('Не удалось запустить git: возможно, он не установлен. ' + HELP);
  }
  return { remote, address: `https://${site}/` };
}

function explainNetwork(error) {
  const text = error.stderr ?? '';
  if (/Could not resolve|Failed to connect|timed out|Couldn't connect|too slow|SSL_connect|Connection reset|HTTP2? 5\d\d/i.test(text)) stop('Нет связи с GitHub. Проверьте интернет и попробуйте ещё раз.');
  if (/not found/i.test(text)) stop('Репозиторий не найден. Проверьте логин или организацию, название репозитория (<имя>.github.io) и то, что токен выдан именно для него. ' + HELP);
  if (/Authentication failed|\b401\b|could not read Username/i.test(text)) stop('GitHub не принял токен: он введён с ошибкой, отозван или закончился срок действия. ' + HELP);
  if (/workflow/i.test(text)) stop('Токену не хватает разрешения Workflows (Read and write). ' + HELP);
  if (/\b403\b|denied/i.test(text)) stop('Токену не хватает разрешения Contents (Read and write). ' + HELP);
  if (/fetch first|non-fast-forward/i.test(text)) stop('Пока вы проверяли изменения, сайт обновили на GitHub. Запустите публикацию ещё раз.');
  throw error;
}

function fetchRemote(remote) {
  const listed = (() => {
    try { return String(run(['ls-remote', remote, 'refs/heads/main'], { timeout: 60_000 }).stdout).trim(); } catch (e) { return explainNetwork(e); }
  })();
  if (!listed) return null;
  try { run(['fetch', '-q', '--no-tags', remote, '+refs/heads/main:refs/remotes/github/main'], { timeout: 600_000 }); } catch (e) { explainNetwork(e); }
  return refOf('refs/remotes/github/main');
}

// Снимок файлов проекта. Остальные файлы репозитория (например, README) остаются как в base.
function snapshot(base) {
  run(base ? ['read-tree', base] : ['read-tree', '--empty']);
  run(['add', '-A', '--', ...PUBLISHED]);
  return writeTree();
}
function writeTree() {
  run(['update-index', '--force-remove', LOCAL_ONLY]);
  return git('write-tree');
}
const commit = (tree, parent, message) =>
  String(run(['commit-tree', tree, ...(parent ? ['-p', parent] : [])], { input: message }).stdout).trim();
const treeOf = (rev) => git('rev-parse', `${rev}^{tree}`);

function changes(from, to, paths = PUBLISHED) {
  const parts = String(run(['diff-tree', '-r', '-z', '--no-renames', '--name-status', from, to, '--', ...paths]).stdout).split('\0');
  const list = [];
  for (let i = 0; i + 1 < parts.length; i += 2) list.push({ kind: parts[i], file: parts[i + 1] });
  return list;
}
const emptyTree = () => String(run(['hash-object', '-t', 'tree', '-w', '--stdin'], { input: '' }).stdout).trim();
const print = (list) => {
  const names = { A: 'добавлено', M: 'изменено ', D: 'удалено  ' };
  list.slice(0, 40).forEach(({ kind, file }) => console.log(`  ${names[kind] ?? kind}  ${file}`));
  if (list.length > 40) console.log(`  …и ещё ${list.length - 40}`);
};

// Соединяет правки проекта (относительно base) с версией theirs. Ничего не записывает в проект.
function merge(base, local, theirs) {
  const mine = commit(local, base, 'Правки на компьютере');
  const r = run(['merge-tree', '--write-tree', '--name-only', '-z', '--no-messages', mine, theirs], { allow: [0, 1] });
  const [tree, ...files] = String(r.stdout).split('\0').filter(Boolean);
  if (r.status === 1) {
    stop(`Одно и то же изменено и на компьютере, и на GitHub:\n${files.map((f) => `  ${f}`).join('\n')}\n`
      + 'Ничего не изменено и не отправлено. ' + HELP);
  }
  return tree;
}

function applyToProject(from, to) {
  const list = changes(from, to);
  for (const { kind, file } of list) {
    const target = path.join(root, file);
    if (kind === 'D') {
      fs.rmSync(target, { force: true });
      // Пустые папки после удаления убираем, .DS_Store не считается содержимым
      for (let dir = path.dirname(target); dir !== root; dir = path.dirname(dir)) {
        if (!fs.existsSync(dir)) continue;
        if (fs.readdirSync(dir).some((name) => name !== '.DS_Store')) break;
        fs.rmSync(dir, { recursive: true });
      }
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, run(['cat-file', 'blob', `${to}:${file}`]).stdout);
    }
  }
  return list;
}

const options = { cwd: astro, encoding: 'utf8', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } };
// Сборку запускаем напрямую через node, а npm через оболочку: иначе они не работают на Windows
const buildSite = (cwd = astro) => spawnSync(process.execPath, [path.join(cwd, 'node_modules', 'astro', 'bin', 'astro.mjs'), 'build'], { ...options, cwd });
const npmInstall = () => spawnSync('npm install', { ...options, shell: true });

// Забирает изменения с GitHub в папку проекта. Возвращает последнюю версию GitHub или null, если там пусто.
function pull(remote) {
  const theirs = fetchRemote(remote);
  let base = refOf('refs/heads/main');
  if (!theirs) {
    if (base) stop('На GitHub нет ни одной версии сайта, хотя раньше она была. Проверьте логин или организацию и репозиторий. ' + HELP);
    return null;
  }
  if (!base) {
    // Служебной папки нет (новый компьютер): ищем на GitHub версию, совпадающую с папкой проекта
    const versions = git('rev-list', theirs).split('\n');
    const hasSite = git('ls-tree', '--name-only', theirs).split('\n').some((name) => name === 'content' || name === 'astro');
    base = hasSite ? versions.find((v) => changes(snapshot(v), treeOf(v)).length === 0) : theirs;
    if (!base) {
      stop('Папка проекта отличается от всех версий на GitHub, и непонятно, что новее.\n'
        + 'Скопируйте с прежнего компьютера папку проекта целиком, вместе со скрытой astro/.publish. ' + HELP);
    }
  }
  if (base !== theirs) {
    if (run(['merge-base', '--is-ancestor', base, theirs], { allow: [0, 1] }).status) stop('История на GitHub переписана, автоматически соединить её с проектом нельзя. ' + HELP);
    const local = snapshot(base);
    const list = applyToProject(local, merge(base, local, theirs));
    if (list.length) {
      console.log('Получены изменения с GitHub:');
      print(list);
    }
    if (list.some(({ file }) => file === 'astro/package-lock.json')) {
      console.log('Обновляю программы для сборки…');
      if (npmInstall().status) stop('Не удалось обновить программы: выполните `npm install` в папке astro.');
    }
  }
  git('update-ref', 'refs/heads/main', theirs);
  return theirs;
}

async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // null: ввод закрыт (Ctrl+C или закрытое окно), ответа уже не будет. Это всегда отмена
  const answer = await Promise.race([rl.question(question), new Promise((done) => rl.once('close', () => done(null)))]);
  rl.close();
  return answer === null ? null : answer.trim().toLowerCase();
}
const VIEW = ['1', 'посмотреть', 'п', 'view', 'v'];
const YES = ['2', 'да', 'д', 'yes', 'y'];
const NO = ['3', 'нет', 'н', 'no', 'n'];

// Вопрос перед отправкой: посмотреть сайт в браузере (сколько угодно раз), да или нет.
// «Посмотреть» стоит первым намеренно: случайная единица ничего не отправит.
// getDist возвращает папку собранного сайта или null, если показать его нельзя.
async function confirm(question, action, getDist) {
  let preview;
  try {
    for (;;) {
      console.log(`\n${question} Введите цифру и нажмите Enter:`);
      console.log(`  1  посмотреть  ${preview ? 'открыть в браузере ещё раз' : 'открыть эту версию в браузере, ничего не отправляя'}`);
      console.log(`  2  да          ${action}`);
      console.log('  3  нет         отменить');
      let answer = await ask('Ваш ответ: ');
      while (answer !== null && ![...VIEW, ...YES, ...NO].includes(answer)) answer = await ask('Нужна цифра 1, 2 или 3: ');
      if (!VIEW.includes(answer)) return YES.includes(answer);
      if (!preview) {
        const dist = getDist();
        if (!dist) continue;
        preview = await startPreview(dist);
      }
      openInBrowser(preview.address);
      console.log(`\nСайт открыт: ${preview.address}`);
      console.log('Он виден только на этом компьютере и закроется после ответа «да» или «нет».');
    }
  } finally {
    preview?.stop();
  }
}

// Собирает версию из истории во временной папке dir, не трогая проект. Возвращает папку готового сайта или null.
function buildVersion(tree, dir) {
  console.log('Собираю эту версию во временной папке, подождите…');
  run(['read-tree', tree]);
  run(['checkout-index', '-a', '-f', `--prefix=${dir}/`]);
  // Программы берём из проекта ссылками, а служебная папка .astro у каждой версии своя
  const modules = path.join(dir, 'astro', 'node_modules');
  fs.mkdirSync(modules, { recursive: true });
  for (const entry of fs.readdirSync(path.join(astro, 'node_modules'), { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      fs.symlinkSync(path.join(astro, 'node_modules', entry.name), path.join(modules, entry.name), 'junction');
    }
  }
  const build = buildSite(path.join(dir, 'astro'));
  if (!build.status) return path.join(dir, 'astro', 'dist');
  console.log(`${`${build.stdout}${build.stderr}`.split('\n').slice(-15).join('\n')}\nПоказать эту версию не удалось: она не собирается. Лучше отменить и выбрать другую.`);
  return null;
}

function push(remote, version) {
  console.log('Отправляю на GitHub…');
  try { run(['push', '-q', remote, `${version}:refs/heads/main`], { timeout: 1_800_000 }); } catch (e) { explainNetwork(e); }
}
function done({ address, owner }) {
  const site = address.slice(8, -1);
  console.log(`\nГотово. Через несколько минут сайт обновится: ${address}`);
  console.log(`Ход сборки: https://github.com/${owner}/${site}/actions`);
}

async function publish(ctx) {
  const base = pull(ctx.remote);
  console.log('Проверяю сборку сайта…');
  const build = buildSite();
  if (build.status) stop(`${`${build.stdout}${build.stderr}`.split('\n').slice(-40).join('\n')}\nСайт не собирается: причина в строке со словом Error выше. Ничего не отправлено.`);
  const tree = snapshot(base);
  const list = changes(base ? treeOf(base) : emptyTree(), tree, [...PUBLISHED, LOCAL_ONLY]);
  if (!list.length) return console.log('\nНовых изменений нет: на GitHub уже последняя версия.');
  console.log(base ? '\nБудет опубликовано:' : '\nПервая публикация. Эти файлы увидят все:');
  print(list);
  if (!(await confirm('Опубликовать сайт?', 'отправить на GitHub', () => path.join(astro, 'dist')))) return console.log('Отменено, ничего не отправлено.');
  const works = [...new Set(list.map(({ file }) => file.match(/^content\/projects\/([^/]+)\//)?.[1]).filter(Boolean))];
  const version = commit(tree, base, !base ? 'Первая публикация' : works.length ? `Обновление работ: ${works.join(', ')}` : 'Обновление сайта');
  push(ctx.remote, version);
  git('update-ref', 'refs/heads/main', version);
  done(ctx);
}

async function restore(ctx) {
  const current = pull(ctx.remote);
  if (!current) stop('Сайт ещё не публиковался, возвращать нечего.');
  const versions = git('log', '--first-parent', '-n', '15', '--date=format:%d.%m.%Y %H:%M', '--format=%H%x09%ad%x09%s', current)
    .split('\n').map((line) => line.split('\t')).filter(([v]) => git('ls-tree', '--name-only', v).split('\n').includes('astro'));
  if (versions.length < 2) stop('На GitHub только одна версия сайта, возвращать нечего.');
  // Нынешняя версия (номер 0) показана отдельно: возвращать её незачем, а 0 в списке означает отмену
  const [[, date, subject], ...older] = versions;
  console.log(`\nСейчас на сайте: ${date}  ${subject}`);
  console.log('\nВыберите версию сайта, которую хотите вернуть:');
  older.forEach(([, d, text], i) => console.log(`  ${String(i + 1).padStart(2)}  ${d}  ${text}`));
  console.log('   0  отмена (оставить текущую версию сайта)');
  let answer = await ask('Введите номер и нажмите Enter: ');
  while (answer !== null && !(/^\d+$/.test(answer) && versions[Number(answer)])) answer = await ask(`Нужен номер от 0 до ${older.length}: `);
  const n = Number(answer);
  if (!n) return console.log('Отменено, ничего не изменено.');
  run(['read-tree', versions[n][0]]);
  const target = writeTree();
  const list = changes(treeOf(current), target);
  if (!list.length) return console.log('Эта версия не отличается от нынешней.');
  const version = commit(target, current, `Возврат к версии от ${versions[n][1]}`);
  // Сначала убеждаемся, что возврат не заденет неопубликованные правки
  const local = snapshot(current);
  const merged = merge(current, local, version);
  console.log('\nНа сайте и в папке проекта изменится:');
  print(list);
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'site-version-'));
  let agreed;
  try {
    agreed = await confirm('Вернуть эту версию?', 'вернуть её на сайт и в папку проекта', () => buildVersion(target, temp));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (!agreed) return console.log('Отменено, ничего не изменено.');
  push(ctx.remote, version);
  applyToProject(local, merged);
  git('update-ref', 'refs/heads/main', version);
  done(ctx);
}

const pullOnly = process.argv.includes('--pull');
try {
  const settings = readSettings();
  if (settings) {
    const ctx = { ...settings, ...setup(settings) };
    if (pullOnly) pull(ctx.remote);
    else if (process.argv.includes('--restore')) await restore(ctx);
    else await publish(ctx);
  } else if (!pullOnly) {
    stop('Не заполнен файл «Запуск команд/github-settings.txt» (логин и токен). ' + HELP);
  }
} catch (e) {
  console.error(`\n${e instanceof Stop ? e.message : `Непредвиденная ошибка: ${e.message}`}`);
  if (pullOnly) console.error('Продолжаю с файлами, которые есть на компьютере.\n');
  process.exitCode = 1;
}
