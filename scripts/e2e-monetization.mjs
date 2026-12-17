#!/usr/bin/env node
/**
 * E2E-проверка монетизации и зачистки через живые HTTP-эндпоинты (без браузера).
 *
 * Запуск (при поднятом API :3100 и WALLET_SIMULATION_ENABLED=true в dev):
 *   node scripts/e2e-monetization.mjs [API_BASE_URL]
 *
 * Сценарий:
 *  1. Регистрация модели (и запрет самостоятельной регистрации клиента), 401 без токена.
 *  2. Гейты до оплаты: буст без размещения → 400, размещение без баланса → 402.
 *  3. Кошелёк E1: пополнение 5 000 ₽ (+500 ₽ бонус), идемпотентность повторного зачисления.
 *  4. Анкета + Премиум ×2 (программа 16 000 ₽), запрет самоверификации, скрытие без размещения.
 *  5. Размещение E2: расчёт 600 ₽/сутки для Премиум, покупка, идемпотентность повтора, видимость в каталоге.
 *  6. Фильтры E4: метро/район, Премиум, видео, программы, цена, параметры тела.
 *  7. Продвижение E3: бусты 3ч/12ч, приоритет в выдаче, блок /models/promoted, списания в журнале.
 *  8. Зачистка E5: удалённые ручки броней/эскроу/отзывов/выплат → 404, поддержка без ТГ-бота.
 */

const BASE = (process.argv[2] || process.env.E2E_API_URL || 'http://127.0.0.1:3100').replace(/\/+$/, '');
const ts = Date.now().toString(36);
const login = `e2e_mon_${ts}`.slice(0, 30);
const password = 'E2ePass1234';
const displayName = `E2E Монетизация ${ts}`;
const randomUuid = '00000000-0000-4000-8000-000000000000';

let passed = 0;
let failed = 0;

