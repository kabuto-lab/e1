/**
 * Ленивые фикстуры QA-прогона: каждый шаг может быть запущен как в общей очереди,
 * так и отдельно («Запустить с этого шага») — нужные сущности создаются по требованию.
 */
import { loginAs, mskDateString, nextHourIso, PNG_1PX, MP4_STUB, QaAssertionError } from './api';
import type { QaAuthSession, QaRunnerContext } from './types';

export function uid(ctx: QaRunnerContext): string {
  return ctx.state.runId;
}

export async function ensureAdmin(ctx: QaRunnerContext): Promise<QaAuthSession> {
  if (!ctx.state.admin) {
    ctx.state.admin = await loginAs(ctx.request, 'admin', 'Admin123!');
  }
  return ctx.state.admin;
}

export async function ensureModerator(ctx: QaRunnerContext): Promise<QaAuthSession> {
  if (ctx.state.moderator) return ctx.state.moderator;
  const admin = await ensureAdmin(ctx);
  const login = `qa_mod_${ctx.state.runId}`.slice(0, 30);
  const password = 'QaModPass123';
  const created = await ctx.request('POST', '/users', {
    token: admin.accessToken,
    body: { login, password, role: 'moderator' },
  });
  if (created.status !== 201 && created.status !== 200) {
    throw new QaAssertionError(`Не удалось создать модератора: HTTP ${created.status} ${JSON.stringify(created.data)}`);
  }
  ctx.state.moderatorLogin = login;
  ctx.state.moderatorPassword = password;
  ctx.state.moderator = await loginAs(ctx.request, login, password);
  return ctx.state.moderator;
}

export async function ensurePremiumProgram(ctx: QaRunnerContext): Promise<{ id: string; name: string }> {
  if (ctx.state.premiumProgramId) {
    return { id: ctx.state.premiumProgramId, name: ctx.state.premiumProgramName! };
  }
  const admin = await ensureAdmin(ctx);
  const name = `QA Премиум ${ctx.state.runId}`;
  const res = await ctx.request('POST', '/admin/model-programs', {
    token: admin.accessToken,
    body: {
      slug: `qa-premium-${ctx.state.runId}`,
      kind: 'program',
      category: 'hourly',
      name,
      russianName: name,
      price: 16_000,
      durationMinutes: 60,
      sortOrder: 990,
      isActive: true,
    },
  });
  if ((res.status !== 200 && res.status !== 201) || !res.data?.id) {
    throw new QaAssertionError(`Не удалось создать Премиум-программу: HTTP ${res.status}`);
  }
  ctx.state.premiumProgramId = res.data.id;
  ctx.state.premiumProgramName = name;
  return { id: res.data.id, name };
}

export async function ensureModelA(ctx: QaRunnerContext): Promise<QaAuthSession> {
  if (ctx.state.modelA) return ctx.state.modelA;
  const login = `qa_mod_a_${ctx.state.runId}`.slice(0, 30);
  const password = 'QaModelPass123';
  const res = await ctx.request('POST', '/auth/register', {
    body: { login, password, role: 'model', contactMethod: 'max', contactValue: `@qa_max_${ctx.state.runId}` },
  });
  if ((res.status !== 200 && res.status !== 201) || !res.data?.accessToken) {
    throw new QaAssertionError(`Регистрация modelA: HTTP ${res.status} ${JSON.stringify(res.data)}`);
  }
  ctx.state.modelA = {
    accessToken: res.data.accessToken,
    refreshToken: res.data.refreshToken,
    recoveryCode: res.data.recoveryCode,
    user: res.data.user,
  };
  const me = await ctx.request('GET', '/models/me', { token: ctx.state.modelA.accessToken });
  ctx.state.modelAProfileId = me.data?.id;
  return ctx.state.modelA;
}

export async function ensureModelB(ctx: QaRunnerContext): Promise<QaAuthSession> {
  if (ctx.state.modelB) return ctx.state.modelB;
  const login = `qa_mod_b_${ctx.state.runId}`.slice(0, 30);
  const res = await ctx.request('POST', '/auth/register', {
    body: { login, password: 'QaModelPass123', role: 'model', contactMethod: 'telegram', contactValue: `@qa_b_${ctx.state.runId}` },
  });
  if ((res.status !== 200 && res.status !== 201) || !res.data?.accessToken) {
    throw new QaAssertionError(`Регистрация modelB: HTTP ${res.status}`);
  }
  ctx.state.modelB = {
    accessToken: res.data.accessToken,
    refreshToken: res.data.refreshToken,
    recoveryCode: res.data.recoveryCode,
    user: res.data.user,
  };
  const me = await ctx.request('GET', '/models/me', { token: ctx.state.modelB.accessToken });
  ctx.state.modelBProfileId = me.data?.id;
  return ctx.state.modelB;
}

