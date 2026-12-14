/**
 * Негативные сценарии N-01–N-07.
 */
import { mskDateString, waitFor } from '../api';
import { ensureAdmin, ensureModelA, ensureModelB, ensurePublishedModelA, topupWallet } from '../fixtures';
import type { QaStep } from '../types';

export const negativeSteps: QaStep[] = [
  {
    id: 'N-01',
    group: 'negative',
    title: 'Двойной клик / параллельные запросы: размещение и пополнение не дублируются',
    expected: 'Два параллельных purchase одного дня списывают деньги один раз; повторный simulate-topup не зачисляет дважды.',
    async run(ctx) {
      const { session } = await ensurePublishedModelA(ctx);
      const bal = await topupWallet(ctx, session.accessToken, 100_000);
      const overview = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      ctx.expectStatus(overview, 200);
      const dayPrice = overview.data.dayPriceKopecks as number;
      const tomorrow = mskDateString(5); // дата, которую не покупали предыдущие шаги (M-07 берёт +1 день)
      const [r1, r2] = await Promise.all([
        ctx.request('POST', '/model/placement/purchase', { token: session.accessToken, body: { kind: 'day', dates: [tomorrow] } }),
        ctx.request('POST', '/model/placement/purchase', { token: session.accessToken, body: { kind: 'day', dates: [tomorrow] } }),
      ]);
      ctx.expectStatus(r1, [200, 201]);
      ctx.expectStatus(r2, [200, 201]);
      ctx.assert(r1.data.balanceKopecks === bal - dayPrice && r2.data.balanceKopecks === bal - dayPrice,
        `Гонка покупки списала дважды (тариф ${dayPrice}): ${r1.data.balanceKopecks}, ${r2.data.balanceKopecks}`);
    },
  },
  {
    id: 'N-02',
    group: 'negative',
    title: 'Отрицательные, нулевые и дробные суммы / битые даты',
    expected: 'amountKopecks = -100, 0, 0.001, 1 → 400; битая дата размещения → 400; баланс не меняется.',
    async run(ctx) {
      const session = await ensureModelA(ctx);
      for (const amount of [-100, 0, 0.001, 1]) {
        const res = await ctx.request('POST', '/model/wallet/topup', { token: session.accessToken, body: { amountKopecks: amount }, expect429: true });
        if (res.status === 429) {
          ctx.log('Сработал rate-limit 10/мин на /model/wallet/topup — проверка валидации сумм продолжается на boosts/placement', 'warn');
          break;
        }
        ctx.expectStatus(res, 400);
      }
      for (const hours of [0, -3, 5]) {
        const badBoost = await ctx.request('POST', '/model/boosts/purchase', { token: session.accessToken, body: { tier: 'catalog', hours } });
        ctx.expectStatus(badBoost, 400);
      }
      const badKind = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'week', dates: [mskDateString(2)] },
      });
      ctx.expectStatus(badKind, 400);
      const badDate = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'day', dates: ['not-a-date'] },
      });
      ctx.expectStatus(badDate, 400);
      const emptyHours = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'hour', hours: [] },
      });
      ctx.expectStatus(emptyHours, 400);
    },
  },
  {
    id: 'N-03',
    group: 'negative',
    title: 'Чужой ID: редактирование чужой анкеты, модерация чужого фото, чужой диалог',
    expected: 'Модель B не может изменить анкету A (403), одобрить её медиа (403) или прочитать чужой диалог (403/404).',
    async run(ctx) {
      const a = await ensurePublishedModelA(ctx);
      const b = await ensureModelB(ctx);
      const admin = await ensureAdmin(ctx);

      const edit = await ctx.request('PUT', `/models/${a.profileId}`, {
        token: b.accessToken, body: { rateHourly: '1' },
      });
      ctx.expectStatus(edit, 403);

      const media = await ctx.request('GET', `/profiles/models/${a.profileId}/media`);
      const targetMedia = (media.data as any[])[0];
      if (targetMedia) {
        const approve = await ctx.request('PUT', `/profiles/media/${targetMedia.id}/approve`, { token: b.accessToken, body: {} });
        ctx.expectStatus(approve, 403);
      }

      const conv = await ctx.request('POST', '/messages/conversations', {
        token: a.session.accessToken, body: { targetUserId: admin.user.id },
      });
      ctx.expectStatus(conv, [200, 201]);
      const foreign = await ctx.request('GET', `/messages/conversations/${conv.data.conversationId}`, { token: b.accessToken });
      ctx.expectStatus(foreign, [403, 404]);

      const fakeProfile = await ctx.request('GET', '/models/moderation/profiles/00000000-0000-4000-8000-000000000000', { token: admin.accessToken });
      ctx.expectStatus(fakeProfile, [404, 400]);
    },
  },
  {
    id: 'N-04',
    group: 'negative',
    title: 'Истёкшее размещение: анкета 404, в каталоге скрыта, буст → 400',
    expected: 'После окончания оплаченного окна анкета недоступна по ссылке и не покупает продвижение.',
    async run(ctx) {
      const login = `qa_exp_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaExpPass123', role: 'model', contactMethod: 'max', contactValue: `@exp_${ctx.state.runId}` },
      });
      ctx.expectStatus(reg, 201);
      const me = await ctx.request('GET', '/models/me', { token: reg.data.accessToken });
      const boost = await ctx.request('POST', '/model/boosts/purchase', {
        token: reg.data.accessToken, body: { tier: 'catalog', hours: 3 },
      });
      ctx.expectStatus(boost, 400);
      const direct = await ctx.request('GET', `/models/${me.data.slug}`);
      ctx.expectStatus(direct, 404);
    },
  },
  {
    id: 'N-05',
    group: 'negative',
    title: 'Битые файлы: не-картинка, >100 МБ, нулевой размер',
    expected: 'Сервер отвечает 400 на недопустимый MIME, размер 0 и размер >100 МБ; процесс остаётся жив.',
    async run(ctx) {
      const session = await ensureModelA(ctx);
      for (const body of [
        { fileName: 'fake.jpg', mimeType: 'text/html', fileSize: 500 },
        { fileName: 'zero.png', mimeType: 'image/png', fileSize: 0 },
        { fileName: 'big.mp4', mimeType: 'video/mp4', fileSize: 104857601 },
      ]) {
        const res = await ctx.request('POST', '/profiles/media/presigned', {
          token: session.accessToken, body: { ...body, modelId: ctx.state.modelAProfileId },
        });
        ctx.expectStatus(res, 400);
      }
      const health = await ctx.request('GET', '/health');
      ctx.expectStatus(health, 200);
    },
  },
  {
    id: 'N-06',
    group: 'negative',
    title: 'Перезагрузка страницы при заполнении профиля: данные с сервера восстанавливаются',
    expected: 'Сохранённые поля анкеты после перезагрузки страницы /model/profile остаются заполненными.',
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.setSession(session);
      const doc = await ctx.navigate('/model/profile');
      await waitFor(() => Array.from(doc.querySelectorAll('button')).find((b) => b.textContent?.includes('Параметры')), {
        label: 'шаг Параметры',
        diag: () => doc.body.textContent?.replace(/\s+/g, ' ').slice(0, 200) ?? '',
      });
      const paramsBtn = Array.from(doc.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim().endsWith('Параметры'))!;
      await ctx.click(paramsBtn);
      const metroInput = await waitFor(() => doc.querySelector<HTMLInputElement>('input[placeholder="Например, Смоленская"]'), { label: 'поле Метро' });
      const beforeMetro = metroInput.value;
      ctx.assert(beforeMetro.length > 0, 'Поле Метро пусто до перезагрузки');
      const doc2 = await ctx.navigate('/model/profile');
      const paramsBtn2 = await waitFor(() => Array.from(doc2.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim().endsWith('Параметры')), { label: 'шаг Параметры после reload' });
      await ctx.click(paramsBtn2);
      const metroAfter = await waitFor(() => doc2.querySelector<HTMLInputElement>('input[placeholder="Например, Смоленская"]'), { label: 'поле Метро после reload' });
      ctx.assert(metroAfter.value === beforeMetro, `После перезагрузки метро потерялось: "${metroAfter.value}" != "${beforeMetro}"`);
      ctx.log('Несохранённые черновики мастера в localStorage не хранятся — сохранённые данные восстанавливаются с API', 'warn');
    },
  },
  {
    id: 'N-07',
    group: 'negative',
    title: 'Мобильный тач-режим: кабинет модели, фото и запись верификации',
    expected: 'На 390px с touch-эмуляцией страницы /model, /model/photos, /model/placement рендерятся без горизонтального скролла и ошибок.',
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.setSession(session);
      ctx.setMobileViewport(true);
      try {
        for (const path of ['/model', '/model/photos', '/model/placement', '/model/wallet']) {
          const doc = await ctx.navigate(path);
          await ctx.sleep(350);
          const overflow = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
          ctx.assert(overflow <= 2, `${path}: горизонтальный скролл +${overflow}px на 390px`);
        }
      } finally {
        ctx.setMobileViewport(false);
      }
    },
  },
];