function ok(cond, label, extra = '') {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${label}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${label}${extra ? ` — ${extra}` : ''}`);
  }
}

async function req(method, path, { token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

function mskToday(offsetDays = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

async function main() {
  console.log(`E2E Monetization & Cleanup → ${BASE}\n`);

  // 0. Health
  const health = await req('GET', '/health');
  if (health.status !== 200) throw new Error(`API недоступен: ${health.status}`);

  // 1. Auth
  console.log('1. Аутентификация и регистрация');
  const adminLogin = await req('POST', '/auth/login', { body: { identifier: 'admin', password: 'Admin123!' } });
  ok(adminLogin.status === 200 && !!adminLogin.data?.accessToken, 'вход администратора', `got ${adminLogin.status}`);
  const admin = adminLogin.data?.accessToken;

  const clientReg = await req('POST', '/auth/register', {
    body: { login: `e2e_cli_${ts}`.slice(0, 30), password, role: 'client', contactMethod: 'telegram', contactValue: '@e2e' },
  });
  ok(clientReg.status === 400, 'самостоятельная регистрация клиента запрещена (400)', `got ${clientReg.status}`);

  const modelReg = await req('POST', '/auth/register', {
    body: { login, password, role: 'model', contactMethod: 'max', contactValue: '@e2e_max' },
  });
  ok((modelReg.status === 200 || modelReg.status === 201) && !!modelReg.data?.accessToken, 'регистрация модели с контактом MAX', `got ${modelReg.status}`);
  const model = modelReg.data?.accessToken;

  const noAuth = await req('GET', '/model/boosts');
  ok(noAuth.status === 401, 'GET /model/boosts без токена → 401', `got ${noAuth.status}`);

  // 2. Gates before payment
  console.log('\n2. Гейты до оплаты');
  const w0 = await req('GET', '/model/wallet', { token: model });
  ok(w0.status === 200 && w0.data.balanceKopecks === 0, 'стартовый баланс = 0');

  const boostNoPlace = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'catalog', hours: 3 } });
  ok(boostNoPlace.status === 400, 'буст без активного размещения → 400', `got ${boostNoPlace.status}`);

  const placeNoMoney = await req('POST', '/model/placement/purchase', {
    token: model,
    body: { kind: 'hour', hours: [new Date(Date.now() + 3600_000).toISOString()] },
  });
  ok(placeNoMoney.status === 400, 'размещение без верификации → 400 (даже при нулевом балансе)', `got ${placeNoMoney.status}`);

  // 3. Wallet E1
  console.log('\n3. Кошелёк (E1)');
  const badPreset = await req('POST', '/model/wallet/topup', { token: model, body: { amountKopecks: 12345 } });
  ok(badPreset.status === 400, 'произвольная сумма пополнения вне сетки → 400', `got ${badPreset.status}`);

  const topup = await req('POST', '/model/wallet/topup', { token: model, body: { amountKopecks: 500_000 } });
  ok(topup.status === 201 && !!topup.data?.topupId, 'создание заявки на 5 000 ₽', `got ${topup.status}`);
  const topupId = topup.data?.topupId;

  const sim1 = await req('POST', '/model/wallet/dev/simulate-topup', { token: model, body: { topupId } });
  ok(sim1.status === 200 || sim1.status === 201, 'dev-эмуляция оплаты', `got ${sim1.status}: ${JSON.stringify(sim1.data)}`);
  ok(sim1.data?.balanceKopecks === 550_000, 'зачислено 5 000 + 500 бонус = 5 500 ₽', `got ${sim1.data?.balanceKopecks}`);

  const sim2 = await req('POST', '/model/wallet/dev/simulate-topup', { token: model, body: { topupId } });
  ok(sim2.data?.balanceKopecks === 550_000, 'повторное зачисление идемпотентно (всё ещё 5 500 ₽)', `got ${sim2.data?.balanceKopecks}`);

  // 4. Profile + Premium ×2
  console.log('\n4. Анкета и Премиум ×2');
  const me = await req('GET', '/models/me', { token: model });
  const profileId = me.data?.id;
  ok(!!profileId, 'анкета модели создана при регистрации');

  const prog = await req('POST', '/admin/model-programs', {
    token: admin,
    body: {
      slug: `e2e-premium-${ts}`,
      kind: 'program',
      category: 'hourly',
      name: `E2E Premium ${ts}`,
      russianName: 'E2E Премиум программа',
      price: 16_000,
      durationMinutes: 60,
      sortOrder: 999,
      isActive: true,
    },
  });
  const programId = prog.data?.id;
  ok((prog.status === 200 || prog.status === 201) && !!programId, 'админ создал программу 16 000 ₽', `got ${prog.status}`);

  const upd = await req('PUT', `/models/${profileId}`, {
    token: model,
    body: {
      displayName,
      rateHourly: '16000',
      isPublished: true,
      programIds: [programId],
      physicalAttributes: {
        age: 24, height: 172, weight: 55, bustSize: 3,
        city: 'Сочи', country: 'Россия',
        district: 'Центральный', metro: 'Адлер',
      },
    },
  });
  ok(upd.status === 200, 'модель заполнила параметры, район/метро и подключила программу', `got ${upd.status}: ${JSON.stringify(upd.data)}`);

  // Собственные программы модели: своя программа + своя допуслуга + настройка well-known «Выезд»
  const progState = await req('GET', '/models/me/programs', { token: model });
  const travelTpl = progState.data?.catalog?.find((p) => p.category === 'travel');
  ok(progState.status === 200 && !!travelTpl, 'GET /models/me/programs отдаёт шаблоны и well-known «Выезд»');

  const syncOwn = await req('PUT', `/models/${profileId}/programs`, {
    token: model,
    body: {
      selectedIds: [programId],
      upserts: [
        { clientKey: 'own-p', kind: 'program', name: `QA Авторская программа ${ts}`, description: 'Состав программы', durationMinutes: 90, price: '12000', selected: true },
        { clientKey: 'own-a', kind: 'addon', name: `QA Своя допуслуга ${ts}`, description: 'Описание допа', price: '2500', selected: true },
        { clientKey: 'own-t', sourceProgramId: travelTpl?.id, kind: 'addon', name: 'Выезд', description: 'По Сочи', price: '8000', selected: true },
      ],
    },
  });
  ok(syncOwn.status === 200 && syncOwn.data?.own?.length === 4 && syncOwn.data?.selectedProgramIds?.length === 4,
    'модель сохранила свою программу, допуслугу и настроила «Выезд» (копия шаблона + 3 позиции)', `got ${syncOwn.status}`);

  const travelOwn = syncOwn.data?.own?.find((p) => p.category === 'travel');
  const delTravel = await req('PUT', `/models/${profileId}/programs`, {
    token: model,
    body: { selectedIds: [programId, travelOwn?.id], deleteIds: [travelOwn?.id] },
  });
  ok(delTravel.status === 400, 'удаление well-known «Выезд» запрещено (400)', `got ${delTravel.status}`);

  const pubCatalog = await req('GET', '/models/program-catalog');
  ok(!pubCatalog.data?.some((p) => p.name === `QA Авторская программа ${ts}`),
    'личные программы модели не попадают в общий справочник');

  // Создание модели админом сразу с выбранными программами справочника
  const adminCreated = await req('POST', '/models', {
    token: admin,
    body: {
      displayName: `QA Админ Программы ${ts}`,
      programIds: [programId],
      isPublished: true,
      physicalAttributes: { age: 25, city: 'Москва' },
    },
  });
  ok((adminCreated.status === 200 || adminCreated.status === 201) && !!adminCreated.data?.id,
    'админ создал модель через POST /models с programIds', `got ${adminCreated.status}`);
  const byProgram = await req('GET', `/models/my?programIds=${programId}&search=${encodeURIComponent(`QA Админ Программы ${ts}`)}`, { token: admin });
  ok(byProgram.status === 200 && byProgram.data?.some((m) => m.id === adminCreated.data.id),
    'новая модель сразу находится по programIds в каталоге (шаблон скопирован в анкету)');

  const selfVerify = await req('PATCH', `/models/moderation/profiles/${profileId}/verification`, {
    token: model,
    body: { verificationStatus: 'verified' },
  });
  ok(selfVerify.status === 403, 'модель не может сама себя верифицировать (403)', `got ${selfVerify.status}`);

  const prematureVerify = await req('PATCH', `/models/moderation/profiles/${profileId}/verification`, {
    token: admin,
    body: { verificationStatus: 'verified' },
  });
  ok(prematureVerify.status === 400, 'верификация без верификационных фото и видео → 400', `got ${prematureVerify.status}`);

  // Реальная загрузка через presigned URL в MinIO: верификационные фото+видео и публичное видео.
  const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  async function uploadMedia(fileName, mimeType, buffer, albumCategory, token = model, modelId = profileId) {
    const pre = await req('POST', '/profiles/media/presigned', {
      token,
      body: { fileName, mimeType, fileSize: buffer.byteLength, modelId },
    });
    if (pre.status !== 200 && pre.status !== 201) throw new Error(`presign failed: ${pre.status} ${JSON.stringify(pre.data)}`);
    const put = await fetch(pre.data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: buffer });
    if (!put.ok) throw new Error(`MinIO PUT failed: ${put.status}`);
    const conf = await req('POST', `/profiles/media/${pre.data.mediaId}/confirm`, {
      token,
      body: { modelId, albumCategory, isPublicVisible: true, cdnUrl: pre.data.cdnUrl },
    });
    ok(conf.status === 200 || conf.status === 201, `загружено и подтверждено ${albumCategory}`, `got ${conf.status}`);
    return conf.data;
  }

  const verPhoto = await uploadMedia('ver.png', 'image/png', PNG_1PX, 'verified');
  await uploadMedia('ver.mp4', 'video/mp4', Buffer.from('00000018667479706d70343200000000', 'hex'), 'verification_video');
  const pubVideo = await uploadMedia('show.mp4', 'video/mp4', Buffer.from('00000018667479706d70343200000000', 'hex'), 'portfolio');

  const verOnly = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(displayName)}&hasVideoOnly=true`);
  ok(verOnly.status === 200 && verOnly.data?.length === 0, 'hasVideoOnly не ловит только верификационное видео');

  const approveVideo = await req('PUT', `/profiles/media/${pubVideo.id}/approve`, { token: admin, body: {} });
  ok(approveVideo.status === 200, 'админ одобрил публичное видео', `got ${approveVideo.status}`);
  await req('PUT', `/models/${profileId}/set-main-photo`, { token: model, body: { photoUrl: verPhoto.cdnUrl } });

  const verify = await req('PATCH', `/models/moderation/profiles/${profileId}/verification`, {
    token: admin,
    body: { verificationStatus: 'verified' },
  });
  ok(verify.status === 200, 'админ верифицировал анкету после загрузки фото и видео', `got ${verify.status}`);
  ok(verify.data?.isPublished === true && verify.data?.contactsHidden === true,
    'режим «без контактов»: при верификации анкета сразу опубликована, контакты скрыты');
  const aSlug = verify.data?.slug;
  const hiddenPub = await req('GET', `/models/${encodeURIComponent(aSlug)}`);
  ok(hiddenPub.status === 200 && hiddenPub.data?.contactsHidden === true
    && hiddenPub.data?.contactTelegram === null && hiddenPub.data?.contactWhatsapp === null,
    'публичная анкета без контактов: GET /models/:slug не отдаёт Telegram/WhatsApp');
  const selfOpen = await req('PUT', `/models/${profileId}`, { token: model, body: { contactsHidden: false } });
  ok(selfOpen.status === 200 && selfOpen.data?.contactsHidden === true,
    'модель не может сама открыть скрытые контакты');
  await req('PUT', `/models/${profileId}`, { token: admin, body: { contactTelegram: '@e2e_tg', contactWhatsapp: '+79168614508', contactsHidden: false } });
  const openedPub = await req('GET', `/models/${encodeURIComponent(aSlug)}`);
  ok(openedPub.status === 200 && openedPub.data?.contactsHidden === false && openedPub.data?.contactTelegram === '@e2e_tg',
    'после открытия контактов админом плитки мессенджеров снова доступны');

  const overview = await req('GET', '/model/placement', { token: model });
  ok(overview.data?.isPremium === true && overview.data?.dayPriceKopecks === 60_000 && overview.data?.hourPackagePriceKopecks === 50_000,
    'Премиум ×2: 600 ₽/сутки, пакет 24 ч стоит 500 ₽', JSON.stringify({ p: overview.data?.dayPriceKopecks, pkg: overview.data?.hourPackagePriceKopecks }));
  ok(overview.data?.isActiveNow === true && overview.data?.upcomingSlots?.length === 7 && overview.data.upcomingSlots.every((s) => s.priceKopecks === 0),
    'при первой верификации опубликованной анкеты автоматически выданы 7 бесплатных суток');

  const starterVisible = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(displayName)}`);
  ok(starterVisible.status === 200 && starterVisible.data.length === 1, 'на стартовых 7 сутках анкета видна в каталоге без оплаты');

  // 5. Placement E2 (покупаем 8-е и 9-е сутки — за пределами 7 бесплатных, чтобы проверить платное списание)
  console.log('\n5. Платное размещение (E2)');
  const today = mskToday();
  const tomorrow = mskToday(1);
  const paidDay1 = mskToday(7);
  const paidDay2 = mskToday(8);
  const tenDays = Array.from({ length: 10 }, (_, i) => mskToday(10 + i));
  const tooExpensive = await req('POST', '/model/placement/purchase', { token: model, body: { kind: 'day', dates: tenDays } });
  ok(tooExpensive.status === 402, 'размещение на 10 суток (6 000 ₽) при балансе 5 500 ₽ → 402', `got ${tooExpensive.status}`);
  const quote = await req('POST', '/model/placement/quote', { token: model, body: { kind: 'day', dates: [paidDay1] } });
  ok(quote.data?.totalKopecks === 60_000 && quote.data?.newSlotsCount === 1, 'расчёт платных суток = 600 ₽', JSON.stringify(quote.data));

  const buy = await req('POST', '/model/placement/purchase', { token: model, body: { kind: 'day', dates: [paidDay1, paidDay2] } });
  ok(buy.data?.isActiveNow === true && buy.data?.balanceKopecks === 430_000, '2 платные суток куплены, списано 1 200 ₽ (остаток 4 300 ₽)', JSON.stringify({ bal: buy.data?.balanceKopecks }));

  // Банк часов: пакет 24 ч за 500 ₽, часы тратятся на разные даты, Премиум ×2 расходует 2 ч банка за 1 ч показа
  const pkgNoMoney = await req('POST', '/model/placement/hour-package', { token: model });
  ok(pkgNoMoney.status === 200 || pkgNoMoney.status === 201, 'покупка пакета 24 ч за 500 ₽', `got ${pkgNoMoney.status}`);
  ok(pkgNoMoney.data?.hourBalance === 24 && pkgNoMoney.data?.balanceKopecks === 380_000,
    'начислено 24 ч, рублёвый баланс 4 300 − 500 = 3 800 ₽', JSON.stringify({ h: pkgNoMoney.data?.hourBalance, bal: pkgNoMoney.data?.balanceKopecks }));
  const allocH = await req('POST', '/model/placement/purchase', {
    token: model,
    body: { kind: 'hour', hours: [new Date(`${mskToday(9)}T10:00:00+03:00`).toISOString()] },
  });
  ok(allocH.data?.hourBalance === 22 && allocH.data?.balanceKopecks === 380_000,
    '1 ч показа Премиум списал 2 ч из банка, рубли не изменились', JSON.stringify({ h: allocH.data?.hourBalance, bal: allocH.data?.balanceKopecks }));

  const rebuy = await req('POST', '/model/placement/purchase', { token: model, body: { kind: 'day', dates: [today] } });
  ok(rebuy.data?.balanceKopecks === 380_000, 'повторная покупка того же дня бесплатна (идемпотентность)');

  const visible = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(displayName)}`);
  ok(visible.data?.length === 1 && visible.data[0].activeBoostTier === null, 'после оплаты анкета видна в каталоге, activeBoostTier = null');

  // 6. Filters E4
  console.log('\n6. Фильтры каталога (E4)');
  const q = (extra) => req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(displayName)}&${extra}`);
  ok((await q('districtOrMetro=%D0%90%D0%B4%D0%BB%D0%B5%D1%80')).data?.length === 1, 'метро «Адлер» → найдена');
  ok((await q(`districtOrMetro=${encodeURIComponent('Несуществующий район')}`)).data?.length === 0, 'чужой район → не найдена');
  ok((await q('premiumOnly=true')).data?.length === 1, 'premiumOnly=true → найдена (ставка ≥ 15 000 ₽/час)');
  ok((await q('hasVideoOnly=true')).data?.length === 1, 'hasVideoOnly=true → найдена (есть одобренное видео)');
  ok((await q(`programIds=${programId}`)).data?.length === 1, 'programIds=<наша программа> → найдена');
  ok((await q(`programIds=${randomUuid}`)).data?.length === 0, 'programIds=<чужой uuid> → не найдена');
  ok((await q('priceMin=15000&priceMax=17000')).data?.length === 1, 'цена 15 000–17 000 ₽ → найдена');
  ok((await q('priceMax=15000')).data?.length === 0, 'цена до 15 000 ₽ → не найдена (ставка 16 000 ₽/час)');
  ok((await q('ageMin=23&ageMax=25&heightMin=170&heightMax=175&weightMin=50&weightMax=60&bustMin=2&bustMax=4')).data?.length === 1,
    'диапазоны возраста/роста/веса/груди → найдена');

  // 7. Boosts E3
  console.log('\n7. Продвижение (E3)');
  const badTier = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'vip', hours: 3 } });
  ok(badTier.status === 400, 'неверный tier → 400', `got ${badTier.status}`);

  const b1 = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'catalog', hours: 3 } });
  ok((b1.status === 200 || b1.status === 201) && b1.data?.boost?.priceKopecks === 30_000 && b1.data?.overview?.balanceKopecks === 350_000,
    'буст «Частные» 3 ч = 300 ₽ (остаток 3 500 ₽)', `got ${b1.status}: ${JSON.stringify(b1.data)}`);

  const dupCatalog = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'catalog', hours: 3 } });
  ok(dupCatalog.status === 400, 'повторная покупка активного тарифа catalog → 400 (без двойного списания)', `got ${dupCatalog.status}`);

  const afterCatalogBoost = await q('');
  ok(afterCatalogBoost.data?.[0]?.activeBoostTier === 'catalog', 'в каталоге activeBoostTier = catalog');

  const cityList = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&limit=50`);
  const boostedIdx = cityList.data.findIndex((m) => m.id === profileId);
  const firstUnboostedIdx = cityList.data.findIndex((m) => !m.activeBoostTier);
  ok(boostedIdx !== -1 && (firstUnboostedIdx === -1 || boostedIdx < firstUnboostedIdx),
    'продвигаемая анкета стоит выше непродвигаемых в дефолтной выдаче', `idx=${boostedIdx}, firstPlain=${firstUnboostedIdx}`);

  const b2 = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'home', hours: 12 } });
  ok(b2.data?.boost?.priceKopecks === 130_000 && b2.data?.overview?.balanceKopecks === 220_000,
    'буст «Главная + частные» 12 ч = 1 300 ₽ (остаток 2 200 ₽)', `got ${b2.status}`);

  const dupHome = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'home', hours: 3 } });
  ok(dupHome.status === 400, 'повторная покупка активного тарифа home → 400', `got ${dupHome.status}`);
  const catalogOverHome = await req('POST', '/model/boosts/purchase', { token: model, body: { tier: 'catalog', hours: 3 } });
  ok(catalogOverHome.status === 400, 'покупка catalog поверх активного home → 400', `got ${catalogOverHome.status}`);

  const myBoosts = await req('GET', '/model/boosts', { token: model });
  ok(myBoosts.data?.activeBoosts?.some((b) => b.tier === 'home'),
    'в /model/boosts активен тариф home после покупки');

  const promoted = await req('GET', `/models/promoted?city=${encodeURIComponent('Сочи')}`);
  ok(promoted.status === 200 && (promoted.data.length < 24
    ? promoted.data.some((m) => m.id === profileId && m.activeBoostTier === 'home')
    : promoted.data.every((m) => m.activeBoostTier === 'home')),
  'GET /models/promoted отдаёт FIFO-очередь home-бустов (в чистой базе новая анкета в списке)');

  const wallet = await req('GET', '/model/wallet', { token: model });
  const types = (wallet.data?.transactions ?? []).map((t) => `${t.type}:${t.amountKopecks}`);
  ok(types.includes('topup:500000') && types.includes('bonus:50000') && types.includes('placement_charge:-120000')
    && types.includes('boost_charge:-30000') && types.includes('boost_charge:-130000')
    && types.includes('hour_package_purchase:-50000') && types.includes('hour_allocation:0'),
    'журнал баланса содержит рублёвые и часовые операции', types.join(', '));

  // 8. Cleanup E5
  console.log('\n8. Зачистка старого контура (E5)');
  const profilePage = await req('GET', `/models/${encodeURIComponent(upd.data.slug)}`);
  ok(profilePage.status === 200 && !('contactPhone' in (profilePage.data ?? {})) && !('reviews' in (profilePage.data ?? {})),
    'публичная анкета 200, без открытого телефона и отзывов');

  const pubProgs = profilePage.data?.programs ?? [];
  ok(pubProgs.some((p) => p.name === `QA Авторская программа ${ts}`) && pubProgs.some((p) => p.name === 'Выезд' && Number(p.price) === 8000),
    'публичная анкета показывает свою программу и настроенный «Выезд»', JSON.stringify(pubProgs.map((p) => [p.name, p.price])));

  const batch = await req('GET', `/models/public/batch?slugs=${encodeURIComponent(`${upd.data.slug},${upd.data.slug},missing-slug`)}`);
  ok(batch.status === 200 && batch.data?.length === 1 && batch.data[0]?.id === profileId && !('contactPhone' in batch.data[0]),
    'GET /models/public/batch дедуплицирует slug и возвращает только публичные поля');

  for (const [method, path] of [
    ['POST', '/bookings'],
    ['GET', '/bookings'],
    ['POST', '/bookings/guest'],
    ['GET', '/reviews/stats'],
    ['GET', '/payouts/balance'],
    ['POST', '/escrow/tbank/create'],
    ['POST', '/escrow/dev/simulate-fund'],
  ]) {
    const r = await req(method, path, { token: model, body: method === 'POST' ? {} : undefined });
    ok(r.status === 404, `${method} ${path} → 404`, `got ${r.status}`);
  }

  const support = await req('GET', '/support-chat/status');
  ok(support.status === 200 && support.data?.available === true, 'поддержка на сайте доступна без TELEGRAM_BOT_TOKEN');

  // 9. Неактивная анкета (контакты вместо 404), зачёт часов в сутки и бусты первыми в поиске
  console.log('\n9. Контакты без показа, зачёт часов и приоритет бустов в поиске');
  const bLogin = `e2e_mon_b_${ts}`.slice(0, 30);
  const bReg = await req('POST', '/auth/register', {
    body: { login: bLogin, password, role: 'model', contactMethod: 'telegram', contactValue: '@e2e_b' },
  });
  const modelB = bReg.data?.accessToken;
  const bMe = await req('GET', '/models/me', { token: modelB });
  const bProfileId = bMe.data?.id;
  const bUpd = await req('PUT', `/models/${bProfileId}`, {
    token: modelB,
    body: {
      displayName: `E2E Дешевле ${ts}`,
      rateHourly: '10000', // дешевле продвигаемой модели A (16 000 ₽/час)
      isPublished: true,
      contactTelegram: '@e2e_b',
      physicalAttributes: { age: 23, city: 'Сочи', country: 'Россия' },
    },
  });
  await uploadMedia('ver-b.png', 'image/png', PNG_1PX, 'verified', modelB, bProfileId);
  await uploadMedia('ver-b.mp4', 'video/mp4', Buffer.from('00000018667479706d70343200000000', 'hex'), 'verification_video', modelB, bProfileId);
  await req('PATCH', `/models/moderation/profiles/${bProfileId}/verification`, { token: admin, body: { verificationStatus: 'verified', hideContacts: false } });
  const bSlug = bUpd.data?.slug;

  const bStarter = await req('GET', `/models/${encodeURIComponent(bSlug)}`);
  ok(bStarter.status === 200 && bStarter.data?.isPlacementActive === true && bStarter.data?.contactTelegram === '@e2e_b',
    'модель B: после верификации опубликованной анкеты активны 7 бесплатных суток и видны контакты');

  // Дни 7+ за пределами бесплатных суток — проверяем списание из банка часов и зачёт часов в сутки
  const bPaidDay = mskToday(7);
  const topupB = await req('POST', '/model/wallet/topup', { token: modelB, body: { amountKopecks: 100_000 } });
  await req('POST', '/model/wallet/dev/simulate-topup', { token: modelB, body: { topupId: topupB.data?.topupId } });
  await req('POST', '/model/placement/hour-package', { token: modelB });
  const bPlace = await req('POST', '/model/placement/purchase', {
    token: modelB,
    body: {
      kind: 'hour',
      hours: [
        new Date(`${bPaidDay}T12:00:00+03:00`).toISOString(),
        new Date(`${bPaidDay}T13:00:00+03:00`).toISOString(),
      ],
    },
  });
  ok(bPlace.data?.hourBalance === 22 && bPlace.data?.balanceKopecks === 550_00,
    'модель B: 2 ч списаны из банка (осталось 22 ч), рубли не тронуты (1 000 + 50 бонус − 500 = 550 ₽)', JSON.stringify({ h: bPlace.data?.hourBalance, bal: bPlace.data?.balanceKopecks }));
  const balAfterHours = bPlace.data?.balanceKopecks;
  const dayQuote = await req('POST', '/model/placement/quote', { token: modelB, body: { kind: 'day', dates: [bPaidDay] } });
  ok(dayQuote.data?.creditKopecks === 4_166 && dayQuote.data?.totalKopecks === 25_834,
    'покупка суток зачитывает 2 часа из банка (300 ₽ − 41,66 ₽ = 258,34 ₽)', JSON.stringify(dayQuote.data));
  const dayBuy = await req('POST', '/model/placement/purchase', { token: modelB, body: { kind: 'day', dates: [bPaidDay] } });
  ok(dayBuy.data?.balanceKopecks === balAfterHours - 25_834, 'списана только доплата 258,34 ₽ за сутки', `got ${dayBuy.data?.balanceKopecks}`);

  // Регрессия: час с 00:00, затем сутки того же дня — раньше падало с unique conflict на (model_profile_id, starts_at)
  const day8 = mskToday(8);
  const midnightHour = await req('POST', '/model/placement/purchase', {
    token: modelB,
    body: { kind: 'hour', hours: [new Date(`${day8}T00:00:00+03:00`).toISOString()] },
  });
  ok(midnightHour.status === 200 || midnightHour.status === 201, 'час с 00:00 куплен из банка часов', `got ${midnightHour.status}`);
  const fullDayAfterMidnight = await req('POST', '/model/placement/purchase', { token: modelB, body: { kind: 'day', dates: [day8] } });
  const day8Slots = (fullDayAfterMidnight.data?.upcomingSlots ?? []).filter((s) => new Date(s.startsAt).toISOString() === new Date(`${day8}T00:00:00+03:00`).toISOString());
  ok(fullDayAfterMidnight.status === 201 && day8Slots.length === 1 && new Date(day8Slots[0].endsAt).toISOString() === new Date(`${mskToday(9)}T00:00:00+03:00`).toISOString(),
    'покупка суток после часа с 00:00 заменяет частичный слот без конфликта 23505', JSON.stringify(fullDayAfterMidnight.data));

  const activeView = await req('GET', `/models/${encodeURIComponent(bSlug)}`);
  ok(activeView.data?.isPlacementActive === true && typeof activeView.data?.viewToken === 'string' && activeView.data.viewToken.length > 20,
    'при активном показе анкета выдаёт подписанный токен просмотра viewToken (TTL 1 час)');
  const withToken = await req('GET', `/models/${encodeURIComponent(bSlug)}?t=${encodeURIComponent(activeView.data?.viewToken ?? '')}`);
  ok(withToken.status === 200 && withToken.data?.hasViewGrant === true && withToken.data?.contactTelegram === '@e2e_b',
    'ссылка с ?t=<viewToken> открывает полную анкету с контактами');

  const searchSorted = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent('E2E')}&orderBy=price&order=asc&limit=50`);
  const idxA = (searchSorted.data ?? []).findIndex((m) => m.id === profileId);
  const idxB = (searchSorted.data ?? []).findIndex((m) => m.id === bProfileId);
  ok(idxA !== -1 && idxB !== -1 && idxA < idxB,
    'при поиске с сортировкой по цене (asc) продвигаемая дорогая анкета A идёт раньше более дешёвой B',
    `idxA=${idxA}, idxB=${idxB}`);

  // 10. Витрина админки: закрепление в «Топ», «Новые» и бессрочный показ
  console.log('\n10. Витрина админки (Топ / Новые / Бессрочно)');
  const noAuthById = await req('GET', `/models/id/${bProfileId}`);
  ok(noAuthById.status === 401, 'GET /models/id/:id без токена → 401 (регрессия страницы редактирования в админке)', `got ${noAuthById.status}`);

  const modelForbidden = await req('PUT', `/models/${bProfileId}/featured`, { token: modelB, body: { top: true } });
  ok(modelForbidden.status === 403, 'модель не может сама закрепить себя на витрине (403)', `got ${modelForbidden.status}`);

  const pinB = await req('PUT', `/models/${bProfileId}/featured`, { token: admin, body: { top: true, fresh: true, permanent: true } });
  ok(pinB.status === 200 && pinB.data?.isFeaturedTop === true && pinB.data?.isFeaturedNew === true && pinB.data?.permanentPlacement === true,
    'админ закрепил модель B в «Топ», «Новые» и включил бессрочный показ', `got ${pinB.status}`);

  const nowIso = encodeURIComponent(new Date().toISOString());
  const freshPinned = await req('GET', `/models?featuredNewFirst=true&createdAfter=${nowIso}&limit=50`);
  ok(freshPinned.status === 200 && freshPinned.data?.some((m) => m.id === bProfileId) && !freshPinned.data.some((m) => m.id === profileId),
    'GET /models?featuredNewFirst=true включает закреплённую модель в «Новые» даже при createdAfter=now (незакреплённые отсекаются)');

  const promotedB = await req('GET', `/models/promoted?city=${encodeURIComponent('Сочи')}&limit=24`);
  ok(promotedB.status === 200
    && Array.isArray(promotedB.data)
    && (promotedB.data.length < 24 ? promotedB.data.some((m) => m.id === bProfileId) : promotedB.data.length === 24),
  'закреплённая в «Топ» модель попадает в GET /models/promoted (при свободных слотах до 24; FIFO-лимит соблюдён)');

  const unpinB = await req('PUT', `/models/${bProfileId}/featured`, { token: admin, body: { top: false, fresh: false, permanent: false } });
  ok(unpinB.status === 200 && unpinB.data?.isFeaturedTop === false && unpinB.data?.isFeaturedNew === false && unpinB.data?.permanentPlacement === false,
    'снятие закрепления очищает флаги и даты витрины');

  console.log(`\nИтог: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('E2E fatal:', err);
  process.exit(1);
});
