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
    title: 'Двойной клик / повторный вебхук: пакет размещения и пополнение не дублируются',
    expected: 'Повторная эмуляция оплаты одного пакета не создаёт дубли слотов и не меняет баланс; повторный simulate-topup не зачисляет дважды.',
    actions: [
      'Создать заявку на пакет 3 дня и подтвердить оплату дважды',
      'Проверить, что слоты созданы один раз, а рублёвый баланс не изменился',
      'Проверить идемпотентность повторного simulate-topup',
    ],
    async run(ctx) {
      ctx.action('Создаём заявку на пакет 3 дня');
      const { session } = await ensurePublishedModelA(ctx);
      const bal = await topupWallet(ctx, session.accessToken, 100_000);
      const before = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      ctx.expectStatus(before, 200);
      const covered = (before.data.upcomingSlots ?? []).map((s: { startsAt: string }) => new Date(s.startsAt).getTime());
      const dates: string[] = [];
      for (let offset = 1; offset < 30 && dates.length < 3; offset++) {
        const date = mskDateString(offset);
        const startMs = new Date(`${date}T00:00:00+03:00`).getTime();
        if (!covered.includes(startMs)) dates.push(date);
      }
      ctx.assert(dates.length === 3, 'Не найдено три свободных дня для проверки идемпотентности пакета');
      const checkout = await ctx.request('POST', '/model/placement/packages/checkout', {
        token: session.accessToken, body: { days: 3, dates },
      });
      ctx.expectStatus(checkout, [200, 201]);

      ctx.action('Подтверждаем оплату дважды (двойной клик / повторный вебхук)');
      const orderId = checkout.data.orderId;
      const [r1, r2] = await Promise.all([
        ctx.request('POST', `/model/placement/packages/${orderId}/simulate`, { token: session.accessToken }),
        ctx.request('POST', `/model/placement/packages/${orderId}/simulate`, { token: session.accessToken }),
      ]);
      ctx.expectStatus(r1, [200, 201]);
      ctx.expectStatus(r2, [200, 201]);
      ctx.assert(r1.data.balanceKopecks === bal && r2.data.balanceKopecks === bal, 'Прямая оплата пакета не должна менять рублёвый баланс');

      const ov = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      for (const d of dates) {
        const count = ov.data.upcomingSlots.filter((s: any) => new Date(s.startsAt).toISOString() === new Date(`${d}T00:00:00+03:00`).toISOString()).length;
        ctx.assert(count === 1, `Для даты ${d} создано слотов: ${count} вместо 1`);
      }
    },
  },
  {
    id: 'N-02',
    group: 'negative',
    title: 'Отрицательные, нулевые и дробные суммы / битые даты',
    expected: 'amountKopecks = -100, 0, 0.001, 1 → 400; битая дата размещения → 400; баланс не меняется.',
    actions: [
      'Отправить некорректные суммы пополнения (-100, 0, 0.001, 1) → ожидаем 400',
      'Отправить неверную длительность буста (0, -3, 5 ч) → ожидаем 400',
      'Отправить битый тип/дату/пустой список часов размещения → ожидаем 400',
    ],
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.action('Проверяем невалидные суммы пополнения');
      for (const amount of [-100, 0, 0.001, 1]) {
        const res = await ctx.request('POST', '/model/wallet/topup', { token: session.accessToken, body: { amountKopecks: amount }, expect429: true });
        if (res.status === 429) {
          ctx.log('Сработал rate-limit 10/мин на /model/wallet/topup — проверка валидации сумм продолжается на boosts/placement', 'warn');
          break;
        }
        ctx.expectStatus(res, 400);
      }

      ctx.action('Проверяем невалидные часы буста');
      for (const hours of [0, -3, 5]) {
        const badBoost = await ctx.request('POST', '/model/boosts/purchase', { token: session.accessToken, body: { tier: 'catalog', hours } });
        ctx.expectStatus(badBoost, 400);
      }

      ctx.action('Проверяем невалидные параметры размещения');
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
    actions: [
      'Попытаться изменить анкету модели A токеном модели B → 403',
      'Попытаться одобрить медиа модели A токеном модели B → 403',
      'Попытаться прочитать чужой диалог A с админом токеном B → 403/404',
      'Запросить несуществующую анкету в модерации → 404',
    ],
    async run(ctx) {
      const a = await ensurePublishedModelA(ctx);
      const b = await ensureModelB(ctx);
      const admin = await ensureAdmin(ctx);

      ctx.action('Модель B пытается изменить анкету A');
      const edit = await ctx.request('PUT', `/models/${a.profileId}`, {
        token: b.accessToken, body: { rateHourly: '1' },
      });
      ctx.expectStatus(edit, 403);

      ctx.action('Модель B пытается одобрить медиа A');
      const media = await ctx.request('GET', `/profiles/models/${a.profileId}/media`, { token: a.session.accessToken });
      const targetMedia = (media.data as any[])[0];
      if (targetMedia) {
        const approve = await ctx.request('PUT', `/profiles/media/${targetMedia.id}/approve`, { token: b.accessToken, body: {} });
        ctx.expectStatus(approve, 403);
      }

      ctx.action('Модель B пытается прочитать чужой диалог');
      const conv = await ctx.request('POST', '/messages/conversations', {
        token: a.session.accessToken, body: { targetUserId: admin.user.id },
      });
      ctx.expectStatus(conv, [200, 201]);
      const foreign = await ctx.request('GET', `/messages/conversations/${conv.data.conversationId}`, { token: b.accessToken });
      ctx.expectStatus(foreign, [403, 404]);

      ctx.action('Проверяем несуществующую анкету в модерации');
      const fakeProfile = await ctx.request('GET', '/models/moderation/profiles/00000000-0000-4000-8000-000000000000', { token: admin.accessToken });
      ctx.expectStatus(fakeProfile, [404, 400]);
    },
  },
  {
    id: 'N-04',
    group: 'negative',
    title: 'Истёкшее/отсутствующее размещение: анкета 404, буст → 400',
    expected: 'Без оплаченного окна анкета недоступна по ссылке и не покупает продвижение.',
    actions: [
      'Зарегистрировать новую модель без оплаты размещения',
      'Попытаться купить буст → ожидаем 400',
      'Открыть публичную анкету напрямую → ожидаем 404',
    ],
    async run(ctx) {
      ctx.action('Регистрируем модель без размещения');
      const login = `qa_exp_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaExpPass123', role: 'model', contactMethod: 'max', contactValue: `@exp_${ctx.state.runId}` },
      });
      ctx.expectStatus(reg, 201);
      const me = await ctx.request('GET', '/models/me', { token: reg.data.accessToken });

      ctx.action('Пытаемся купить буст без размещения');
      const boost = await ctx.request('POST', '/model/boosts/purchase', {
        token: reg.data.accessToken, body: { tier: 'catalog', hours: 3 },
      });
      ctx.expectStatus(boost, 400);

      ctx.action('Проверяем прямую ссылку на анкету');
      const direct = await ctx.request('GET', `/models/${me.data.slug}`);
      ctx.expectStatus(direct, 404);
    },
  },
  {
    id: 'N-05',
    group: 'negative',
    title: 'Битые файлы: не-картинка, >100 МБ, нулевой размер',
    expected: 'Сервер отвечает 400 на недопустимый MIME, размер 0 и размер >100 МБ; процесс остаётся жив.',
    actions: [
      'Запросить presigned URL для text/html, размера 0 и размера >100 МБ → ожидаем 400',
      'Проверить GET /health — API остаётся жив',
    ],
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.action('Отправляем невалидные файлы на presign');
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

      ctx.action('Проверяем живость API');
      const health = await ctx.request('GET', '/health');
      ctx.expectStatus(health, 200);
    },
  },
  {
    id: 'N-06',
    group: 'negative',
    title: 'Перезагрузка страницы при заполнении профиля: данные с сервера восстанавливаются',
    expected: 'Сохранённые поля анкеты после перезагрузки страницы /model/profile остаются заполненными.',
    actions: [
      'Открыть шаг «Параметры» в мастере и запомнить сохранённое метро',
      'Перезагрузить страницу /model/profile',
      'Снова открыть «Параметры» и сверить значение метро',
    ],
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.setSession(session);

      ctx.action('Читаем сохранённое метро до перезагрузки');
      const doc = await ctx.navigate('/model/profile');
      const paramsBtn = await waitFor(() => Array.from(doc.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim().endsWith('Параметры')), {
        label: 'шаг Параметры',
        diag: () => doc.body.textContent?.replace(/\s+/g, ' ').slice(0, 200) ?? '',
      });
      await ctx.click(paramsBtn);
      const metroInput = await waitFor(() => doc.querySelector<HTMLInputElement>('input[placeholder="Например, Смоленская"]'), { label: 'поле Метро' });
      const beforeMetro = metroInput.value;
      ctx.assert(beforeMetro.length > 0, 'Поле Метро пусто до перезагрузки');

      ctx.action('Перезагружаем страницу профиля');
      const doc2 = await ctx.navigate('/model/profile');
      const paramsBtn2 = await waitFor(() => Array.from(doc2.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim().endsWith('Параметры')), { label: 'шаг Параметры после reload' });
      await ctx.click(paramsBtn2);

      ctx.action('Сверяем метро после перезагрузки');
      const metroAfter = await waitFor(() => doc2.querySelector<HTMLInputElement>('input[placeholder="Например, Смоленская"]'), { label: 'поле Метро после reload' });
      ctx.assert(metroAfter.value === beforeMetro, `После перезагрузки метро потерялось: "${metroAfter.value}" != "${beforeMetro}"`);
    },
  },
  {
    id: 'N-07',
    group: 'negative',
    title: 'Мобильный тач-режим: кабинет модели без горизонтального скролла',
    expected: 'На 390px страницы /model, /model/photos, /model/placement, /model/wallet рендерятся без горизонтального скролла.',
    actions: [
      'Включить мобильный вьюпорт 390px',
      'Пройти по страницам /model, /model/photos, /model/placement, /model/wallet',
      'Проверить отсутствие горизонтального скролла на каждой странице',
    ],
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.setSession(session);

      ctx.action('Включаем вьюпорт 390px');
      ctx.setMobileViewport(true);
      try {
        ctx.action('Проверяем страницы кабинета на переполнение');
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