export async function uploadFixtureMedia(
  ctx: QaRunnerContext,
  token: string,
  modelId: string,
  kind: 'photo' | 'video' | 'verified' | 'verification_video',
  fileName?: string,
): Promise<{ id: string; cdnUrl: string }> {
  const isVideo = kind === 'video' || kind === 'verification_video';
  const mimeType = isVideo ? 'video/mp4' : 'image/png';
  const buffer = isVideo ? MP4_STUB : PNG_1PX;
  const name = fileName ?? `qa-${kind}-${Date.now()}.${isVideo ? 'mp4' : 'png'}`;
  const pre = await ctx.request('POST', '/profiles/media/presigned', {
    token,
    body: { fileName: name, mimeType, fileSize: buffer.byteLength, modelId },
  });
  if (pre.status !== 200 && pre.status !== 201) {
    throw new QaAssertionError(`Presign ${kind} failed: HTTP ${pre.status} ${JSON.stringify(pre.data)}`);
  }
  const put = await fetch(pre.data.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: buffer,
  });
  if (!put.ok) throw new QaAssertionError(`MinIO PUT failed: HTTP ${put.status}`);
  const albumCategory = kind === 'photo' ? 'portfolio' : kind === 'video' ? 'portfolio' : kind;
  const conf = await ctx.request('POST', `/profiles/media/${pre.data.mediaId}/confirm`, {
    token,
    body: { modelId, albumCategory, isPublicVisible: true, cdnUrl: pre.data.cdnUrl },
  });
  if (conf.status !== 200 && conf.status !== 201) {
    throw new QaAssertionError(`Confirm ${kind} failed: HTTP ${conf.status}`);
  }
  return { id: pre.data.mediaId as string, cdnUrl: pre.data.cdnUrl as string };
}

