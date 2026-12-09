import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettierConfig from 'eslint-config-prettier';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettierConfig,
  globalIgnores([
    '.next/**',
    '.agents/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'jest.config.js',
    'infra/scripts/**',
  ]),
]);

export default eslintConfig;
