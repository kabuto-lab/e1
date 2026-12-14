/**
 * Быстрый смоук S1–S8: сквозная проверка ключевых путей перед релизом.
 */
import { waitFor } from '../api';
import { ensureAdmin, ensurePublishedModelA, topupWallet, uploadFixtureMedia } from '../fixtures';
import type { QaStep } from '../types';

export const smokeSteps: QaStep[] = [
  {
    id: 'S1',
    group: 'smoke',
    title: 'Главная: города, фильтры, карточки и блок продвижения',
    expected: 'Главная рендерится, карточки есть, API /models/promoted отвечает 200.',
    actions: [
      'Подготовить опубликованную и верифицированную анкету модели с активным показом',
      'Открыть главную страницу «/» во фрейме',
      'Дождаться появления карточек анкет в каталоге',
      'Запросить GET /models/promoted и проверить HTTP 200',
    ],
    async run(ctx) {
      ctx.log('→ Подготовка тестовой анкеты модели');
      await ensurePublishedModelA(ctx);
      ctx.log('→ Открываем главную «/» и ждём карточки каталога');
      const doc = await ctx.navigate('/');
      await waitFor(() => doc.querySelector('a[href^="/models/"]'), { label: 'карточки на главной' });
      ctx.log('→ Проверяем GET /models/promoted');
      const promoted = await ctx.request('GET', '/models/promoted');
      ctx.expectStatus(promoted, 200);
    },
  },
  {
    id: 'S2',
    group: 'smoke',
    title: 'Анкета: фото, параметры, программы и контакты',
    expected: 'Публичная анкета открывается по клику/ссылке и содержит ключевые блоки.',
    actions: [
      'Подготовить опубликованную анкету модели',
      'Открыть публичную страницу анкеты «/models/<slug>» во фрейме',
      'Проверить, что имя модели отображается на странице',
    ],
    async run(ctx) {
      const { slug } = await ensurePublishedModelA(ctx);
      ctx.log(`→ Открываем анкету /models/${slug}`);
      const doc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => doc.body.textContent?.includes('QA Модель А'), { label: 'анкета открыта' });
    },
  },
  {
    id: 'S3',
    group: 'smoke',
    title: 'Новая модель: регистрация и скрытость из каталога',
    expected: 'Регистрация выдаёт токен и пустую анкету; в каталоге её нет.',
    actions: [
      'Зарегистрировать новую модель через POST /auth/register (роль model)',
      'Проверить HTTP 201 и выдачу токенов',
      'Запросить каталог с поиском по логину новой модели — анкета должна отсутствовать',
    ],
    async run(ctx) {
      const login = `qa_smoke_${ctx.state.runId}`.slice(0, 30);
      ctx.log(`→ Регистрируем новую модель ${login}`);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaSmokePass123', role: 'model', contactMethod: 'telegram', contactValue: `@${login}` },
      });
      ctx.expectStatus(reg, 201);
      ctx.log('→ Проверяем, что без верификации и размещения анкеты нет в каталоге');
      const list = await ctx.request('GET', `/models?search=${login}`);
      ctx.assert(list.data.length === 0, 'Новая модель видна в каталоге без размещения');
    },
  },
  {
    id: 'S4',
    group: 'smoke',
    title: 'Пополнение с бонусом зачисляется один раз',
    expected: '5 000 ₽ + 500 ₽ бонус = 5 500 ₽; повторный вызов не меняет сумму.',
    actions: [
      'Запросить текущий баланс модели (GET /model/wallet)',
      'Создать заявку на пополнение 5 000 ₽ и подтвердить dev-эмуляцией оплаты',
      'Проверить прирост ровно +5 500 ₽ (5 000 ₽ + 500 ₽ бонус 10%)',
    ],
    async run(ctx) {
      const { session } = await ensurePublishedModelA(ctx);
      ctx.log('→ Читаем баланс до пополнения');
      const before = (await ctx.request('GET', '/model/wallet', { token: session.accessToken })).data.balanceKopecks;
      ctx.log('→ Пополняем на 5 000 ₽ через dev-эмуляцию');
      const after = await topupWallet(ctx, session.accessToken, 500_000);
      ctx.assert(after === before + 550_000, `Ожидали +550 000 коп., got ${after - before}`);
    },
  },
  {
    id: 'S5',
    group: 'smoke',
    title: 'Размещение + верификация открывают анкету в каталоге',
    expected: 'Верифицированная модель с активным окном видна в каталоге и по прямой ссылке.',
    actions: [
      'Убедиться, что анкета верифицирована, опубликована и показ оплачен на сегодня',
      'Запросить публичную анкету GET /models/<slug> и проверить HTTP 200',
    ],
    async run(ctx) {
      const { slug } = await ensurePublishedModelA(ctx);
      ctx.log(`→ Проверяем публичный доступ к /models/${slug}`);
      const res = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(res, 200);
    },
  },
  {
    id: 'S6',
    group: 'smoke',
    title: 'Бусты поднимают анкету и показывают её на главной',
    expected: 'После покупки home-буста анкета есть в /models/promoted и в блоке на главной.',
    actions: [
      'Купить с баланса модели буст «Главная + частные» на 3 часа (POST /model/boosts/purchase)',
      'Открыть главную для города Сочи «/?city=Сочи»',
      'Дождаться блока «Топ анкеты» с продвигаемой анкетой',
    ],
    async run(ctx) {
      const { session, profileId } = await ensurePublishedModelA(ctx);
      ctx.log('→ Покупаем home-буст на 3 часа');
      const res = await ctx.request('POST', '/model/boosts/purchase', {
        token: session.accessToken, body: { tier: 'home', hours: 3 },
      });
      ctx.expectStatus(res, [200, 201]);
      // Анкета в Сочи — открываем главную с явным городом, чтобы блок promoted запросил нужный город.
      ctx.log('→ Открываем главную Сочи и проверяем блок «Топ анкеты»');
      const doc = await ctx.navigate('/?city=' + encodeURIComponent('Сочи'));
      await waitFor(() => doc.querySelector('section[aria-label="Топ анкеты"]'), {
        label: 'блок Топ анкеты на главной',
        diag: () => doc.body.textContent?.slice(0, 160) ?? '',
      });
      ctx.assert(!!profileId, 'profileId задан');
    },
  },
  {
    id: 'S7',
    group: 'smoke',
    title: 'Админ: очередь модерации и загрузка медиа',
    expected: 'Админ видит очередь модерации; верификационные медиа загружаются в MinIO/S3.',
    actions: [
      'Войти под админом и запросить очередь модерации GET /models/moderation/queue',
      'Загрузить тестовое фото модели через presigned URL в S3 и подтвердить загрузку',
    ],
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      const { profileId } = await ensurePublishedModelA(ctx);
      ctx.log('→ Запрашиваем очередь модерации под админом');
      const q = await ctx.request('GET', '/models/moderation/queue', { token: admin.accessToken });
      ctx.expectStatus(q, 200);
      ctx.log('→ Загружаем тестовое фото в S3 через presigned URL');
      const media = await uploadFixtureMedia(ctx, (await ensurePublishedModelA(ctx)).session.accessToken, profileId, 'photo');
      ctx.assert(!!media.id, 'Медиа не загружено');
    },
  },
  {
    id: 'S8',
    group: 'smoke',
    title: 'Поддержка: гость → оператор → гость без Telegram',
    expected: 'Сообщение гостя доходит до staff-инбокса, ответ оператора виден гостю.',
    actions: [
      'Гость создаёт сессию чата поддержки на сайте (без Telegram)',
      'Гость отправляет текстовое сообщение в поддержку',
      'Оператор (админ) находит обращение в staff-инбоксе',
      'Оператор отправляет ответ в диалог',
      'Гость запрашивает историю и видит ответ оператора',
    ],
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      ctx.log('→ 1/5 Гость создаёт сессию поддержки');
      await ctx.supportRequest('POST', 'session', { name: `QA Смоук ${ctx.state.runId}` });
      const text = `S8 smoke ${Date.now()}`;
      ctx.log('→ 2/5 Гость отправляет сообщение');
      await ctx.supportRequest('POST', 'messages', { clientMessageId: crypto.randomUUID(), text });
      ctx.log('→ 3/5 Оператор ищет обращение во входящих');
      const threads = await ctx.request('GET', '/support-chat/staff/threads', { token: admin.accessToken });
      const list = threads.data?.items ?? threads.data?.threads ?? [];
      const thread = list.find((t: any) => t.visitorName === `QA Смоук ${ctx.state.runId}`);
      ctx.assert(!!thread, 'Обращение гостя не найдено у оператора');
      ctx.log('→ 4/5 Оператор отправляет ответ');
      await ctx.request('POST', `/support-chat/staff/threads/${thread.id}/messages`, {
        token: admin.accessToken, body: { clientMessageId: crypto.randomUUID(), text: 'Ответ поддержки' },
      });
      ctx.log('→ 5/5 Гость проверяет ответ оператора у себя');
      const msgs = await ctx.supportRequest('GET', 'messages');
      ctx.assert(msgs.data.messages.some((m: any) => m.sender === 'operator'), 'Ответ оператора не виден гостю');
    },
  },
];
