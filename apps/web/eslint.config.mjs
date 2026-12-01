// ESLint 9 flat config для Next.js 15 (eslint-config-next подключается через FlatCompat).
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const __dirname = dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: __dirname });

/**
 * Пока весь проект на предупреждениях: ошибки уровня 'error' понижаются до 'warn',
 * чтобы линт не «ронял» проект. Когда код почистим — убрать allWarn().
 */
function allWarn(configs) {
  const toWarn = (v) => {
    if (v === 'error' || v === 2) return 'warn';
    if (Array.isArray(v) && (v[0] === 'error' || v[0] === 2)) return ['warn', ...v.slice(1)];
    return v;
  };
  return configs.map((c) =>
    c.rules
      ? { ...c, rules: Object.fromEntries(Object.entries(c.rules).map(([k, v]) => [k, toWarn(v)])) }
      : c,
  );
}

export default allWarn([
  {
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'public/**', 'next-env.d.ts'],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // CommonJS-конфиги (next.config.js и т.п.): require здесь легален.
    files: ['*.config.js', '**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]).concat({
  // Строгие правила — ошибки (идут после allWarn, поэтому не понижаются).
  rules: {
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
    ],
    '@next/next/no-img-element': 'error',
    'react-hooks/exhaustive-deps': 'error',
  },
});
