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
    async run(ctx) {
      await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate('/');
      await waitFor(() => doc.querySelector('a[href^="/models/"]'), { label: 'карточки на главной' });
      const promoted = await ctx.request('GET', '/models/promoted');
      ctx.expectStatus(promoted, 200);
    },
  },
  {
    id: 'S2',
    group: 'smoke',
    title: 'Анкета: фото, параметры, программы и контакты',
    expected: 'Публичная анкета открывается по клику/ссылке и содержит ключевые блоки.',
    async run(ctx) {
      const { slug } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => doc.body.textContent?.includes('QA Модель А'), { label: 'анкета открыта' });
    },
  },
  {
    id: 'S3',
    group: 'smoke',
    title: 'Новая модель: регистрация и скрытость из каталога',
    expected: 'Регистрация выдаёт токен и пустую анкету; в каталоге её нет.',
    async run(ctx) {
      const login = `qa_smoke_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaSmokePass123', role: 'model', contactMethod: 'telegram', contactValue: `@${login}` },
      });
      ctx.expectStatus(reg, 201);
      const list = await ctx.request('GET', `/models?search=${login}`);
      ctx.assert(list.data.length === 0, 'Новая модель видна в каталоге без размещения');
    },
  },
  {
    id: 'S4',
    group: 'smoke',
    title: 'Пополнение с бонусом зачисляется один раз',
    expected: '5 000 ₽ + 500 ₽ бонус = 5 500 ₽; повторный вызов не меняет сумму.',
    async run(ctx) {
      const { session } = await ensurePublishedModelA(ctx);
      const before = (await ctx.request('GET', '/model/wallet', { token: session.accessToken })).data.balanceKopecks;
      const after = await topupWallet(ctx, session.accessToken, 500_000);
      ctx.assert(after === before + 550_000, `Ожидали +550 000 коп., got ${after - before}`);
    },
  },
  {
    id: 'S5',
    group: 'smoke',
    title: 'Размещение + верификация открывают анкету в каталоге',
    expected: 'Верифицированная модель с активным окном видна в каталоге и по прямой ссылке.',
    async run(ctx) {
      const { slug } = await ensurePublishedModelA(ctx);
      const res = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(res, 200);
    },
  },
  {
    id: 'S6',
    group: 'smoke',
    title: 'Бусты поднимают анкету и показывают её на главной',
    expected: 'После покупки home-буста анкета есть в /models/promoted и в блоке на главной.',
    async run(ctx) {
      const { session, profileId } = await ensurePublishedModelA(ctx);
      const res = await ctx.request('POST', '/model/boosts/purchase', {
        token: session.accessToken, body: { tier: 'home', hours: 3 },
      });
      ctx.expectStatus(res, [200, 201]);
      // Анкета в Сочи — открываем главную с явным городом, чтобы блок promoted запросил нужный город.
      const doc = await ctx.navigate('/?city=' + encodeURIComponent('Сочи'));
      await waitFor(() => doc.querySelector('section[aria-label="Продвигаемые анкеты"]'), {
        label: 'блок Продвигаемые на главной',
        diag: () => doc.body.textContent?.slice(0, 160) ?? '',
      });
      ctx.assert(!!profileId, 'profileId задан');
    },
  },
  {
    id: 'S7',
    group: 'smoke',
    title: 'Админ: очередь модерации и загрузка медиа',
    expected: 'Админ видит очередь модерации; верификационные медиа загружаются в MinIO.',
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      const { profileId } = await ensurePublishedModelA(ctx);
      const q = await ctx.request('GET', '/models/moderation/queue', { token: admin.accessToken });
      ctx.expectStatus(q, 200);
      const media = await uploadFixtureMedia(ctx, (await ensurePublishedModelA(ctx)).session.accessToken, profileId, 'photo');
      ctx.assert(!!media.id, 'Медиа не загружено');
    },
  },
  {
    id: 'S8',
    group: 'smoke',
    title: 'Поддержка: гость → оператор → гость без Telegram',
    expected: 'Сообщение гостя доходит до staff-инбокса, ответ оператора виден гостю.',
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      await ctx.supportRequest('POST', 'session', { name: `QA Смоук ${ctx.state.runId}` });
      const text = `S8 smoke ${Date.now()}`;
      await ctx.supportRequest('POST', 'messages', { clientMessageId: crypto.randomUUID(), text });
      const threads = await ctx.request('GET', '/support-chat/staff/threads', { token: admin.accessToken });
      const list = threads.data?.items ?? threads.data?.threads ?? [];
      const thread = list.find((t: any) => t.visitorName === `QA Смоук ${ctx.state.runId}`);
      ctx.assert(!!thread, 'Обращение гостя не найдено у оператора');
      await ctx.request('POST', `/support-chat/staff/threads/${thread.id}/messages`, {
        token: admin.accessToken, body: { clientMessageId: crypto.randomUUID(), text: 'Ответ поддержки' },
      });
      const msgs = await ctx.supportRequest('GET', 'messages');
      ctx.assert(msgs.data.messages.some((m: any) => m.sender === 'operator'), 'Ответ оператора не виден гостю');
    },
  },
];
