const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const ROOT = join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

const FOR_MODELS_FILES = [
  'page/For-Models/ui/MainTerms.tsx',
  'page/For-Models/ui/MainFaq.tsx',
  'page/For-Models/ui/MainPayout.tsx',
  'page/For-Models/ui/MainFinalCta.tsx',
  'page/For-Models/ui/FAQ.tsx',
  'page/For-Models/ui/SocialProof.tsx',
  'page/For-Models/ui/HowItWorks.tsx',
  'page/For-Models/ui/SafeDeal.tsx',
  'page/For-Models/ui/FinalCTA.tsx',
  'page/Auth/index.tsx',
];

const FORBIDDEN_PATTERNS = [
  /баланс/i,
  /банк\s+часов/i,
  /пополнен/i,
  /дни\s+или\s+часы\s+показа/i,
  /часы\s+показа/i,
  /буст/i,
  /Топ анкеты/i,
  /Показать телефон/i,
  /стоимость размещения\s*×\s*2/i,
  /\/contacts/i,
  /20\s*₽/i,
  /300\s*₽\/сут/i,
];

test('/for-models, /login и /model/profile не содержат старых условий размещения', () => {
  for (const rel of [...FOR_MODELS_FILES, 'app/model/profile/page.tsx']) {
    const src = read(rel);
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.equal(pattern.test(src), false, `${rel}: найдено устаревшее ${pattern}`);
    }
  }
});

test('FAQ главной и /help не упоминают «Показать телефон», часы показа и мёртвый /contacts', () => {
  for (const rel of ['page/Home/ui/TrustContent.tsx', 'page/Help/ui/faqContent.tsx']) {
    const src = read(rel);
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.equal(pattern.test(src), false, `${rel}: найдено устаревшее ${pattern}`);
    }
  }
});

test('справка модели в чате и на главной описывает пакеты и перенос дат без бустов', () => {
  for (const rel of ['components/chat/ChatHelpPanel.tsx', 'app/model/page.tsx']) {
    const src = read(rel);
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.equal(pattern.test(src), false, `${rel}: найдено устаревшее ${pattern}`);
    }
    assert.match(src, /перенести/i, `${rel}: должна быть подсказка о переносе дат`);
    assert.match(src, /3\s*дня|3,\s*7\s*или\s*30/i, `${rel}: должны быть пакеты 3/7/30 дней`);
  }
});

test('навигация, шапка, подвал и /help не ведут на удалённый маршрут /contacts', () => {
  for (const rel of [
    'components/Header.tsx',
    'components/Footer.tsx',
    'components/MobileNavDrawer.tsx',
    'lib/public-mobile-nav.ts',
    'page/Help/index.tsx',
    'page/Help/ui/faqContent.tsx',
  ]) {
    assert.equal(/["'`]\/contacts["'`]/.test(read(rel)), false, `${rel}: осталась ссылка /contacts`);
  }
});

test('статистика не содержит нерабочих метрик формы связи и чата на платформе', () => {
  for (const rel of ['app/model/stats/page.tsx', 'app/dashboard/statistics/page.tsx']) {
    const src = read(rel);
    assert.doesNotMatch(src, /Открыли форму связи/, `${rel}: осталась метрика формы связи`);
    assert.doesNotMatch(src, /Сообщение на платформе/, `${rel}: осталась метрика сообщений на платформе`);
    for (const channel of ['phone', 'telegram', 'whatsapp', 'max']) {
      assert.ok(src.includes(`${channel}:`), `${rel}: нет канала ${channel}`);
    }
  }
});

test('в профиле модели нет поля Email, а регистрация требует только логин и пароль', () => {
  assert.doesNotMatch(read('app/model/profile/page.tsx'), /contactEmail|contact-email/, 'в мастере анкеты остался Email');
  const reg = read('page/Auth/ui/RegistrationForm.tsx');
  assert.doesNotMatch(reg, /Способ связи|contactMethod/, 'в форме регистрации остался выбор способа связи');
  assert.doesNotMatch(read('page/Auth/ui/AuthCard.tsx'), /contactMethod|contactValue/, 'AuthCard всё ещё отправляет способ связи');
});