export async function topupWallet(ctx: QaRunnerContext, token: string, amountKopecks: number): Promise<number> {
  // На /model/wallet/topup стоит лимит 10/мин: при повторном прогоне сразу после предыдущего
  // дожидаемся конца минутного окна, чтобы фикстура не падала на 429.
  let topup = await ctx.request('POST', '/model/wallet/topup', { token, body: { amountKopecks }, expect429: true });
  for (let attempt = 0; topup.status === 429 && attempt < 5; attempt++) {
    const retryAfterSec = Number(topup.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? Math.min(retryAfterSec * 1000 + 300, 65_000)
      : 13_000;
    ctx.log(`Rate-limit на пополнении (10/мин) — ждём ${Math.ceil(waitMs / 1000)} сек до сброса окна`, 'warn');
    await new Promise((r) => setTimeout(r, waitMs));
    topup = await ctx.request('POST', '/model/wallet/topup', { token, body: { amountKopecks }, expect429: true });
  }
  if (topup.status !== 201 && topup.status !== 200) {
    throw new QaAssertionError(`Topup ${amountKopecks} failed: HTTP ${topup.status}`);
  }
  const sim = await ctx.request('POST', '/model/wallet/dev/simulate-topup', {
    token,
    body: { topupId: topup.data.topupId },
  });
  if (sim.status !== 200 && sim.status !== 201) {
    throw new QaAssertionError(`Simulate topup failed: HTTP ${sim.status} (WALLET_SIMULATION_ENABLED=true?)`);
  }
  return sim.data.balanceKopecks as number;
}

/** Полностью подготовленная модель A: верифицирована, Премиум-программа, активное размещение на сегодня. */
export async function ensurePublishedModelA(ctx: QaRunnerContext): Promise<{
  session: QaAuthSession;
  profileId: string;
  slug: string;
}> {
  const session = await ensureModelA(ctx);
  const admin = await ensureAdmin(ctx);
  const program = await ensurePremiumProgram(ctx);

  if (!ctx.state.modelASlug) {
    const upd = await ctx.request('PUT', `/models/${ctx.state.modelAProfileId}`, {
      token: session.accessToken,
      body: {
        displayName: `QA Модель А ${ctx.state.runId}`,
        rateHourly: '16000',
        isPublished: true,
        availabilityStatus: 'online',
        contactTelegram: `@qa_tg_${ctx.state.runId}`,
        contactMax: `@qa_max_${ctx.state.runId}`,
        contactWhatsapp: '+79005554433',
        programIds: [program.id],
        physicalAttributes: {
          age: 24, height: 172, weight: 55, bustSize: 3,
          city: 'Сочи', country: 'Россия',
          district: 'Центральный', metro: 'Адлер',
        },
      },
    });
    if (upd.status !== 200) {
      throw new QaAssertionError(`Заполнение анкеты A: HTTP ${upd.status} ${JSON.stringify(upd.data)}`);
    }
    ctx.state.modelASlug = upd.data.slug;
  }

  const me = await ctx.request('GET', '/models/me', { token: session.accessToken });
  if (me.data && me.data.isPublished !== true) {
    await ctx.request('PUT', `/profiles/${ctx.state.modelAProfileId}/publish`, {
      token: session.accessToken,
      body: { isPublished: true },
    });
  }
  if (me.data?.verificationStatus !== 'verified') {
    const vp = await uploadFixtureMedia(ctx, session.accessToken, ctx.state.modelAProfileId!, 'verified');
    await uploadFixtureMedia(ctx, session.accessToken, ctx.state.modelAProfileId!, 'verification_video');
    const video = await uploadFixtureMedia(ctx, session.accessToken, ctx.state.modelAProfileId!, 'video');
    ctx.state.videoMediaId = video.id;
    await ctx.request('PUT', `/profiles/media/${video.id}/approve`, { token: admin.accessToken, body: {} });
    const mainSet = await ctx.request('PUT', `/models/${ctx.state.modelAProfileId}/set-main-photo`, {
      token: session.accessToken,
      body: { photoUrl: vp.cdnUrl },
    });
    ctx.expectStatus(mainSet, 200);
    const ver = await ctx.request('PATCH', `/models/moderation/profiles/${ctx.state.modelAProfileId}/verification`, {
      token: admin.accessToken,
      body: { verificationStatus: 'verified' },
    });
    if (ver.status !== 200) throw new QaAssertionError(`Верификация A: HTTP ${ver.status}`);
    // Верификация по умолчанию включает режим «без контактов» — для гостевых проверок открываем их админом.
    await ctx.request('PUT', `/models/${ctx.state.modelAProfileId}`, {
      token: admin.accessToken,
      body: { contactsHidden: false },
    });
  } else if (me.data?.contactsHidden) {
    await ctx.request('PUT', `/models/${ctx.state.modelAProfileId}`, {
      token: admin.accessToken,
      body: { contactsHidden: false },
    });
  }

  const placement = await ctx.request('GET', '/model/placement', { token: session.accessToken });
  if (!placement.data?.isActiveNow) {
    const today = mskDateString(0);
    await buyPlacementPackage(ctx, session.accessToken, 3, [today, mskDateString(1), mskDateString(2)]);
    ctx.state.placementSlotDate = today;
  }
  ctx.state.placementHourIso = nextHourIso(1);

  return { session, profileId: ctx.state.modelAProfileId!, slug: ctx.state.modelASlug! };
}

/** Прямая оплата пакета размещения (3/7/30 дней) через dev-эмуляцию Т-Банка. */
export async function buyPlacementPackage(
  ctx: QaRunnerContext,
  token: string,
  days: 3 | 7 | 30,
  dates?: string[],
): Promise<any> {
  const picked = dates ?? Array.from({ length: days }, (_, i) => mskDateString(8 + i));
  const checkout = await ctx.request('POST', '/model/placement/packages/checkout', {
    token,
    body: { days, dates: picked },
  });
  if (checkout.status !== 200 && checkout.status !== 201) {
    throw new QaAssertionError(`Checkout пакета ${days} дн.: HTTP ${checkout.status} ${JSON.stringify(checkout.data)}`);
  }
  const sim = await ctx.request('POST', `/model/placement/packages/${checkout.data.orderId}/simulate`, { token });
  if (sim.status !== 200 && sim.status !== 201) {
    throw new QaAssertionError(`Simulate пакета ${days} дн.: HTTP ${sim.status} ${JSON.stringify(sim.data)}`);
  }
  return { ...sim.data, orderId: checkout.data.orderId };
}
