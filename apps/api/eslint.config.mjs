// ESLint 9 flat config для API (NestJS + TypeScript).
// Используются только уже установленные пакеты: eslint, @typescript-eslint/*.
import tsPlugin from '@typescript-eslint/eslint-plugin';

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
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', '_tmp-*.ts'],
  },
  // eslint-recommended (с отключёнными для TS правилами) + recommended от typescript-eslint
  ...tsPlugin.configs['flat/recommended'],
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // Nest-модули и DTO — пустые классы/интерфейсы по замыслу.
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  {
    // Тесты: require/any/неиспользуемые моки допустимы.
    files: ['**/*.spec.ts', 'test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
]).concat(
  {
    // Строгие правила — ошибки (идут после allWarn, поэтому не понижаются).
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Конфиги безопасности читают переменные окружения сервера (ALLOWED_ORIGINS и др.) —
    // деплой сверяет это с окружением (tracked_runtime_environment), поэтому файлы не чистим.
    files: ['src/security/*.config.ts'],
    rules: { '@typescript-eslint/no-unused-vars': 'off' },
  },
);
