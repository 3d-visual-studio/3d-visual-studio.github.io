import { defineConfig } from 'astro/config';

export default defineConfig({
  devToolbar: { enabled: false },
  // Папка content лежит уровнем выше, рядом с «astro»: разрешаем читать её при просмотре.
  vite: { server: { fs: { allow: ['..'] } } },
});
