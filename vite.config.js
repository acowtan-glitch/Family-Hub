import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(process.env.VERSION_CODE || '0') },
  build: { outDir: 'dist', target: 'es2020' }
});
