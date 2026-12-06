import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsup';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// Single source of truth for the version reported in Markdown/JSON exports
const define = { __GHOSTBUG_VERSION__: JSON.stringify(version) };

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    sourcemap: true,
    minify: true,
    treeshake: true,
    target: 'es2020',
    outDir: 'dist',
    splitting: false,
    define,
  },
  {
    entry: ['src/index.ts'],
    format: ['iife'],
    globalName: 'ghostbug',
    outDir: 'dist',
    minify: true,
    sourcemap: true,
    target: 'es2020',
    outExtension: () => ({ js: '.iife.js' }),
    define,
  },
]);
