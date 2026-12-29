import type { ImageMetadata } from 'astro';
import { getCollection, getEntry } from 'astro:content';
import { LANGUAGES, SOURCE_LANG, type Lang, type LanguageKey } from './languages';

const files = import.meta.glob<ImageMetadata>(
  '../../../content/projects/*/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}',
  { eager: true, import: 'default' },
);

/** Подставляет значения вместо {слов} в надписи интерфейса. */
export const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{([^}]+)\}/g, (all, key) => String(values[key] ?? all));

async function getSettings() {
  const entry = await getEntry('site', 'site');
  if (!entry) throw new Error('Не найден или содержит ошибку файл content/site.yaml');
  return entry.data;
}

/** Включённые языки, главный первым. У главного адреса без кода языка. */
export async function getLanguages() {
  const { языки, главный_язык } = await getSettings();
  const enabled = (Object.keys(LANGUAGES) as LanguageKey[]).filter((key) => языки[key]);
  if (!enabled.includes(главный_язык)) {
    throw new Error(`content/site.yaml: главный язык «${главный_язык}» выключен. Включите его или выберите другой главный язык.`);
  }
  return enabled
    .map((key) => {
      const main = key === главный_язык;
      return { ...LANGUAGES[key], main, base: main ? '/' : `/${LANGUAGES[key].code}/` };
    })
    .sort((a, b) => Number(b.main) - Number(a.main));
}

/** Для getStaticPaths: undefined у главного языка, код у остальных. */
export const langParam = (l: { main: boolean; code: Lang }) => (l.main ? undefined : l.code);

/** Подставляет город в тексты: {город} и {из_города}. Неизвестная метка останавливает сборку. */
function withCity<T extends { город: string; из_города?: string }>(texts: T, file: string): T {
  const cities: Record<string, string | undefined> = { город: texts.город, из_города: texts.из_города };
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return value.replace(/\{([^}]*)\}/g, (mark, key) => {
        if (cities[key]) return cities[key];
        throw new Error(
          key in cities
            ? `content/${file}: в тексте есть метка ${mark}, но строка «${key}:» не заполнена.`
            : `content/${file}: неизвестная метка ${mark}. Можно использовать {город} и {из_города}.`,
        );
      });
    }
    if (Array.isArray(value)) return value.map(walk);
    // Картинки (у них есть src) оставляем как есть
    if (value && typeof value === 'object' && !('src' in value)) {
      return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, walk(v)]));
    }
    return value;
  };
  return walk(texts) as T;
}

export async function getSite(lang: Lang) {
  const settings = await getSettings();
  const data = lang === SOURCE_LANG ? withCity(settings, 'site.yaml') : settings;
  if (lang === SOURCE_LANG) return data;
  const entry = await getEntry('siteTranslations', lang);
  if (!entry) throw new Error(`Язык «${lang}» включён, но файла content/site.${lang}.yaml нет или в нём ошибка.`);
  const tr = withCity(entry.data, `site.${lang}.yaml`);
  return {
    ...data,
    ...tr,
    первый_экран: { ...data.первый_экран, ...tr.первый_экран },
    обо_мне: { ...data.обо_мне, ...tr.обо_мне },
    // Подсказка без перевода не показывается, чтобы на странице не смешивались языки
    контакты: { ...data.контакты, что_прислать: undefined, ...tr.контакты },
  };
}

export async function getInterface(lang: Lang) {
  const entry = await getEntry('interfaceTexts', lang);
  if (!entry) throw new Error(`Язык «${lang}» включён, но файла content/interface.${lang}.yaml нет или в нём ошибка.`);
  return entry.data;
}

/** Проекты на нужном языке в порядке показа, со всеми фото из папки. Проекты без перевода пропускаются. */
export async function getProjects(lang: Lang) {
  const [entries, translations, ui] = await Promise.all([
    getCollection('projects'),
    lang === SOURCE_LANG ? [] : getCollection('projectTranslations'),
    getInterface(lang),
  ]);
  return entries
    .flatMap((entry) => {
      const { id } = entry;
      const source = lang === SOURCE_LANG ? entry : translations.find((t) => t.id === `${id}/${lang}`);
      if (!source) return [];
      const { order, cover: coverFile } = entry.data;
      const { title, kind, short, area, text, facts, captions } = source.data;

      const prefix = `../../../content/projects/${id}/`;
      const photos = Object.entries(files)
        .filter(([path]) => path.startsWith(prefix))
        .map(([path, image]) => ({ file: path.slice(prefix.length), image }))
        .sort((a, b) => a.file.localeCompare(b.file, 'ru', { numeric: true }))
        .map((p, i) => ({
          ...p,
          alt: captions[p.file] ?? fill(ui.проект.подпись_изображения, { проект: title, номер: i + 1 }),
        }));

      if (!photos.length) throw new Error(`Проект «${id}»: в папке нет фотографий.`);
      const names = photos.map((p) => p.file);
      const missing = [coverFile, ...Object.keys(captions)].find((f) => f && !names.includes(f));
      if (missing) {
        throw new Error(`Проект «${id}»: в описании указан файл «${missing}», но в папке есть только: ${names.join(', ')}.`);
      }

      const cover = photos.find((p) => p.file === coverFile) ?? photos[0];
      return [{ id, order, title, kind, short, area, text, facts, photos, cover, html: source.rendered?.html ?? '' }];
    })
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, lang));
}

export async function photoCount(n: number, lang: Lang) {
  const forms = (await getInterface(lang)).число_изображений;
  const form = new Intl.PluralRules(lang).select(n) as keyof typeof forms;
  return fill(forms[form] ?? forms.other, { число: n });
}
