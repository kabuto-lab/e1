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
 *  9–10. Неактивная анкета, зачёт часов, витрина админки.
 *  11. Отзывы: приём без авторизации (pending), модерация в админке, публикация только approved.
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

async function buyPackage(token, days, dates) {
  const picked = dates ?? Array.from({ length: days }, (_, i) => mskToday(7 + i));
  const co = await req('POST', '/model/placement/packages/checkout', { token, body: { days, dates: picked } });
  if (co.status !== 200 && co.status !== 201) return co;
  return req('POST', `/model/placement/packages/${co.data.orderId}/simulate`, { token });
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

  // Клики по контактам (Телефон / Telegram / WhatsApp / MAX) → статистика модели
  await req('PUT', `/models/${profileId}`, { token: admin, body: { contactPhone: '+79991112233' } });
  const pubWithPhone = await req('GET', `/models/${encodeURIComponent(aSlug)}`);
  ok(pubWithPhone.data?.hasPhone === true && !('contactPhone' in pubWithPhone.data),
    'публичный JSON отдаёт только hasPhone=true без самого номера');
  const phoneRes = await req('GET', `/models/${encodeURIComponent(aSlug)}/phone`);
  ok(phoneRes.status === 200 && phoneRes.data?.phone === '+79991112233',
    'GET /models/:slug/phone отдаёт заполненный телефон по клику');
  const legacyClick = await req('POST', `/models/${profileId}/contact-event`, { body: { channel: 'click' } });
  ok(legacyClick.status === 400, 'устаревший канал click отклоняется валидацией (400)', `got ${legacyClick.status}`);
  for (const channel of ['phone', 'telegram', 'whatsapp', 'max']) {
    const ev = await req('POST', `/models/${profileId}/contact-event`, { body: { channel } });
    ok(ev.status === 201, `событие contact-event (${channel}) принято`, `got ${ev.status}`);
  }
  const contactStats = await req('GET', '/models/me/stats', { token: model });
  ok(contactStats.status === 200
    && contactStats.data?.contacts?.byChannel?.phone === 1
    && contactStats.data?.contacts?.byChannel?.telegram === 1
    && contactStats.data?.contacts?.byChannel?.whatsapp === 1
    && contactStats.data?.contacts?.byChannel?.max === 1
    && contactStats.data?.contacts?.total30Days >= 4,
    'GET /models/me/stats агрегирует клики по всем 4 каналам', JSON.stringify(contactStats.data?.contacts));

  const overview = await req('GET', '/model/placement', { token: model });
  ok(overview.data?.isPremium === true && overview.data?.dayPriceKopecks === 7_500 && overview.data?.hourPackagePriceKopecks === 50_000,
    'Премиум-бейдж без наценки на размещение: 75 ₽/день, пакет 24 ч стоит 500 ₽', JSON.stringify({ p: overview.data?.dayPriceKopecks, pkg: overview.data?.hourPackagePriceKopecks }));
  ok(overview.data?.isActiveNow === true && overview.data?.upcomingSlots?.length === 7 && overview.data.upcomingSlots.every((s) => s.priceKopecks === 0),
    'при первой верификации опубликованной анкеты автоматически выданы 7 бесплатных суток');

  const starterVisible = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(displayName)}`);
  ok(starterVisible.status === 200 && starterVisible.data.length === 1, 'на стартовых 7 сутках анкета видна в каталоге без оплаты');

  // 5. Placement (прямая оплата пакетов 3/7/30 дней без рублёвого баланса)
  console.log('\n5. Платное размещение (прямые пакеты 3/7/30 дней)');
  const paidDays7 = Array.from({ length: 7 }, (_, i) => mskToday(7 + i));
  const dayFromBalance = await req('POST', '/model/placement/purchase', { token: model, body: { kind: 'day', dates: [paidDays7[0]] } });
  ok(dayFromBalance.status === 400, 'покупка суток с рублёвого баланса отключена → 400', `got ${dayFromBalance.status}`);

  const beyondHorizon = await req('POST', '/model/placement/packages/checkout', {
    token: model, body: { days: 30, dates: Array.from({ length: 30 }, (_, i) => mskToday(1 + i)) },
  });
  ok(beyondHorizon.status === 400, 'пакет 30 дней вне горизонта 30 дней → 400', `got ${beyondHorizon.status}`);

  const ovBefore = await req('GET', '/model/placement', { token: model });
  ok(ovBefore.data?.isPremium === true && ovBefore.data?.dayPriceKopecks === 7_500 && ovBefore.data?.packages?.length === 3,
    'у Премиум сохранён бейдж, но наценки ×2 на размещение нет (75 ₽/день, пакеты 3/7/30)');

  const buy7 = await buyPackage(model, 7, paidDays7);
  ok((buy7.status === 200 || buy7.status === 201) && buy7.data?.isActiveNow === true && buy7.data?.balanceKopecks === 550_000,
    'пакет 7 дней за 450 ₽ оплачен напрямую, рублёвый баланс 5 500 ₽ не изменился', JSON.stringify({ status: buy7.status, bal: buy7.data?.balanceKopecks }));

  const pkg = await req('POST', '/model/placement/hour-package', { token: model });
  ok(pkg.data?.hourBalance === 24 && pkg.data?.balanceKopecks === 500_000, 'пакет 24 ч за 500 ₽ с баланса: 5 500 − 500 = 5 000 ₽');
  const allocH = await req('POST', '/model/placement/purchase', {
    token: model,
    body: { kind: 'hour', hours: [new Date(`${mskToday(15)}T10:00:00+03:00`).toISOString()] },
  });
  ok(allocH.data?.hourBalance === 23 && allocH.data?.balanceKopecks === 500_000,
    '1 ч показа из банка = 1 ч банка даже для Премиум, рубли не изменились', JSON.stringify({ h: allocH.data?.hourBalance }));

  // Перенос будущего оплаченного дня на свободную дату
  const slotToMove = buy7.data?.upcomingSlots?.find((s) => new Date(s.startsAt).toISOString() === new Date(`${paidDays7[6]}T00:00:00+03:00`).toISOString());
  const moved = await req('POST', `/model/placement/slots/${slotToMove?.id}/reschedule`, { token: model, body: { date: mskToday(16) } });
  ok((moved.status === 200 || moved.status === 201) && moved.data?.upcomingSlots?.some((s) => new Date(s.startsAt).toISOString() === new Date(`${mskToday(16)}T00:00:00+03:00`).toISOString()),
    'будущая оплаченная дата бесплатно перенесена на +16 дней', `got ${moved.status}`);
  const moveOccupied = await req('POST', `/model/placement/slots/${slotToMove?.id}/reschedule`, { token: model, body: { date: mskToday(15) } });
  ok(moveOccupied.status === 409, 'перенос на уже оплаченную дату отклоняется (409)', `got ${moveOccupied.status}`);
  const todaySlot = buy7.data?.upcomingSlots?.find((s) => new Date(s.startsAt).getTime() <= Date.now() && new Date(s.endsAt).getTime() > Date.now());
  const moveStarted = await req('POST', `/model/placement/slots/${todaySlot?.id}/reschedule`, { token: model, body: { date: mskToday(17) } });
  ok(moveStarted.status === 400, 'перенос уже начавшегося дня отклоняется (400)', `got ${moveStarted.status}`);

  const visible = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(displayName)}`);
  ok(visible.data?.length === 1 && visible.data[0].isPlacementActive === true, 'анкета видна в каталоге с isPlacementActive=true');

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
  ok((b1.status === 200 || b1.status === 201) && b1.data?.boost?.priceKopecks === 30_000 && b1.data?.overview?.balanceKopecks === 470_000,
    'буст «Частные» 3 ч = 300 ₽ (остаток 4 700 ₽)', `got ${b1.status}: ${JSON.stringify(b1.data)}`);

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
  ok(b2.data?.boost?.priceKopecks === 130_000 && b2.data?.overview?.balanceKopecks === 340_000,
    'буст «Главная + частные» 12 ч = 1 300 ₽ (остаток 3 400 ₽)', `got ${b2.status}`);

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
    : promoted.data.every((m) => m.activeBoostTier === 'home' || m.activeBoostTier === null)),
  'GET /models/promoted отдаёт FIFO-очередь home-бустов и закреплённых админом анкет (в чистой базе новая анкета в списке)');

  const wallet = await req('GET', '/model/wallet', { token: model });
  const types = (wallet.data?.transactions ?? []).map((t) => `${t.type}:${t.amountKopecks}`);
  ok(types.includes('topup:500000') && types.includes('bonus:50000') && types.includes('placement_package_charge:0')
    && types.includes('boost_charge:-30000') && types.includes('boost_charge:-130000')
    && types.includes('hour_package_purchase:-50000') && types.includes('hour_allocation:0'),
    'журнал содержит прямую оплату пакета, бусты и часовые операции', types.join(', '));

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

  const withContacts = await req('GET', `/models?city=${encodeURIComponent('Сочи')}&search=${encodeURIComponent(`E2E Дешевле ${ts}`)}&activeContactsOnly=true`);
  ok(withContacts.data?.length === 1 && withContacts.data[0].id === bProfileId && withContacts.data[0].isPlacementActive === true,
    'фильтр «С контактами» (activeContactsOnly=true) находит анкету с активным показом');

  // Прямая оплата пакета моделью B на дни 7..9 (после стартовых 7 бесплатных)
  const bDays = [mskToday(7), mskToday(8), mskToday(9)];
  const bPack = await buyPackage(modelB, 3, bDays);
  ok((bPack.status === 200 || bPack.status === 201) && bPack.data?.balanceKopecks === 0,
    'модель B: пакет 3 дня оплачен напрямую, рублёвый баланс остался 0 ₽', `got ${bPack.status}`);

  const bDay8 = mskToday(8);
  const bPackDup = await req('POST', '/model/placement/packages/checkout', {
    token: modelB, body: { days: 3, dates: [bDay8, mskToday(10), mskToday(11)] },
  });
  ok(bPackDup.status === 400, 'повторный выбор уже оплаченного дня в новом пакете → 400', `got ${bPackDup.status}`);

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

  // 11. Отзывы на анкету: приём → модерация → публикация только одобренных
  console.log('\n11. Отзывы: приём, модерация и публикация');
  const emptyReviews = await req('GET', `/reviews/model/${bProfileId}`);
  ok(emptyReviews.status === 200 && Array.isArray(emptyReviews.data) && emptyReviews.data.length === 0,
    'GET /reviews/model/:id изначально отдаёт пустой список', `got ${emptyReviews.status}`);

  const shortReview = await req('POST', '/reviews', { body: { modelId: bProfileId, text: 'коротко', rating: 5 } });
  ok(shortReview.status === 400, 'отзыв короче 10 символов → 400', `got ${shortReview.status}`);

  const guestReview = await req('POST', '/reviews', {
    body: { modelId: bProfileId, authorName: 'Свят', rating: 5, text: 'Девушка реальная, похожа на фото. Массаж добросовестный.' },
  });
  ok((guestReview.status === 200 || guestReview.status === 201) && guestReview.data?.ok === true && guestReview.data?.status === 'pending',
    'гость отправляет отзыв без авторизации → pending', `got ${guestReview.status}`);

  const spamReview = await req('POST', '/reviews', {
    body: { modelId: bProfileId, rating: 2, text: 'Рекламный комментарий, который модератор отклонит.' },
  });
  ok(spamReview.status === 200 || spamReview.status === 201, 'второй отзыв (без имени → Аноним) принят', `got ${spamReview.status}`);

  const beforeModeration = await req('GET', `/reviews/model/${bProfileId}`);
  ok(beforeModeration.status === 200 && beforeModeration.data?.length === 0,
    'отзывы на модерации не видны публично');

  const modQueue = await req('GET', '/models/moderation/queue', { token: admin });
  const queuedIds = (modQueue.data?.reviews ?? []).map((r) => r.id);
  ok(modQueue.status === 200 && queuedIds.includes(guestReview.data?.id) && queuedIds.includes(spamReview.data?.id),
    'оба отзыва появились в очереди модерации админки', `got ${modQueue.status}`);

  const selfModerate = await req('PATCH', `/models/moderation/reviews/${guestReview.data?.id}`, {
    token: modelB, body: { status: 'approved' },
  });
  ok(selfModerate.status === 403, 'модель не может сама одобрить свой отзыв (403)', `got ${selfModerate.status}`);

  const approve = await req('PATCH', `/models/moderation/reviews/${guestReview.data?.id}`, {
    token: admin, body: { status: 'approved' },
  });
  ok(approve.status === 200 && approve.data?.status === 'approved', 'админ одобряет отзыв', `got ${approve.status}`);

  const reject = await req('PATCH', `/models/moderation/reviews/${spamReview.data?.id}`, {
    token: admin, body: { status: 'rejected', reason: 'Спам или реклама' },
  });
  ok(reject.status === 200 && reject.data?.status === 'rejected', 'админ отклоняет отзыв с причиной', `got ${reject.status}`);

  const afterModeration = await req('GET', `/reviews/model/${bProfileId}`);
  ok(afterModeration.status === 200 && afterModeration.data?.length === 1
    && afterModeration.data[0]?.id === guestReview.data?.id && afterModeration.data[0]?.authorName === 'Свят',
    'публично виден только одобренный отзыв', JSON.stringify(afterModeration.data));

  const staffCreate = await req('POST', '/models/moderation/reviews', {
    token: modelB, body: { modelId: bProfileId, authorName: 'Гость', rating: 4, text: 'Стройная, но руки сильные. Массаж обалденный.', publish: true },
  });
  ok(staffCreate.status === 403, 'модель не может создать отзыв через staff-ручку (403)', `got ${staffCreate.status}`);

  const staffPub = await req('POST', '/models/moderation/reviews', {
    token: admin, body: { modelId: bProfileId, authorName: 'Гость', rating: 4, text: 'Стройная, но руки сильные. Массаж обалденный.', publish: true },
  });
  ok((staffPub.status === 200 || staffPub.status === 201) && staffPub.data?.status === 'approved',
    'админ создаёт отзыв сразу опубликованным', `got ${staffPub.status}`);

  const staffDraft = await req('POST', '/models/moderation/reviews', {
    token: admin, body: { modelId: bProfileId, rating: 3, text: 'Черновик отзыва, отправленный на модерацию.', publish: false },
  });
  ok((staffDraft.status === 200 || staffDraft.status === 201) && staffDraft.data?.status === 'pending',
    'админ может отправить созданный отзыв на модерацию (publish=false)', `got ${staffDraft.status}`);

  const publishedList = await req('GET', '/models/moderation/reviews?status=approved', { token: admin });
  ok(publishedList.status === 200 && publishedList.data?.some((r) => r.id === staffPub.data?.id) && !publishedList.data?.some((r) => r.id === staffDraft.data?.id),
    'GET /models/moderation/reviews?status=approved возвращает только опубликованные');

  const modelReviewsAll = await req('GET', `/models/moderation/reviews?modelId=${bProfileId}`, { token: admin });
  ok(modelReviewsAll.status === 200 && modelReviewsAll.data?.some((r) => r.id === staffPub.data?.id)
    && modelReviewsAll.data?.some((r) => r.id === staffDraft.data?.id)
    && modelReviewsAll.data?.every((r) => r.modelId === bProfileId),
    'GET /models/moderation/reviews?modelId=... возвращает отзывы анкеты в любом статусе (для редактора анкеты)');

  const withStaff = await req('GET', `/reviews/model/${bProfileId}`);
  ok(withStaff.status === 200 && withStaff.data?.length === 2 && withStaff.data?.some((r) => r.id === staffPub.data?.id) && !withStaff.data?.some((r) => r.id === staffDraft.data?.id),
    'на анкете видны оба одобренных отзыва (от гостя и от админа)');

  const unpublish = await req('PATCH', `/models/moderation/reviews/${guestReview.data?.id}`, {
    token: admin, body: { status: 'pending' },
  });
  ok(unpublish.status === 200 && unpublish.data?.status === 'pending', 'снятие отзыва с публикации возвращает его на модерацию');

  const forbiddenDelete = await req('DELETE', `/models/moderation/reviews/${staffPub.data?.id}`, { token: modelB });
  ok(forbiddenDelete.status === 403, 'модель не может удалить отзыв (403)', `got ${forbiddenDelete.status}`);

  const delStaff = await req('DELETE', `/models/moderation/reviews/${staffPub.data?.id}`, { token: admin });
  const afterDelete = await req('GET', `/reviews/model/${bProfileId}`);
  ok((delStaff.status === 200 || delStaff.status === 201) && afterDelete.data?.length === 0,
    'удаление отзыва убирает его с публичной анкеты');

  // 12. Статьи: публичный раздел и CRUD из админки
  console.log('\n12. Статьи: публичный раздел и CRUD в админке');
  const pubArticles = await req('GET', '/articles');
  ok(pubArticles.status === 200 && Array.isArray(pubArticles.data)
    && pubArticles.data.some((a) => a.slug === 'podgotovka-k-seansu')
    && pubArticles.data.every((a) => !('content' in a)),
    'публичный список отдаёт карточки без текста статьи');

  const pubArticle = await req('GET', '/articles/slug/podgotovka-k-seansu');
  ok(pubArticle.status === 200 && pubArticle.data?.content?.includes('Личные границы')
    && pubArticle.data?.title?.includes('Подготовка к сеансу'),
    'публичная статья отдаётся по slug с полным текстом');

  const missingArticle = await req('GET', '/articles/slug/no-such-article');
  ok(missingArticle.status === 404, 'отсутствующая статья → 404');

  const adminArticlesForbidden = await req('GET', '/articles/admin', { token: model });
  ok(adminArticlesForbidden.status === 403, 'модель не видит staff-список статей (403)');

  const adminArticles = await req('GET', '/articles/admin', { token: admin });
  ok(adminArticles.status === 200 && adminArticles.data?.some((a) => a.slug === 'podgotovka-k-seansu'),
    'admin видит все статьи через /articles/admin');

  const articleSlug = `e2e-statya-${ts}`;
  const createForbidden = await req('POST', '/articles', {
    token: model, body: { slug: articleSlug, title: 'E2E статья', content: 'Текст тестовой статьи достаточной длины.' },
  });
  ok(createForbidden.status === 403, 'модель не может создать статью (403)');

  const presignForbidden = await req('POST', '/articles/image-presign', {
    token: model, body: { fileName: 'cover.png', mimeType: 'image/png', fileSize: 1024 },
  });
  ok(presignForbidden.status === 403, 'модель не может получить presign обложки (403)');

  const presignBadMime = await req('POST', '/articles/image-presign', {
    token: admin, body: { fileName: 'cover.exe', mimeType: 'application/x-msdownload', fileSize: 1024 },
  });
  ok(presignBadMime.status === 400, 'presign обложки: не-изображение → 400');

  const presign = await req('POST', '/articles/image-presign', {
    token: admin, body: { fileName: 'e2e-cover.png', mimeType: 'image/png', fileSize: 1024 },
  });
  ok((presign.status === 200 || presign.status === 201) && !!presign.data?.uploadUrl && !!presign.data?.cdnUrl,
    'admin получает presigned-ссылку для обложки статьи');

  const draft = await req('POST', '/articles', {
    token: admin, body: { slug: articleSlug, title: 'E2E статья', content: 'Текст тестовой статьи достаточной длины.', isPublished: false },
  });
  ok(draft.status === 201 && draft.data?.isPublished === false, 'admin создаёт черновик статьи');

  const draftPublic = await req('GET', `/articles/slug/${articleSlug}`);
  ok(draftPublic.status === 404, 'черновик статьи не виден публично');

  const publishArticle = await req('PATCH', `/articles/${draft.data?.id}`, {
    token: admin, body: { slug: articleSlug, title: 'E2E статья (опубликована)', content: 'Текст тестовой статьи достаточной длины.', isPublished: true },
  });
  ok(publishArticle.status === 200 && publishArticle.data?.isPublished === true && !!publishArticle.data?.publishedAt,
    'публикация черновика фиксирует дату');

  const pubAfter = await req('GET', `/articles/slug/${articleSlug}`);
  ok(pubAfter.status === 200 && pubAfter.data?.title?.includes('опубликована'), 'опубликованная статья доступна публично');

  const dupSlug = await req('POST', '/articles', {
    token: admin, body: { slug: articleSlug, title: 'Дубль slug', content: 'Текст тестовой статьи достаточной длины.' },
  });
  ok(dupSlug.status === 409, 'дублирующий slug → 409');

  const delArticleForbidden = await req('DELETE', `/articles/${draft.data?.id}`, { token: model });
  ok(delArticleForbidden.status === 403, 'модель не может удалить статью (403)');

  const delArticle = await req('DELETE', `/articles/${draft.data?.id}`, { token: admin });
  const delArticleCheck = await req('GET', `/articles/slug/${articleSlug}`);
  ok(delArticle.status === 200 && delArticleCheck.status === 404, 'удаление статьи убирает её из публичного раздела');

  console.log(`\nИтог: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('E2E fatal:', err);
  process.exit(1);
});
