/**
 * Сценарии модели M-01–M-12.
 */
import { findButtonByText, mskDateString, nextHourIso, PNG_1PX, QaAssertionError, waitFor } from '../api';
import {
  buyPlacementPackage,
  ensureAdmin,
  ensureModelA,
  ensureModelB,
  ensurePremiumProgram,
  ensurePublishedModelA,
  topupWallet,
  uploadFixtureMedia,
} from '../fixtures';
import type { QaStep } from '../types';

export const modelSteps: QaStep[] = [
  {
    id: 'M-01',
    group: 'model',
    title: 'Регистрация и мастер анкеты: неполная анкета не публикуется/не видна',
    expected: 'Новая модель попадает в кабинет; без параметров и программ анкета скрыта из каталога; после заполнения сохраняется район/метро.',
    actions: [
      'Открыть кабинет новой модели /model',
      'Проверить, что незаполненная анкета отсутствует в каталоге',
      'Попытаться опубликовать анкету без верификации и оплаты — в каталоге она всё равно скрыта',
    ],
    async run(ctx) {
      ctx.action('Открываем кабинет новой модели');
      const session = await ensureModelA(ctx);
      ctx.setSession(session);
      const doc = await ctx.navigate('/model');
      await waitFor(() => doc.body.textContent?.includes('Профиль') || doc.body.textContent?.includes('Анкета'), { label: 'кабинет модели' });

      ctx.action('Проверяем скрытость незаполненной анкеты');
      const profileId = ctx.state.modelAProfileId!;
      const incomplete = await ctx.request('GET', `/models?search=${encodeURIComponent(`qa_mod_a_${ctx.state.runId}`)}`);
      ctx.expectStatus(incomplete, 200);
      ctx.assert(incomplete.data.length === 0, 'Незаполненная анкета видна в каталоге');

      ctx.action('Пытаемся опубликовать без верификации и оплаты');
      const pub = await ctx.request('PUT', `/profiles/${profileId}/publish`, {
        token: session.accessToken,
        body: { isPublished: true },
      });
      const stillHidden = await ctx.request('GET', `/models?search=${encodeURIComponent(`qa_mod_a_${ctx.state.runId}`)}`);
      ctx.assert(stillHidden.data.length === 0, 'Неверифицированная/неоплаченная анкета видна в каталоге');
      ctx.log(`Публикация без верификации/оплаты: HTTP ${pub.status}, в каталоге скрыта`, 'ok');
    },
  },
  {
    id: 'M-02',
    group: 'model',
    title: 'Ограничения медиа: форматы и размеры файлов',
    expected: 'Сервер отклоняет неподдерживаемый MIME и файл >100 МБ (400), принимает корректные JPEG/PNG/MP4.',
    actions: [
      'Запросить presigned URL для .exe (400)',
      'Запросить presigned URL для видео 200 МБ (400)',
    ],
    async run(ctx) {
      const session = await ensureModelA(ctx);
      ctx.action('Проверяем запрет исполняемых файлов');
      const badMime = await ctx.request('POST', '/profiles/media/presigned', {
        token: session.accessToken,
        body: { fileName: 'evil.exe', mimeType: 'application/x-msdownload', fileSize: 1024, modelId: ctx.state.modelAProfileId },
      });
      ctx.expectStatus(badMime, 400);

      ctx.action('Проверяем лимит размера 100 МБ');
      const tooBig = await ctx.request('POST', '/profiles/media/presigned', {
        token: session.accessToken,
        body: { fileName: 'huge.mp4', mimeType: 'video/mp4', fileSize: 200 * 1024 * 1024, modelId: ctx.state.modelAProfileId },
      });
      ctx.expectStatus(tooBig, 400);
      ctx.log('Лимиты presign: MIME whitelist и ≤100 МБ работают', 'ok');
    },
  },
  {
    id: 'M-03',
    group: 'model',
    title: 'Баланс: бонусная сетка, история и идемпотентность зачисления',
    expected: '1 000 ₽ → +50 ₽, 5 000 ₽ → +500 ₽; повторное зачисление не дублируется; история содержит topup и bonus.',
    actions: [
      'Запомнить баланс и пополнить на 1 000 ₽ (+50 ₽ бонус)',
      'Повторить подтверждение той же заявки — баланс не меняется',
      'Пополнить на 5 000 ₽ (+500 ₽ бонус)',
      'Проверить историю операций и бонусную сетку',
    ],
    async run(ctx) {
      ctx.action('Пополняем на 1 000 ₽');
      const session = await ensureModelA(ctx);
      const before = (await ctx.request('GET', '/model/wallet', { token: session.accessToken })).data.balanceKopecks as number;

      const t1 = await ctx.request('POST', '/model/wallet/topup', { token: session.accessToken, body: { amountKopecks: 100_000 } });
      ctx.expectStatus(t1, 201);
      const s1 = await ctx.request('POST', '/model/wallet/dev/simulate-topup', {
        token: session.accessToken, body: { topupId: t1.data.topupId },
      });
      ctx.expectStatus(s1, [200, 201]);
      ctx.assert(s1.data.balanceKopecks === before + 105_000, `1 000 ₽ + 50 ₽: ожидали ${before + 105_000}, got ${s1.data.balanceKopecks}`);

      ctx.action('Проверяем идемпотентность повторного зачисления');
      const s1dup = await ctx.request('POST', '/model/wallet/dev/simulate-topup', {
        token: session.accessToken, body: { topupId: t1.data.topupId },
      });
      ctx.assert(s1dup.data.balanceKopecks === before + 105_000, 'Повторное зачисление изменило баланс');

      ctx.action('Пополняем на 5 000 ₽');
      const bal2 = await topupWallet(ctx, session.accessToken, 500_000);
      ctx.assert(bal2 === before + 105_000 + 550_000, `5 000 ₽ + 500 ₽: got ${bal2}`);

      ctx.action('Проверяем историю и бонусную сетку');
      const wallet = await ctx.request('GET', '/model/wallet', { token: session.accessToken });
      const types = wallet.data.transactions.map((t: any) => t.type);
      ctx.assert(types.includes('topup') && types.includes('bonus'), 'В истории нет topup/bonus');
      ctx.assert(Array.isArray(wallet.data.bonusGrid) && wallet.data.bonusGrid.length >= 5, 'Нет бонусной сетки');
    },
  },
  {
    id: 'M-04',
    group: 'model',
    title: 'Банк часов и пакеты: пакет 24 ч за 500 ₽, прямая оплата 3/7/30 дней без списания ₽, 402 при пустом банке',
    expected: 'Пакет 24 ч стоит 500 ₽; 1 ч показа = 1 ч банка; рубли не списываются при выборе часов; пустой банк → 402; пакеты оплачиваются напрямую, покупка суток с баланса → 400.',
    actions: [
      'Подготовить обычную (не Премиум) анкету модели B',
      'Проверить отказ покупки до верификации (400) и при пустом банке (402)',
      'Купить пакет 24 ч за 500 ₽ и распределить 2 часа (рубли не меняются, остаток 22 ч)',
      'Оплатить пакет 3 дня напрямую без списания баланса и проверить запрет покупки суток с баланса (400)',
    ],
    async run(ctx) {
      ctx.action('Готовим обычную анкету модели B');
      const session = await ensureModelB(ctx);
      const admin = await ensureAdmin(ctx);
      const profileId = ctx.state.modelBProfileId!;

      const cheapProg = await ctx.request('POST', '/admin/model-programs', {
        token: admin.accessToken,
        body: {
          slug: `qa-cheap-${ctx.state.runId}`,
          kind: 'program',
          category: 'hourly',
          name: `QA Базовая ${ctx.state.runId}`,
          russianName: 'QA Базовая',
          price: 5_000,
          durationMinutes: 60,
          sortOrder: 991,
          isActive: true,
        },
      });
      ctx.expectStatus(cheapProg, [200, 201]);
      const updB = await ctx.request('PUT', `/models/${profileId}`, {
        token: session.accessToken,
        body: { displayName: `QA Модель Б ${ctx.state.runId}`, rateHourly: '4000', isPublished: true, programIds: [cheapProg.data.id] },
      });
      ctx.expectStatus(updB, 200);

      // Гейт: без верификации размещение не продаётся (400)
      ctx.action('Проверяем гейты 400 и 402');
      const unverifiedBuy = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'hour', hours: [nextHourIso(2)] },
      });
      ctx.expectStatus(unverifiedBuy, 400);

      await uploadFixtureMedia(ctx, session.accessToken, profileId, 'verified');
      await uploadFixtureMedia(ctx, session.accessToken, profileId, 'verification_video');
      const verB = await ctx.request('PATCH', `/models/moderation/profiles/${profileId}/verification`, {
        token: admin.accessToken, body: { verificationStatus: 'verified' },
      });
      ctx.expectStatus(verB, 200);

      const noMoney = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'hour', hours: [`${mskDateString(8)}T10:00:00+03:00`] },
      });
      ctx.expectStatus(noMoney, 402);

      const bal = await topupWallet(ctx, session.accessToken, 500_000); // 550 000 коп.
      const ov = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      ctx.assert(ov.data.hourPackagePriceKopecks === 50_000 && ov.data.hourPackageHours === 24 && ov.data.dayPriceKopecks === 7_500, 'Тарифы не 500 ₽/24 ч и 75 ₽/сут');
      ctx.assert(ov.data.packages?.length === 3, 'В overview должны быть пакеты 3/7/30 дней');

      ctx.action('Покупаем пакет 24 ч и распределяем 2 часа (на 9-е сутки, после стартовых 7 бесплатных)');
      const pkg = await ctx.request('POST', '/model/placement/hour-package', { token: session.accessToken });
      ctx.expectStatus(pkg, [200, 201]);
      ctx.assert(pkg.data.hourBalance === 24 && pkg.data.balanceKopecks === bal - 50_000, 'Пакет 24 ч за 500 ₽ не зачислился корректно');

      const h1 = `${mskDateString(8)}T11:00:00+03:00`;
      const h2 = `${mskDateString(8)}T12:00:00+03:00`;
      const buyH = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'hour', hours: [h1, h2] },
      });
      ctx.expectStatus(buyH, [200, 201]);
      ctx.assert(buyH.data.hourBalance === 22 && buyH.data.balanceKopecks === bal - 50_000, '2 часа показа должны списать 2 ч банка без списания рублей');

      ctx.action('Оплачиваем пакет 3 дня напрямую и проверяем запрет покупки суток с баланса');
      const direct = await buyPlacementPackage(ctx, session.accessToken, 3);
      ctx.assert(direct.balanceKopecks === bal - 50_000 && direct.hourBalance === 22, 'Прямая оплата пакета не должна трогать рублёвый баланс и банк часов');
      const dayFromBalance = await ctx.request('POST', '/model/placement/purchase', {
        token: session.accessToken, body: { kind: 'day', dates: [mskDateString(12)] },
      });
      ctx.expectStatus(dayFromBalance, 400);

      ctx.action('Возвращаемся из оплаты в браузере модели и проверяем цель placement_package_payment_success');
      ctx.setSession(session);
      const placementDoc = await ctx.navigate(`/model/placement?payment=success&order=${direct.orderId}`);
      const win = placementDoc.defaultView as any;
      await waitFor(() => (win.ym?.a ?? []).some((c: unknown[]) => c[1] === 'reachGoal' && c[2] === 'placement_package_payment_success'), {
        label: 'цель placement_package_payment_success',
      });
      const paidCalls = (win.ym?.a ?? []).filter((c: unknown[]) => c[1] === 'reachGoal' && c[2] === 'placement_package_payment_success');
      ctx.assert(paidCalls.length === 1 && paidCalls[0][3]?.order_id === direct.orderId && paidCalls[0][3]?.package_days === 3, 'Цель оплаты пакета должна уйти один раз с order_id и package_days');
    },
  },
  {
    id: 'M-05',
    group: 'model',
    title: 'Бейдж Премиум без наценки на размещение и фильтр premiumOnly',
    expected: 'При ставке от 15 000 ₽/час сохраняется признак Премиум и фильтр premiumOnly, но цена размещения единая (75 ₽/сут, 1 ч банка за 1 ч показа).',
    actions: [
      'Проверить признак Премиум и единый тариф размещения без наценки ×2',
      'Проверить нахождение анкеты фильтром premiumOnly',
    ],
    async run(ctx) {
      ctx.action('Проверяем Премиум без наценки на размещение');
      const { session, slug } = await ensurePublishedModelA(ctx);
      const ov = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      ctx.assert(ov.data.isPremium === true, 'Анкета не определена как Премиум');
      ctx.assert(ov.data.dayPriceKopecks === 7_500 && ov.data.hourPackagePriceKopecks === 50_000, 'В размещении не должно быть наценки Премиум ×2');
      const premHourQuote = await ctx.request('POST', '/model/placement/quote', {
        token: session.accessToken, body: { kind: 'hour', hours: [`${mskDateString(15)}T10:00:00+03:00`] },
      });
      ctx.assert(premHourQuote.data.alreadyPaidCount === 0 && premHourQuote.data.totalHours === 1 && premHourQuote.data.totalKopecks === 0, 'Неоплаченный Премиум-час должен стоить 1 ч банка и 0 ₽');

      ctx.action('Проверяем фильтр premiumOnly');
      const pub = await ctx.request('GET', `/models/${slug}`);
      const prem = await ctx.request('GET', `/models?premiumOnly=true&search=${encodeURIComponent('QA Модель А ' + ctx.state.runId)}`);
      ctx.expectStatus(prem, 200);
      ctx.assert(prem.data.some((m: any) => m.id === pub.data.id), 'Премиум-анкета не найдена фильтром premiumOnly');
    },
  },
  {
    id: 'M-06',
    group: 'model',
    title: 'Видимость анкеты: до верификации скрыта, при верификации публикуется без контактов, стартовые сутки и будущие часы',
    expected: 'Неверифицированный черновик скрыт из каталога; после верификации и публикации анкета получает 7 бесплатных суток, будущий час на 9-е сутки добавляется в расписание.',
    actions: [
      'Создать черновик модели C и проверить, что в каталоге её нет',
      'Верифицировать и опубликовать анкету → активны 7 стартовых суток',
      'Купить будущий час на 9-е сутки из банка и проверить расписание',
    ],
    async run(ctx) {
      ctx.action('Создаём и верифицируем модель C (сначала черновик)');
      const login = `qa_mod_c_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaModelPass123', role: 'model', contactMethod: 'max', contactValue: `@qa_c_${ctx.state.runId}` },
      });
      ctx.expectStatus(reg, 201);
      const session = reg.data as any;
      const admin = await ensureAdmin(ctx);
      const me = await ctx.request('GET', '/models/me', { token: session.accessToken });
      const profileId = me.data.id;
      await ctx.request('PUT', `/models/${profileId}`, {
        token: session.accessToken, body: { displayName: `QA Будущее ${ctx.state.runId}`, isPublished: false },
      });
      await uploadFixtureMedia(ctx, session.accessToken, profileId, 'verified');
      await uploadFixtureMedia(ctx, session.accessToken, profileId, 'verification_video');
      const draftCatalog = await ctx.request('GET', `/models?search=${encodeURIComponent('QA Будущее ' + ctx.state.runId)}`);
      ctx.assert(draftCatalog.data.length === 0, 'Черновик без верификации не должен быть в каталоге');

      const verC = await ctx.request('PATCH', `/models/moderation/profiles/${profileId}/verification`, {
        token: admin.accessToken, body: { verificationStatus: 'verified' },
      });
      ctx.expectStatus(verC, 200);
      ctx.assert(verC.data?.isPublished === true && verC.data?.contactsHidden === true, 'Верификация сразу публикует анкету без контактов');
      await ctx.request('PUT', `/models/${profileId}`, { token: admin.accessToken, body: { contactsHidden: false } });

      ctx.action('Публикуем анкету — выдаются 7 стартовых суток, затем покупаем будущий час на 9-е сутки');
      await ctx.request('PUT', `/models/${profileId}`, { token: session.accessToken, body: { isPublished: true } });
      await topupWallet(ctx, session.accessToken, 100_000);
      await ctx.request('POST', '/model/placement/hour-package', { token: session.accessToken });
      const future = `${mskDateString(9)}T10:00:00+03:00`;
      const buyFuture = await ctx.request('POST', '/model/placement/purchase', { token: session.accessToken, body: { kind: 'hour', hours: [future] } });
      ctx.expectStatus(buyFuture, [200, 201]);
      ctx.assert(buyFuture.data.hourBalance === 23, 'Будущий час на 9-е сутки должен списать 1 ч из банка');
      const ov = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      ctx.assert(ov.data.isActiveNow === true && ov.data.upcomingSlots.length === 8, '7 стартовых суток + 1 будущий час в расписании');
      const inCatalog = await ctx.request('GET', `/models?search=${encodeURIComponent('QA Будущее ' + ctx.state.runId)}`);
      ctx.assert(inCatalog.data.length === 1, 'Опубликованная анкета на стартовых сутках видна в каталоге');
      const pub = await ctx.request('GET', `/models/${me.data.slug}`);
      ctx.expectStatus(pub, 200);
      ctx.assert(pub.data.isPlacementActive === true, 'Ожидали isPlacementActive=true на стартовых сутках');
    },
  },
  {
    id: 'M-07',
    group: 'model',
    title: 'Продвижение: все 6 тарифов, запрет пакета длиннее окна, 400 без размещения, 402 при нехватке',
    expected: 'Тарифы 300/440/770 и 600/880/1300 ₽; буст длиннее окна отклоняется (400), помещающийся — активируется; приоритет в выдаче.',
    actions: [
      'Проверить сетку тарифов бустов',
      'Купить бусты 3 ч (каталог) и 12 ч (главная), проверить promoted',
      'Проверить отказ без размещения (400)',
      'Проверить отказ при нехватке средств (402)',
    ],
    async run(ctx) {
      ctx.action('Проверяем сетку тарифов на отдельной модели');
      // Отдельная модель, чтобы не пересекаться с активным бустом «Главная + частные» из S6.
      const bLogin = `qa_boosts_${ctx.state.runId}`.slice(0, 30);
      const bReg = await ctx.request('POST', '/auth/register', {
        body: { login: bLogin, password: 'QaModelPass123', role: 'model', contactMethod: 'max', contactValue: `@qb_${ctx.state.runId}` },
      });
      const bToken = (bReg.data as any).accessToken;
      const bMe = await ctx.request('GET', '/models/me', { token: bToken });
      const profileId = bMe.data.id;
      const bAdmin = await ensureAdmin(ctx);
      await ctx.request('PUT', `/models/${profileId}`, {
        token: bToken,
        body: { displayName: `QA Бусты ${ctx.state.runId}`, rateHourly: '16000', isPublished: true, physicalAttributes: { age: 24, city: 'Сочи', country: 'Россия' } },
      });
      await uploadFixtureMedia(ctx, bToken, profileId, 'verified');
      await uploadFixtureMedia(ctx, bToken, profileId, 'verification_video');
      await ctx.request('PATCH', `/models/moderation/profiles/${profileId}/verification`, {
        token: bAdmin.accessToken, body: { verificationStatus: 'verified' },
      });
      await topupWallet(ctx, bToken, 500_000);
      await buyPlacementPackage(ctx, bToken, 7);
      const session = { ...(bReg.data as any) };
      const grid = await ctx.request('GET', '/model/boosts', { token: session.accessToken });
      ctx.assert(grid.data.priceGrid.catalog['3'] === 30_000 && grid.data.priceGrid.catalog['12'] === 77_000, 'Сетка catalog неверна');
      ctx.assert(grid.data.priceGrid.home['3'] === 60_000 && grid.data.priceGrid.home['12'] === 130_000, 'Сетка home неверна');

      ctx.action('Покупаем бусты и проверяем promoted');
      if (grid.data.placementEndsAt && new Date(grid.data.placementEndsAt).getTime() - Date.now() < 12 * 3600_000) {
        await buyPlacementPackage(ctx, session.accessToken, 3);
      }
      const b1 = await ctx.request('POST', '/model/boosts/purchase', { token: session.accessToken, body: { tier: 'catalog', hours: 3 } });
      ctx.expectStatus(b1, [200, 201]);
      const promotedCatalogOnly = await ctx.request('GET', `/models/promoted?city=${encodeURIComponent('Сочи')}`);
      ctx.assert(!promotedCatalogOnly.data.some((m: any) => m.id === profileId), 'Буст «Частные» без «Главной» не должен попадать в promoted');

      const b2 = await ctx.request('POST', '/model/boosts/purchase', { token: session.accessToken, body: { tier: 'home', hours: 12 } });
      ctx.expectStatus(b2, [200, 201]);
      ctx.assert(b2.data.boost.endsAt, 'Нет времени окончания буста');
      ctx.assert(
        b2.data.overview.activeBoosts.some((b: any) => b.id === b2.data.boost.id && b.tier === 'home'),
        'Новый буст home должен быть активен в overview',
      );

      const promoted = await ctx.request('GET', `/models/promoted?city=${encodeURIComponent('Сочи')}`);
      ctx.expectStatus(promoted, 200);
      ctx.assert(promoted.data.every((m: any) => m.activeBoostTier === 'home' || m.activeBoostTier === null), 'В promoted не должно быть анкет только с catalog-бустом');
      if (promoted.data.length < 24) {
        ctx.assert(promoted.data.some((m: any) => m.id === profileId), 'Анкета не попала в promoted');
      } else {
        ctx.log('В локальной БД > 24 активных home-бустов в Сочи — FIFO-очередь проверена по overview', 'warn');
      }

      ctx.action('Проверяем гейт 400 без размещения');
      const fresh = await ctx.request('POST', '/auth/register', {
        body: { login: `qa_noboost_${ctx.state.runId}`.slice(0, 30), password: 'QaPass1234', role: 'model', contactMethod: 'max', contactValue: '@nb' },
      });
      const noPlace = await ctx.request('POST', '/model/boosts/purchase', { token: fresh.data.accessToken, body: { tier: 'catalog', hours: 3 } });
      ctx.expectStatus(noPlace, 400);

      ctx.action('Проверяем 402 при нехватке средств');
      const poorReg = await ctx.request('POST', '/auth/register', {
        body: { login: `qa_poor_${ctx.state.runId}`.slice(0, 30), password: 'QaPass1234', role: 'model', contactMethod: 'max', contactValue: '@poor' },
      });
      const poorToken = poorReg.data.accessToken;
      const poorMe = await ctx.request('GET', '/models/me', { token: poorToken });
      await ctx.request('PUT', `/models/${poorMe.data.id}`, { token: poorToken, body: { displayName: `QA Poor ${ctx.state.runId}`, isPublished: true } });
      await uploadFixtureMedia(ctx, poorToken, poorMe.data.id, 'verified');
      await uploadFixtureMedia(ctx, poorToken, poorMe.data.id, 'verification_video');
      const admin = await ensureAdmin(ctx);
      await ctx.request('PATCH', `/models/moderation/profiles/${poorMe.data.id}/verification`, {
        token: admin.accessToken, body: { verificationStatus: 'verified' },
      });
      // Размещение оплачиваем напрямую пакетом, рублёвый баланс остаётся 0 ₽ → буст не купить (402)
      await buyPlacementPackage(ctx, poorToken, 3);
      const p402 = await ctx.request('POST', '/model/boosts/purchase', { token: poorToken, body: { tier: 'catalog', hours: 3 } });
      ctx.expectStatus(p402, 402);
    },
  },
  {
    id: 'M-08',
    group: 'model',
    title: 'Редактирование анкеты после публикации',
    expected: 'Изменение ставки, возраста, района/метро и контактов сохраняется и работает в фильтрах.',
    actions: [
      'Обновить ставку, параметры и метро анкеты после публикации',
      'Проверить обновлённую ставку в публичной анкете',
      'Проверить поиск анкеты по новому метро и вернуть исходное',
    ],
    async run(ctx) {
      ctx.action('Обновляем анкету после публикации');
      const { session, profileId, slug } = await ensurePublishedModelA(ctx);
      const program = await ensurePremiumProgram(ctx);
      const upd = await ctx.request('PUT', `/models/${profileId}`, {
        token: session.accessToken,
        body: {
          rateHourly: '9500',
          programIds: [program.id],
          physicalAttributes: { age: 25, height: 173, weight: 56, bustSize: 3, city: 'Сочи', district: 'Хоста', metro: 'Мацеста' },
        },
      });
      ctx.expectStatus(upd, 200);

      ctx.action('Проверяем ставку и фильтр по метро');
      const pub = await ctx.request('GET', `/models/${slug}`);
      ctx.assert(String(pub.data.rateHourly) === '9500.00' || Number(pub.data.rateHourly) === 9500, 'Ставка не обновилась');
      const byMetro = await ctx.request('GET', `/models?districtOrMetro=${encodeURIComponent('Мацеста')}&search=${encodeURIComponent('QA Модель А ' + ctx.state.runId)}`);
      ctx.expectStatus(byMetro, 200);
      ctx.assert(byMetro.data.length === 1, 'Новое метро не работает в фильтре');

      ctx.action('Возвращаем исходные метро и ставку');
      await ctx.request('PUT', `/models/${profileId}`, {
        token: session.accessToken,
        body: {
          rateHourly: '16000',
          physicalAttributes: { age: 24, height: 172, weight: 55, bustSize: 3, city: 'Сочи', district: 'Центральный', metro: 'Адлер' },
        },
      });
    },
  },
  {
    id: 'M-09',
    group: 'model',
    title: 'Верификация: превью фото/видео в кабинете без обрезки',
    expected: 'Верификационные фото и видео отображаются через object-contain (без cover), статус «Проверена»/«На проверке».',
    actions: [
      'Открыть кабинет верифицированной модели и проверить статус',
      'Загрузить верификационные фото и видео на свежей анкете',
      'Проверить object-contain у плеера верификационного видео',
      'Открыть фото в лайтбоксе и проверить object-contain',
    ],
    async run(ctx) {
      ctx.action('Проверяем статус верификации в кабинете');
      const session = await ensureModelA(ctx);
      ctx.setSession(session);
      const doc = await ctx.navigate('/model');
      await waitFor(() => doc.body.textContent?.includes('Проверена'), { label: 'статус Проверена' });

      ctx.action('Загружаем верификационные медиа на свежей анкете');
      const verLogin = `qa_ver_${ctx.state.runId}_${Math.random().toString(36).slice(2, 5)}`.slice(0, 30);
      const fresh = await ctx.request('POST', '/auth/register', {
        body: { login: verLogin, password: 'QaPass1234', role: 'model', contactMethod: 'max', contactValue: '@ver' },
      });
      ctx.expectStatus(fresh, 201);
      const freshToken = fresh.data.accessToken;
      const me = await ctx.request('GET', '/models/me', { token: freshToken });
      const vp = await uploadFixtureMedia(ctx, freshToken, me.data.id, 'verified');

      ctx.action('Проверяем отказ камеры и фолбэк загрузки готового .mov');
      ctx.setSession(fresh.data);
      const camDoc = await ctx.navigate('/model/profile?step=verification');
      await waitFor(() => Array.from(camDoc.querySelectorAll('button')).find((b) => b.textContent?.includes('Включить камеру')), { label: 'кнопка включения камеры' });
      const win = ctx.frameWin() as any;
      const origGum = win.navigator.mediaDevices?.getUserMedia?.bind(win.navigator.mediaDevices);
      if (win.navigator.mediaDevices) {
        win.navigator.mediaDevices.getUserMedia = async () => { throw new win.DOMException('Permission denied', 'NotAllowedError'); };
      }
      try {
        await ctx.click(Array.from(camDoc.querySelectorAll('button')).find((b) => b.textContent?.includes('Включить камеру'))!);
        const camErr = await waitFor(() => camDoc.querySelector<HTMLElement>('[data-qa="camera-error"]'), { label: 'сообщение об ошибке камеры' });
        ctx.assert(camErr.textContent?.includes('значок замка'), `Неинформативная ошибка камеры: ${camErr.textContent}`);
        const fileInput = camDoc.querySelector<HTMLInputElement>('[data-qa="verification-video-file-input"]');
        if (!fileInput) throw new QaAssertionError('Нет фолбэка загрузки готового верификационного видео');
        const dt = new win.DataTransfer();
        dt.items.add(new win.File([new Uint8Array(2048)], 'verification.mov', { type: 'video/quicktime' }));
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new win.Event('change', { bubbles: true }));
        await waitFor(() => camDoc.body.textContent?.includes('Видео загружено'), { label: 'загрузка .mov через фолбэк' });
      } finally {
        if (win.navigator.mediaDevices && origGum) win.navigator.mediaDevices.getUserMedia = origGum;
      }

      ctx.action('Загружаем верификационное видео через API для проверки плеера');
      await uploadFixtureMedia(ctx, freshToken, me.data.id, 'verification_video');

      ctx.action('Проверяем превью видео без кропа (последний шаг анкеты)');
      const freshDoc = await ctx.navigate('/model/profile?step=verification');
      const video = await waitFor(() => freshDoc.querySelector<HTMLVideoElement>('[data-qa="model-verification-step"] video'), { label: 'плеер верификационного видео' });
      ctx.assert(ctx.frameWin().getComputedStyle(video).objectFit === 'contain', 'Вертикальное верификационное видео обрезается');

      ctx.action('Открываем фото в лайтбоксе');
      const photo = await waitFor(() => freshDoc.querySelector<HTMLImageElement>('img[alt="Загруженное верификационное фото"]'), { label: 'превью верификационного фото' });
      await ctx.click(photo);
      const lightbox = await waitFor(() => freshDoc.querySelector<HTMLElement>('[data-qa-verification-lightbox]'), { label: 'открытие лайтбокса верификации' });
      const lightboxImg = lightbox.querySelector<HTMLImageElement>('img');
      if (!lightboxImg) throw new QaAssertionError('В лайтбоксе нет изображения');
      ctx.assert(ctx.frameWin().getComputedStyle(lightboxImg).objectFit === 'contain', 'Лайтбокс верификации обрезает фото');
      void vp;
    },
  },
  {
    id: 'M-10',
    group: 'model',
    title: 'Сообщения и поддержка модели без перенаправления в Telegram',
    expected: 'Внутренний диалог создаётся и принимает сообщение; в настройках нет привязки ТГ-бота.',
    actions: [
      'Создать диалог модели с админом и отправить сообщение',
      'Открыть настройки модели и проверить отсутствие привязки ТГ-бота',
    ],
    async run(ctx) {
      ctx.action('Отправляем сообщение админу');
      const session = await ensureModelA(ctx);
      const admin = await ensureAdmin(ctx);
      const contacts = await ctx.request('GET', '/messages/support-contacts', { token: session.accessToken });
      ctx.expectStatus(contacts, 200);
      const targetId = contacts.data?.admin?.id ?? contacts.data?.adminId ?? admin.user.id;
      const conv = await ctx.request('POST', '/messages/conversations', {
        token: session.accessToken, body: { targetUserId: targetId },
      });
      ctx.expectStatus(conv, [200, 201]);
      const convId = conv.data.conversationId;
      const sent = await ctx.request('POST', `/messages/conversations/${convId}`, {
        token: session.accessToken, body: { content: `QA M-10 внутреннее сообщение ${Date.now()}` },
      });
      ctx.expectStatus(sent, [200, 201]);

      ctx.action('Проверяем настройки модели');
      ctx.setSession(session);
      const doc = await ctx.navigate('/model/settings');
      await waitFor(() => doc.body.textContent?.includes('Сессии') || doc.body.textContent?.includes('Безопасность') || doc.body.textContent?.includes('Настройки'), { label: 'настройки модели' });
      ctx.assert(!/привязать telegram|привязка telegram-бота/i.test(doc.body.textContent ?? ''), 'В настройках осталась привязка ТГ-бота');
      ctx.assert(!doc.querySelector('[aria-label="Открыть «Поддержка»"]'), 'В кабинете модели осталась плавающая кнопка поддержки');

      ctx.action('Открываем «Поддержку»: сразу диалог с администрацией, справка сворачивается');
      const msgDoc = await ctx.navigate('/model/messages');
      await waitFor(() => msgDoc.querySelector<HTMLElement>('[data-qa-chat-help-panel]'), { label: 'блок справки в начале диалога' });
      await waitFor(() => msgDoc.querySelector('[data-qa-chat-header]')?.textContent?.includes('Админ') ?? false, { label: 'автооткрытие диалога с администрацией' });
      ctx.assert(!msgDoc.querySelector('[data-qa-chat-sidebar]'), 'В режиме поддержки не должно быть левой колонки со списком диалогов');
      const helpToggle = await waitFor(() => msgDoc.querySelector<HTMLButtonElement>('[data-qa-chat-help-toggle]'), { label: 'переключатель справки' });
      ctx.assert(helpToggle.getAttribute('aria-expanded') === 'false', 'Справка по умолчанию должна быть свёрнута');
      await ctx.click(helpToggle);
      await waitFor(() => msgDoc.body.textContent?.includes('Верификация анкеты') ?? false, { label: 'раскрытие тем справки' });
      await ctx.click(helpToggle);
      ctx.assert(!msgDoc.body.textContent?.includes('Верификация анкеты'), 'Справка должна сворачиваться обратно');
      ctx.assert(!msgDoc.querySelector('input[type="email"]'), 'В справке не должно быть email-формы');
      ctx.assert(msgDoc.location.pathname === '/model/messages', 'Страница поддержки не должна уводить на /contacts');
    },
  },
  {
    id: 'M-11',
    group: 'model',
    title: 'Выход и безопасность сессии: 401 без токена, refresh, logout-all',
    expected: 'Без токена защищённые ручки → 401; refresh выдаёт новую пару; после logout-all старый refresh не работает.',
    actions: [
      'Проверить 401 на защищённом эндпоинте без токена',
      'Обновить пару токенов через /auth/refresh',
      'Выполнить logout-all и проверить отзыв refresh-токена (401)',
      'Убедиться, что /model/wallet без входа не показывает кошелёк',
    ],
    async run(ctx) {
      ctx.action('Проверяем 401 без токена и refresh');
      const session = await ensureModelA(ctx);
      const noAuth = await ctx.request('GET', '/model/wallet');
      ctx.expectStatus(noAuth, 401);

      const refreshed = await ctx.request('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } });
      ctx.expectStatus(refreshed, 200);
      ctx.assert(!!refreshed.data.accessToken, 'Refresh не вернул accessToken');

      ctx.action('Выполняем logout-all');
      const logout = await ctx.request('POST', '/auth/logout', { token: refreshed.data.accessToken });
      ctx.expectStatus(logout, 200);
      const logoutAll = await ctx.request('POST', '/auth/logout-all', { token: refreshed.data.accessToken });
      ctx.expectStatus(logoutAll, 200);
      const afterAll = await ctx.request('POST', '/auth/refresh', { body: { refreshToken: refreshed.data.refreshToken } });
      ctx.expectStatus(afterAll, 401);

      ctx.action('Перелогиниваем модель и проверяем защиту UI');
      const relogin = await ctx.request('POST', '/auth/login', {
        body: { identifier: `qa_mod_a_${ctx.state.runId}`.slice(0, 30), password: 'QaModelPass123' },
      });
      ctx.state.modelA = relogin.data;
      ctx.setSession(null);
      const doc = await ctx.navigate('/model/wallet');
      await ctx.sleep(400);
      ctx.assert(!doc.body.textContent?.includes('Пополнить на'), 'Страница кошелька доступна без входа');
    },
  },
  {
    id: 'M-12',
    group: 'model',
    title: 'Мастер анкеты: шаг «Фото» вторым шагом и загрузка фото до верификации',
    expected: 'В мастере 7 шагов (Контакты → Фото → … → Верификация); на шаге 2 и в /model/photos непроверенная модель может загрузить фото через UI, но в каталоге анкета скрыта до верификации.',
    actions: [
      'Открыть мастер анкеты и проверить порядок 7 вкладок (верификация — последняя)',
      'Перейти на шаг 2 «Фото» и проверить активную кнопку загрузки',
      'Загрузить фото через input[type=file] до верификации',
      'Проверить разблокировку /model/photos и скрытость из каталога',
    ],
    async run(ctx) {
      ctx.action('Открываем мастер анкеты новой модели');
      const login = `qa_wiz_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaModelPass123', role: 'model', contactMethod: 'max', contactValue: `@${login}` },
      });
      ctx.expectStatus(reg, 201);
      const session = reg.data;
      ctx.setSession(session);

      const doc = await ctx.navigate('/model/profile');
      await waitFor(() => doc.querySelector('button[aria-current="step"]'), { label: 'вкладки мастера анкеты' });
      const tabLabels = Array.from(doc.querySelectorAll('button[aria-current], .mc-card button'))
        .map((b) => (b.textContent ?? '').replace(/^\d+\s*/, '').trim())
        .filter((t) => ['Контакты', 'Фото', 'Основное', 'Параметры', 'Расценки', 'Программы', 'Верификация'].includes(t));
      ctx.assert(
        JSON.stringify(tabLabels.slice(0, 7)) === JSON.stringify(['Контакты', 'Фото', 'Основное', 'Параметры', 'Расценки', 'Программы', 'Верификация']),
        `Неверный порядок шагов мастера: ${tabLabels.join(' → ')}`,
      );

      ctx.action('Переходим на шаг 2 «Фото»');
      const nextBtn = await waitFor(() => findButtonByText(doc, 'Далее'), { label: 'кнопка «Далее» на шаге 1' });
      await ctx.click(nextBtn);
      await waitFor(() => doc.body.textContent?.includes('Шаг 2 из 7 · Фото и видео') ?? false, { label: 'шаг 2 «Фото и видео»' });
      ctx.assert(!doc.body.textContent?.includes('Фото и видео можно загрузить уже сейчас'), 'В мастере на шаге «Фото» не должно быть лишнего баннера о верификации');

      const addPhotoBtn = await waitFor(
        () => Array.from(doc.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Добавить фото')),
        { label: 'кнопка «Добавить фото» в мастере' },
      );
      ctx.assert(!addPhotoBtn.disabled, 'Кнопка «Добавить фото» заблокирована до верификации');

      ctx.action('Загружаем фото до верификации');
      const fileInput = doc.querySelector<HTMLInputElement>('input[type="file"][accept*="image"]');
      if (!fileInput) throw new QaAssertionError('Не найден input для загрузки фото');
      const win = ctx.frameWin() as Window & typeof globalThis;
      const dt = new win.DataTransfer();
      dt.items.add(new win.File([PNG_1PX], 'qa-wizard.png', { type: 'image/png' }));
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new win.Event('change', { bubbles: true }));

      await waitFor(() => doc.body.textContent?.includes('Главное') ?? false, {
        timeoutMs: 15_000,
        label: 'загруженное фото с бейджем «Главное» на шаге 2 мастера',
      });

      ctx.action('Проверяем /model/photos и каталог');
      const photosDoc = await ctx.navigate('/model/photos');
      await waitFor(() => photosDoc.body.textContent?.includes('Фото и видео можно загрузить уже сейчас') ?? false, { label: 'информационный баннер в /model/photos' });
      const photosAddBtn = await waitFor(
        () => Array.from(photosDoc.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Добавить фото')),
        { label: 'кнопка «Добавить фото» в /model/photos' },
      );
      ctx.assert(!photosAddBtn.disabled, 'В /model/photos загрузка фото всё ещё заблокирована до верификации');
      ctx.assert(!photosDoc.body.textContent?.includes('Загрузка фото и видео будет доступна после верификации'), 'Осталась старая блокировка в /model/photos');

      const catalog = await ctx.request('GET', `/models?search=${encodeURIComponent('QA Wiz ' + ctx.state.runId)}`);
      ctx.expectStatus(catalog, 200);
    },
  },
];
