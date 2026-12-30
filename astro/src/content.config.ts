import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { LANGUAGE_KEYS } from './lib/languages';

const text = z.coerce.string().trim().min(1);
const yesNo = z.enum(['да', 'нет']).transform((v) => v === 'да');

/** Дата без года, «15.12» → 1215: такие числа удобно сравнивать */
const dayMonth = z.coerce.string().trim().transform((v, ctx) => {
  const [, day, month] = v.match(/^(\d\d)\.(\d\d)$/) ?? [];
  // Год високосный, чтобы 29.02 тоже считалось датой
  const date = new Date(Date.UTC(2028, Number(month) - 1, Number(day)));
  if (day && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day)) return Number(month) * 100 + Number(day);
  ctx.addIssue({ code: 'custom', message: `нужна дата в кавычках: день и месяц, например "15.12", а указано «${v}»` });
  return z.NEVER;
});

const slugOf = (entry: string) => {
  const slug = entry.split('/')[0];
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new Error(
      `Папка проекта «${slug}»: в имени допустимы только маленькие латинские буквы, цифры и дефис, например balcony-cabinet.`,
    );
  }
  return slug;
};
/** «site.en.yaml» → «en» */
const langOf = (file: string) => file.split('.').at(-2)!;

const projectTexts = {
  название: text,
  тип: text,
  коротко: text,
  площадь: text.optional(),
  описание: text.optional(),
  характеристики: z.record(z.string(), text).optional(),
  подписи: z.record(z.string(), text).optional(),
};
type ProjectTexts = z.infer<z.ZodObject<typeof projectTexts>>;
const toTexts = (d: ProjectTexts) => ({
  title: d.название,
  kind: d.тип,
  short: d.коротко,
  area: d.площадь,
  text: d.описание,
  facts: Object.entries(d.характеристики ?? {}),
  captions: d.подписи ?? {},
});

// Каждый проект: папка content/projects/<адрес-латиницей>/ с файлом описание.md и фото.
// Папки, начинающиеся с «_», пропускаются.
const projects = defineCollection({
  loader: glob({
    base: '../content/projects',
    pattern: '[!_]*/описание.md',
    generateId: ({ entry }) => slugOf(entry),
  }),
  schema: z
    .strictObject({ ...projectTexts, порядок: z.number(), обложка: text.optional() })
    .transform((d) => ({ ...toTexts(d), order: d.порядок, cover: d.обложка })),
});

// Переводы: описание.en.md рядом с описание.md. Порядок, обложка и фото берутся из описание.md.
const projectTranslations = defineCollection({
  loader: glob({
    base: '../content/projects',
    pattern: '[!_]*/описание.*.md',
    generateId: ({ entry }) => `${slugOf(entry)}/${langOf(entry)}`,
  }),
  schema: z.strictObject(projectTexts).transform(toTexts),
});

const site = defineCollection({
  loader: glob({ base: '../content', pattern: 'site.yaml' }),
  schema: ({ image }) =>
    z.strictObject({
      языки: z.partialRecord(z.enum(LANGUAGE_KEYS), yesNo),
      главный_язык: z.enum(LANGUAGE_KEYS),
      имя: text,
      профессия: text,
      логотип: image().nullish(),
      новогоднее_украшение: z
        .strictObject({ показывать: yesNo, с: dayMonth, по: dayMonth, логотип: image().nullish() })
        .optional(),
      город: text,
      из_города: text.optional(),
      первый_экран: z.strictObject({
        заголовок: text,
        текст: text,
        картинка: image(),
        подпись_картинки: text,
      }),
      обо_мне: z.strictObject({
        портрет: image(),
        опыт: text,
        инструменты: z.record(z.string(), text),
        подход: text,
      }),
      контакты: z.strictObject({
        телефон: text.optional(),
        почта: text,
        город: text,
        telegram: text,
        whatsapp: text,
        что_прислать: z.array(text).optional(),
      }),
    }),
});

// Переводы текстов сайта: site.en.yaml. Картинки и ссылки общие, они только в site.yaml.
const siteTranslations = defineCollection({
  loader: glob({ base: '../content', pattern: 'site.*.yaml', generateId: ({ entry }) => langOf(entry) }),
  schema: z.strictObject({
    имя: text,
    профессия: text,
    город: text,
    из_города: text.optional(),
    первый_экран: z.strictObject({ заголовок: text, текст: text, подпись_картинки: text }),
    обо_мне: z.strictObject({ опыт: text, инструменты: z.record(z.string(), text), подход: text }),
    контакты: z.strictObject({ город: text, что_прислать: z.array(text).optional() }),
  }),
});

// Надписи интерфейса: interface.ru.yaml, interface.en.yaml
const interfaceTexts = defineCollection({
  loader: glob({ base: '../content', pattern: 'interface.*.yaml', generateId: ({ entry }) => langOf(entry) }),
  schema: z.strictObject({
    заголовок_вкладки: text,
    разделы: z.strictObject({ обо_мне: text, портфолио: text, контакты: text }),
    главная: z.strictObject({
      связаться: text,
      смотреть_работы: text,
      опыт: text,
      инструменты: text,
      подход: text,
      проектов: text,
      смотреть_проект: text,
      открыть_проект: text,
    }),
    число_изображений: z.strictObject({ one: text, few: text.optional(), many: text.optional(), other: text }),
    проект: z.strictObject({ все_проекты: text, следующий: text, открыть_изображение: text, подпись_изображения: text }),
    просмотр_фото: z.strictObject({ название: text, закрыть: text, предыдущее: text, следующее: text }),
    контакты: z.strictObject({ телефон: text, почта: text, город: text, telegram: text, whatsapp: text, что_прислать: text }),
    подвал: text,
  }),
});

export const collections = { projects, projectTranslations, site, siteTranslations, interfaceTexts };
