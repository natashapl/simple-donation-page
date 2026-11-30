import astro from 'eslint-plugin-astro';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'dist/',
    'dist-demo/',
    'public-export/',
    '.astro/',
    '.test-sites/',
    '.lighthouseci/',
    'test-results/',
    'playwright-report/',
    'private/',
    'references/',
  ]),
  tseslint.configs.recommended,
  astro.configs.recommended,
  {
    // CommonJS configuration files load each other with require().
    files: ['**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
