// Языки, которые понимает сайт. Чтобы добавить новый, допишите строку здесь
// и положите переводы: content/site.<код>.yaml, content/interface.<код>.yaml, описание.<код>.md
export const LANGUAGES = {
  русский: { code: 'ru', label: 'RU', name: 'Русский' },
  английский: { code: 'en', label: 'EN', name: 'English' },
  нидерландский: { code: 'nl', label: 'NL', name: 'Nederlands' },
} as const;

export type LanguageKey = keyof typeof LANGUAGES;
export type Lang = (typeof LANGUAGES)[LanguageKey]['code'];
export const LANGUAGE_KEYS = Object.keys(LANGUAGES) as [LanguageKey, ...LanguageKey[]];

/** Язык файлов без кода в имени: site.yaml и описание.md */
export const SOURCE_LANG: Lang = 'ru';
