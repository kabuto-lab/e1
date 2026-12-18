/**
 * Сценарии админа / модератора A-01–A-09.
 */
import { findButtonByText, waitFor } from '../api';
import {
  ensureAdmin,
  ensureModelA,
  ensureModelB,
  ensureModerator,
  ensurePremiumProgram,
  ensurePublishedModelA,
  uploadFixtureMedia,
} from '../fixtures';
import type { QaStep } from '../types';

export const adminSteps: QaStep[] = [
  {
    id: 'A-01',
    group: 'admin',
    title: 'Вход через /admin-login, меню без старых разделов, запрет дашборда для модели',
    expected: 'Форма входа пускает админа в /dashboard; в меню нет «Бронирования»/«Выплаты»/«Заработок»; модель получает 403 на staff API.',
    actions: [
      'Войти через форму /admin-login под admin',
      'Проверить редирект в /dashboard и отсутствие старых разделов в меню',
      'Проверить, что токен модели не даёт доступ к /users (403)',
    ],
    async run(ctx) {
      ctx.action('Входим через форму /admin-login');
      ctx.setSession(null);
      const doc = await ctx.navigate('/admin-login');
      await waitFor(() => doc.querySelector('form input[type="password"]'), { label: 'форма входа админа' });
      await ctx.fill(doc.querySelector('form input[type="text"]')!, 'admin');
      await ctx.fill(doc.querySelector('form input[type="password"]')!, 'Admin123!');
      await ctx.click(doc.querySelector('form button[type="submit"]')!);
      await waitFor(() => ctx.frameWin().location.pathname.startsWith('/dashboard'), { timeoutMs: 15_000, label: 'редирект в /dashboard' });

      ctx.action('Проверяем меню дашборда');
      const dashDoc = await waitFor(() => (ctx.frameDoc().body.textContent?.length ?? 0) > 100 ? ctx.frameDoc() : null, { label: 'дашборд' });
      const menuText = dashDoc.body.textContent ?? '';
      for (const gone of ['Бронирования', 'Выплаты', 'Заработок']) {
        ctx.assert(!menuText.includes(gone), `В меню дашборда остался пункт «${gone}»`);
      }
      await ctx.sleep(300);
      const token = ctx.frameWin().localStorage.getItem('accessToken');
      ctx.assert(!!token, 'Токен админа не сохранён после входа через форму');
      const me = await ctx.request('GET', '/auth/me', { token: token! });
      ctx.state.admin = {
        accessToken: token!,
        refreshToken: ctx.frameWin().localStorage.getItem('refreshToken') ?? '',
        user: { id: me.data.userId ?? me.data.id, login: 'admin', role: 'admin' },
      };

      ctx.action('Проверяем запрет доступа модели к /users');
      const model = await ensureModelA(ctx);
      const forbidden = await ctx.request('GET', '/users', { token: model.accessToken });
      ctx.expectStatus(forbidden, 403);
    },
  },
  {
    id: 'A-02',
    group: 'admin',
    title: 'Модерация анкет: очередь, снятие с публикации скрывает анкету сразу',
    expected: 'GET /models/moderation/queue доступен админу; снятая с публикации анкета исчезает из каталога и по прямой ссылке (404).',
    actions: [
      'Запросить очередь модерации под админом → 200',
      'Снять анкету модели A с публикации',
      'Проверить 404 по прямой ссылке и отсутствие в каталоге',
      'Вернуть анкету в публикацию',
    ],
    async run(ctx) {
      ctx.action('Запрашиваем очередь модерации');
      const admin = await ensureAdmin(ctx);
      const { profileId, slug } = await ensurePublishedModelA(ctx);
      const queue = await ctx.request('GET', '/models/moderation/queue', { token: admin.accessToken });
      ctx.expectStatus(queue, 200);

      ctx.action('Снимаем анкету с публикации');
      const model = await ensureModelA(ctx);
      await ctx.request('PUT', `/profiles/${profileId}/publish`, { token: model.accessToken, body: { isPublished: false } });

      ctx.action('Проверяем скрытость анкеты');
      const direct = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(direct, 404);
      const list = await ctx.request('GET', `/models?search=${encodeURIComponent('QA Модель А ' + ctx.state.runId)}`);
      ctx.assert(list.data.length === 0, 'Скрытая анкета осталась в каталоге');

      ctx.action('Возвращаем анкету в публикацию');
      await ctx.request('PUT', `/profiles/${profileId}/publish`, { token: model.accessToken, body: { isPublished: true } });
    },
  },
  {
    id: 'A-03',
    group: 'admin',
    title: 'Модерация фото и видео: одобрение, отклонение с причиной, главное фото',
    expected: 'Отклонённое фото не попадает в публичную анкету; одобренное видео включает фильтр «Только с видео»; set-main работает.',
    actions: [
      'Загрузить два фото модели A',
      'Одобрить одно фото и отклонить другое с причиной под админом',
      'Назначить одобренное фото главным под моделью',
      'Проверить защиту медиа (401 гостю) и фильтр «Только с видео»',
    ],
    async run(ctx) {
      ctx.action('Загружаем тестовые фото');
      const admin = await ensureAdmin(ctx);
      const { session, profileId } = await ensurePublishedModelA(ctx);
      const good = await uploadFixtureMedia(ctx, session.accessToken, profileId, 'photo');
      const bad = await uploadFixtureMedia(ctx, session.accessToken, profileId, 'photo');
      ctx.state.portfolioMediaId = good.id;
      ctx.state.rejectedMediaId = bad.id;

      ctx.action('Одобряем и отклоняем фото под админом');
      const app = await ctx.request('PUT', `/profiles/media/${good.id}/approve`, { token: admin.accessToken, body: {} });
      ctx.expectStatus(app, 200);
      const rej = await ctx.request('PUT', `/profiles/media/${bad.id}/reject`, {
        token: admin.accessToken, body: { moderationStatus: 'rejected', moderationReason: 'QA: размытое фото' },
      });
      ctx.expectStatus(rej, 200);

      ctx.action('Назначаем главное фото');
      const setMain = await ctx.request('PUT', `/profiles/media/${good.id}/set-main?modelId=${profileId}`, {
        token: session.accessToken, body: {},
      });
      ctx.expectStatus(setMain, 200);

      ctx.action('Проверяем права на медиа и фильтр видео');
      const anonMedia = await ctx.request('GET', `/profiles/models/${profileId}/media`);
      ctx.expectStatus(anonMedia, 401);
      const media = await ctx.request('GET', `/profiles/models/${profileId}/media`, { token: session.accessToken });
      ctx.expectStatus(media, 200);
      const rejected = (media.data as any[]).find((m) => m.id === bad.id);
      ctx.assert(rejected && (rejected.isApproved === false || rejected.moderationStatus === 'rejected' || rejected.status === 'rejected'), 'Отклонённое фото не помечено отклонённым');
      const videoFilter = await ctx.request('GET', '/models?hasVideoOnly=true&search=' + encodeURIComponent('QA Модель А ' + ctx.state.runId));
      ctx.assert(videoFilter.data.length === 1, 'Фильтр «Только с видео» не нашёл анкету');
    },
  },
  {
    id: 'A-04',
    group: 'admin',
    title: 'Редактирование анкеты админом (метро, программы, MAX/WhatsApp)',
    expected: 'PUT /models/:id сохраняет district/metro, программы и контакты; публичная анкета обновляется.',
    actions: [
      'Обновить анкету модели A через PUT /models/:id под админом',
      'Открыть публичную анкету и проверить сохранённые MAX и метро',
    ],
    async run(ctx) {
      ctx.action('Обновляем анкету под админом');
      const admin = await ensureAdmin(ctx);
      const { profileId, slug } = await ensurePublishedModelA(ctx);
      const program = await ensurePremiumProgram(ctx);
      const upd = await ctx.request('PUT', `/models/${profileId}`, {
        token: admin.accessToken,
        body: {
          contactMax: '@qa_admin_max',
          contactWhatsapp: '+79009998877',
          programIds: [program.id],
          physicalAttributes: { age: 24, height: 172, weight: 55, bustSize: 3, city: 'Сочи', district: 'Центральный', metro: 'Адлер' },
        },
      });
      ctx.expectStatus(upd, 200);

      ctx.action('Проверяем публичную анкету');
      const pub = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(pub, 200);
      ctx.assert(pub.data.contactMax === '@qa_admin_max', 'MAX не обновлён админом');
      ctx.assert(pub.data.physicalAttributes?.metro === 'Адлер', 'Метро не сохранилось');
    },
  },
  {
    id: 'A-05',
    group: 'admin',
    title: 'Справочник программ: создание, дубль 409, изменение цены, деактивация, удаление',
    expected: 'CRUD /admin/model-programs; дубль slug → 409; неактивная позиция исчезает из каталога программ и фильтра.',
    actions: [
      'Создать допуслугу через POST /admin/model-programs',
      'Проверить конфликт дубля slug (409) и изменить цену',
      'Деактивировать позицию и проверить скрытость из публичного справочника и выбора модели',
      'Удалить тестовую позицию',
    ],
    async run(ctx) {
      ctx.action('Создаём тестовую допуслугу');
      const admin = await ensureAdmin(ctx);
      const slug = `qa-crud-${ctx.state.runId}`;
      const created = await ctx.request('POST', '/admin/model-programs', {
        token: admin.accessToken,
        body: { slug, kind: 'addon', category: 'additional', name: `QA Доп ${ctx.state.runId}`, russianName: 'QA Доп', price: 3000, isActive: true },
      });
      ctx.expectStatus(created, [200, 201]);
      const id = created.data.id;
      ctx.state.crudProgramId = id;

      ctx.action('Проверяем дубль slug и меняем цену');
      const dup = await ctx.request('POST', '/admin/model-programs', {
        token: admin.accessToken,
        body: { slug, kind: 'addon', category: 'additional', name: 'Дубль', price: 1000 },
      });
      ctx.expectStatus(dup, 409);

      const upd = await ctx.request('PUT', `/admin/model-programs/${id}`, { token: admin.accessToken, body: { price: 4500 } });
      ctx.expectStatus(upd, 200);

      ctx.action('Деактивируем и проверяем видимость');
      const off = await ctx.request('PUT', `/admin/model-programs/${id}`, { token: admin.accessToken, body: { isActive: false } });
      ctx.expectStatus(off, 200);

      const pubCatalog = await ctx.request('GET', '/models/program-catalog');
      ctx.assert(!(pubCatalog.data as any[]).some((p) => p.id === id), 'Неактивная программа осталась в публичном справочнике');

      const model = await ensureModelA(ctx);
      const assignOff = await ctx.request('PUT', `/models/${ctx.state.modelAProfileId}`, {
        token: model.accessToken, body: { programIds: [id] },
      });
      ctx.expectStatus(assignOff, 400);

      ctx.action('Удаляем тестовую позицию');
      const del = await ctx.request('DELETE', `/admin/model-programs/${id}`, { token: admin.accessToken });
      ctx.expectStatus(del, 200);
    },
  },
  {
    id: 'A-06',
    group: 'admin',
    title: 'Пользователи: поиск, блокировка (suspended) и разблокировка',
    expected: 'Заблокированный пользователь не может войти (401); после разблокировки вход снова работает.',
    actions: [
      'Зарегистрировать тестового пользователя и найти его в blockable',
      'Заблокировать (suspended) и проверить отказ входа (401)',
      'Разблокировать и проверить успешный вход (200)',
    ],
    async run(ctx) {
      ctx.action('Создаём и ищем пользователя');
      const admin = await ensureAdmin(ctx);
      const login = `qa_ban_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaBanPass123', role: 'model', contactMethod: 'max', contactValue: `@ban_${ctx.state.runId}` },
      });
      ctx.expectStatus(reg, 201);
      const userId = reg.data.user.id;

      const found = await ctx.request('GET', `/users/blockable?query=${login}`, { token: admin.accessToken });
      ctx.assert((found.data as any[]).some((u) => u.id === userId), 'Пользователь не найден в blockable');

      ctx.action('Блокируем пользователя и проверяем вход');
      const ban = await ctx.request('POST', `/users/${userId}/status`, { token: admin.accessToken, body: { status: 'suspended' } });
      ctx.expectStatus(ban, [200, 201]);
      const blockedLogin = await ctx.request('POST', '/auth/login', { body: { identifier: login, password: 'QaBanPass123' } });
      ctx.expectStatus(blockedLogin, 401);

      ctx.action('Разблокируем и проверяем вход');
      const unban = await ctx.request('POST', `/users/${userId}/status`, { token: admin.accessToken, body: { status: 'active' } });
      ctx.expectStatus(unban, [200, 201]);
      const okLogin = await ctx.request('POST', '/auth/login', { body: { identifier: login, password: 'QaBanPass123' } });
      ctx.expectStatus(okLogin, 200);
    },
  },
  {
    id: 'A-07',
    group: 'admin',
    title: 'Поддержка (оператор): входящие от гостя и модели, ответ, прочитано, 401 без входа',
    expected: 'Staff API без JWT → 401, под моделью → 403; оператор видит диалоги и отвечает; гость видит ответ.',
    actions: [
      'Создать обращение в поддержку от имени модели',
      'Проверить защиту staff API: без токена 401, под моделью 403',
      'Найти диалог под админом, ответить и отметить прочитанным',
      'Проверить видимость ответа оператора у отправителя',
    ],
    async run(ctx) {
      ctx.action('Создаём обращение в поддержку');
      const admin = await ensureAdmin(ctx);
      const model = await ensureModelA(ctx);

      const sess = await ctx.supportRequest('POST', 'session', { name: `QA Модель ${ctx.state.runId}` });
      ctx.expectStatus(sess, [200, 201]);
      const msg = `QA A-07 вопрос модели ${Date.now()}`;
      const sent = await ctx.supportRequest('POST', 'messages', { clientMessageId: crypto.randomUUID(), text: msg });
      ctx.expectStatus(sent, [200, 201]);

      ctx.action('Проверяем права на staff API');
      const anon = await ctx.request('GET', '/support-chat/staff/threads');
      ctx.expectStatus(anon, 401);
      const asModel = await ctx.request('GET', '/support-chat/staff/threads', { token: model.accessToken });
      ctx.expectStatus(asModel, 403);

      ctx.action('Отвечаем на обращение под админом');
      const threads = await ctx.request('GET', '/support-chat/staff/threads?q=' + encodeURIComponent(`QA Модель ${ctx.state.runId}`), { token: admin.accessToken });
      const list = threads.data?.items ?? threads.data?.threads ?? [];
      const thread = list.find((t: any) => t.visitorName === `QA Модель ${ctx.state.runId}`) ?? list[0];
      ctx.assert(!!thread, 'Диалог модели не найден у оператора');
      ctx.state.modelThreadId = thread.id;

      const reply = await ctx.request('POST', `/support-chat/staff/threads/${thread.id}/messages`, {
        token: admin.accessToken, body: { clientMessageId: crypto.randomUUID(), text: 'Здравствуйте! Ответ оператора QA.' },
      });
      ctx.expectStatus(reply, [200, 201]);

      ctx.action('Проверяем ответ у отправителя и отмечаем прочитанным');
      const visitorMsgs = await ctx.supportRequest('GET', 'messages');
      ctx.assert((visitorMsgs.data?.messages ?? []).some((m: any) => m.sender === 'operator'), 'Гость не видит ответ оператора');

      const read = await ctx.request('POST', `/support-chat/staff/threads/${thread.id}/read`, {
        token: admin.accessToken, body: { messageIds: (visitorMsgs.data?.messages ?? []).map((m: any) => m.id).slice(0, 10) },
      });
      ctx.expectStatus(read, [200, 201]);
    },
  },
  {
    id: 'A-08',
    group: 'admin',
    title: 'Настройки и CMS: публичный брендинг и отсутствие устаревших каналов поддержки',
    expected: 'GET /settings/public работает; в настройках нет ссылок на ТГ-бота поддержки или почты поддержки.',
    actions: [
      'Проверить GET /settings/public (textLogo)',
      'Проверить отсутствие старого бота и почты поддержки в /settings',
      'Проверить доступ к /cms/pages',
    ],
    async run(ctx) {
      ctx.action('Проверяем публичные настройки');
      const admin = await ensureAdmin(ctx);
      const pub = await ctx.request('GET', '/settings/public');
      ctx.expectStatus(pub, 200);
      ctx.assert(typeof pub.data.textLogo === 'string', 'Нет textLogo в публичных настройках');

      ctx.action('Проверяем настройки и CMS под админом');
      const settings = await ctx.request('GET', '/settings', { token: admin.accessToken });
      ctx.expectStatus(settings, 200);
      const raw = JSON.stringify(settings.data);
      ctx.assert(!/@love_manager_msk|support@mymuse/i.test(raw), 'В настройках остались старый бот/почта поддержки');

      const cms = await ctx.request('GET', '/cms/pages');
      ctx.expectStatus(cms, [200, 401, 403]);
    },
  },
  {
    id: 'A-09',
    group: 'admin',
    title: 'Роль модератора: доступ к модерации/поддержке, запрет банов, смены роли на admin и настроек',
    expected: 'Модератор открывает очередь и поддержку, но POST /users/:id/status → 403, назначение admin → 403, POST /settings → 403.',
    actions: [
      'Создать модератора и проверить доступ к очереди и поддержке (200)',
      'Попытаться заблокировать пользователя под модератором → 403',
      'Попытаться повысить себя до admin или изменить роль admin → 403',
      'Попытаться изменить настройки сайта под модератором → 403',
    ],
    async run(ctx) {
      ctx.action('Проверяем доступ модератора к очереди и поддержке');
      const mod = await ensureModerator(ctx);
      const admin = await ensureAdmin(ctx);
      const target = await ensureModelB(ctx);

      const queue = await ctx.request('GET', '/models/moderation/queue', { token: mod.accessToken });
      ctx.expectStatus(queue, 200);
      const support = await ctx.request('GET', '/support-chat/staff/threads', { token: mod.accessToken });
      ctx.expectStatus(support, 200);

      ctx.action('Проверяем запрет блокировки пользователей');
      const ban = await ctx.request('POST', `/users/${target.user.id}/status`, { token: mod.accessToken, body: { status: 'suspended' } });
      ctx.expectStatus(ban, 403);

      ctx.action('Проверяем запрет смены ролей');
      const esc = await ctx.request('PATCH', `/users/${mod.user.id}/role`, { token: mod.accessToken, body: { role: 'admin' } });
      ctx.expectStatus(esc, [400, 403]);
      const adminId = (await ctx.request('GET', '/users?role=admin', { token: admin.accessToken })).data.find((u: any) => u.login === 'admin')?.id;
      if (adminId) {
        const touchAdmin = await ctx.request('PATCH', `/users/${adminId}/role`, { token: mod.accessToken, body: { role: 'moderator' } });
        ctx.expectStatus(touchAdmin, 403);
      }

      ctx.action('Проверяем запрет изменения настроек');
      const settings = await ctx.request('POST', '/settings', { token: mod.accessToken, body: { textLogo: 'HACK' } });
      ctx.expectStatus(settings, 403);
    },
  },
  {
    id: 'A-10',
    group: 'admin',
    title: 'Единые «Диалоги» (/dashboard/dialogs): пользователи и гости в одном списке, контекст анкеты, светлая/тёмная темы',
    expected: 'Один пункт «Диалоги» в меню; фильтры «Все/Пользователи/Гости сайта» работают; при выборе модели видна карточка анкеты; в светлой теме заголовок тёмный на белом.',
    actions: [
      'Открыть /dashboard/dialogs под админом и проверить отсутствие пунктов «Сообщения» и «Поддержка» в меню',
      'Переключить фильтр «Гости сайта» и открыть диалог гостя',
      'Переключить фильтр «Пользователи», открыть диалог с моделью A и проверить карточку контекста анкеты',
      'Проверить читаемость заголовка в светлой (wp-admin) и тёмной (default) теме',
    ],
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      const model = await ensureModelA(ctx);
      const adminUser = (await ctx.request('GET', '/users?role=admin', { token: admin.accessToken })).data.find((u: any) => u.login === 'admin');
      const started = await ctx.request('POST', '/messages/conversations', {
        token: model.accessToken,
        body: { targetUserId: adminUser.id },
      });
      ctx.expectStatus(started, [200, 201]);
      const conversationId = started.data.conversationId;

      ctx.action('Открываем единые «Диалоги» под админом');
      ctx.setSession(admin);
      const doc = await ctx.navigate('/dashboard/dialogs');
      await waitFor(() => doc.querySelector('[data-qa-dashboard-dialogs]'), { timeoutMs: 15_000, label: 'раздел «Диалоги»' });
      const menuText = doc.querySelector('aside')?.textContent ?? '';
      ctx.assert(menuText.includes('Диалоги'), 'В меню нет пункта «Диалоги»');
      ctx.assert(!menuText.includes('Поддержка') && !/\bСообщения\b/.test(menuText), 'В меню остались дубли «Сообщения»/«Поддержка»');

      ctx.action('Проверяем фильтр «Гости сайта»');
      await ctx.click(findButtonByText(doc, 'Гости сайта')!);
      await waitFor(
        () => Array.from(doc.querySelectorAll('[data-qa-dialog-item="guest"]')).length > 0
          && doc.querySelectorAll('[data-qa-dialog-item="user"]').length === 0,
        { label: 'в списке только гости сайта' },
      );

      ctx.action('Открываем диалог с моделью и проверяем карточку контекста');
      await ctx.click(findButtonByText(doc, 'Пользователи')!);
      const modelItem = await waitFor(
        () => Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-qa-dialog-item="user"]')).find((b) => b.textContent?.includes('QA Модель А')),
        { timeoutMs: 10_000, label: 'диалог с моделью A' },
      );
      await ctx.click(modelItem);
      await waitFor(() => doc.querySelector('[data-qa-dialog-context]'), { timeoutMs: 10_000, label: 'карточка контекста анкеты модели' });
      void conversationId;

      ctx.action('Проверяем контраст заголовка в светлой и тёмной темах');
      for (const [theme, minLum] of [['wp-admin', 0], ['default', 200]] as const) {
        await ctx.frameWin().localStorage.setItem('dashboard-ui-theme', theme);
        const d = await ctx.navigate('/dashboard/dialogs');
        const h1 = await waitFor(() => d.querySelector('h1'), { label: 'заголовок «Диалоги»' });
        const color = ctx.frameWin().getComputedStyle(h1).color;
        const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        ctx.assert(!!m, `Не удалось прочитать цвет заголовка: ${color}`);
        const r = Number(m![1]);
        if (theme === 'wp-admin') ctx.assert(r < 60, `В светлой теме заголовок слишком светлый: ${color}`);
        else ctx.assert(r > 200, `В тёмной теме заголовок слишком тёмный: ${color}`);
        void minLum;
      }
      await ctx.frameWin().localStorage.setItem('dashboard-ui-theme', 'wp-admin');
    },
  },
  {
    id: 'A-11',
    group: 'admin',
    title: 'Оболочка админки: группы меню, переключатель темы в шапке, финансовая главная и таблица моделей',
    expected: 'В меню есть секции «Обзор», «Анкеты», «Коммуникации», «Люди», «Система»; кнопка в шапке переключает тему; /dashboard показывает выручку; /dashboard/models/list — таблица со строками.',
    actions: [
      'Открыть /dashboard под админом и проверить секции меню',
      'Проверить KPI-карточки финансовой главной и GET /admin/overview',
      'Переключить тему через кнопку в верхней шапке (wp-admin ↔ default) и проверить сохранение в localStorage',
      'Открыть /dashboard/models/list и проверить таблицу анкет',
    ],
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      ctx.setSession(admin);
      ctx.action('Открываем главную админки и проверяем группы меню');
      const doc = await ctx.navigate('/dashboard');
      await waitFor(() => doc.querySelector('[data-qa="dashboard-topbar"]'), { timeoutMs: 15_000, label: 'верхняя шапка админки' });
      const menuText = doc.querySelector('aside')?.textContent ?? '';
      for (const section of ['Обзор', 'Анкеты', 'Коммуникации', 'Люди', 'Система']) {
        ctx.assert(menuText.includes(section), `В меню админки нет секции «${section}»`);
      }

      ctx.action('Проверяем финансовые KPI на главной');
      await waitFor(() => doc.body.textContent?.includes('Выручка за 30 дней'), { timeoutMs: 15_000, label: 'KPI выручки за 30 дней' });
      for (const label of ['На балансах моделей', 'Банк часов', 'В эфире сейчас', 'Последние операции']) {
        ctx.assert(doc.body.textContent?.includes(label), `На главной нет блока «${label}»`);
      }
      const overview = await ctx.request('GET', '/admin/overview', { token: admin.accessToken });
      ctx.expectStatus(overview, 200);

      ctx.action('Проверяем переключатель темы в шапке');
      const before = ctx.frameDoc().querySelector('[data-dashboard-theme]')?.getAttribute('data-dashboard-theme');
      await ctx.click(ctx.frameDoc().querySelector('[data-qa="dashboard-theme-toggle"]')!);
      await waitFor(() => {
        const now = ctx.frameDoc().querySelector('[data-dashboard-theme]')?.getAttribute('data-dashboard-theme');
        return now && now !== before ? now : null;
      }, { label: 'смена data-dashboard-theme по клику в шапке' });
      const stored = ctx.frameWin().localStorage.getItem('dashboard-ui-theme');
      ctx.assert(stored !== before && (stored === 'wp-admin' || stored === 'default'), 'Тема не сохранилась в localStorage');

      ctx.action('Открываем таблицу моделей');
      const modelsDoc = await ctx.navigate('/dashboard/models/list');
      await waitFor(() => modelsDoc.querySelector('table tbody tr'), { timeoutMs: 15_000, label: 'строки таблицы моделей' });
      ctx.assert(modelsDoc.body.textContent?.includes('Оплаченный показ'), 'В таблице моделей нет колонки оплаченного показа');
    },
  },
  {
    id: 'A-12',
    group: 'admin',
    title: 'Витрина анкеты из админки: «Топ», «Новая», «Бессрочно» и открытие редактирования модели',
    expected: 'В таблице моделей переключатели «Топ»/«Новая»/«Бессрочно» меняют флаги через PUT /models/:id/featured; страница /dashboard/models/:id/edit загружается с JWT и не показывает «Модель не найдена».',
    actions: [
      'Открыть /dashboard/models/list под админом',
      'Переключить «Топ», «Новая» и «Бессрочно» на первой анкете и проверить aria-pressed',
      'Открыть /dashboard/models/:id/edit и проверить загрузку формы редактирования',
      'Вернуть исходные флаги витрины',
    ],
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      ctx.setSession(admin);
      ctx.action('Открываем список моделей и переключаем флаги витрины');
      const doc = await ctx.navigate('/dashboard/models/list?from=qa-showcase');
      await waitFor(() => doc.querySelector('[data-qa-showcase-toggles] button[aria-label*="Топ"]'), { timeoutMs: 15_000, label: 'переключатели витрины' });
      await ctx.sleep(300);
      const row = ctx.frameDoc().querySelector('table tbody tr')!;
      const editHref = row.querySelector('a[href*="/edit"]')?.getAttribute('href');
      ctx.assert(Boolean(editHref), 'В строке модели нет ссылки на редактирование');

      const getRowButtons = () => Array.from(
        ctx.frameDoc().querySelectorAll('table tbody tr')[0]?.querySelectorAll('[data-qa-showcase-toggles] button') ?? [],
      ) as HTMLElement[];
      const initial = getRowButtons().map((b) => b.getAttribute('aria-pressed') === 'true');
      for (let i = 0; i < 3; i += 1) {
        const target = !initial[i];
        if (getRowButtons()[i]?.getAttribute('aria-pressed') !== String(target)) {
          await ctx.click(getRowButtons()[i]);
        }
        await waitFor(() => getRowButtons()[i]?.getAttribute('aria-pressed') === String(target), { label: `переключение флага витрины #${i}` });
        await ctx.sleep(300);
      }

      ctx.action('Открываем редактирование модели из админки (JWT на GET /models/id/:id)');
      const editDoc = await ctx.navigate(editHref!);
      await waitFor(() => editDoc.querySelector('form, input[name="displayName"], [data-qa-edit-model]') || editDoc.body.textContent?.includes('Модель не найдена'), {
        timeoutMs: 20_000,
        label: 'форма редактирования анкеты',
      });
      ctx.assert(!editDoc.body.textContent?.includes('Модель не найдена'), 'Страница редактирования показала «Модель не найдена»');

      ctx.action('Возвращаем исходные флаги витрины');
      await ctx.navigate('/dashboard/models/list?from=qa-showcase-restore');
      await waitFor(() => getRowButtons().length === 3, { timeoutMs: 15_000, label: 'таблица моделей' });
      await ctx.sleep(300);
      for (let i = 0; i < 3; i += 1) {
        const now = getRowButtons()[i]?.getAttribute('aria-pressed') === 'true';
        if (now !== initial[i]) {
          await ctx.click(getRowButtons()[i]);
          await waitFor(() => getRowButtons()[i]?.getAttribute('aria-pressed') === String(initial[i]), { label: `возврат флага #${i}` });
          await ctx.sleep(250);
        }
      }
    },
  },
  {
    id: 'A-14',
    group: 'admin',
    title: 'Режим «Анкета на сайте без контактов»: баннер модели, скрытые плитки и открытие контактов админом',
    expected: 'При hideContactsOnVerify=true анкета после верификации видна на сайте без контактов; модель видит баннер на главной; админ включает режим в настройках и открывает контакты в редакторе анкеты.',
    actions: [
      'Проверить переключатель «Анкета на сайте без контактов» во вкладке «Публикация и контакты» (/dashboard/settings)',
      'Подготовить анкету B с contactsHidden=true и открыть главную кабинета модели B → баннер «Ваша анкета на сайте, но пока без контактов»',
      'Открыть публичную анкету B гостем → уведомление «контакты скоро будут открыты», без ссылок t.me/wa.me',
      'Открыть контакты через редактор модели в админке и проверить появление плиток',
      'Вернуть исходную настройку hideContactsOnVerify',
    ],
    async run(ctx) {
      const admin = await ensureAdmin(ctx);
      ctx.action('Включаем режим hideContactsOnVerify в /dashboard/settings');
      ctx.setSession(admin);
      const settingsBefore = await ctx.request('GET', '/settings', { token: admin.accessToken });
      const originalHide = settingsBefore.data?.hideContactsOnVerify !== false;
      await ctx.request('POST', '/settings', { token: admin.accessToken, body: { hideContactsOnVerify: true } });

      try {
        const settingsDoc = await ctx.navigate('/dashboard/settings');
        await waitFor(() => findButtonByText(settingsDoc, 'Публикация и контакты'), { timeoutMs: 15_000, label: 'вкладка «Публикация и контакты»' });
        await ctx.click(findButtonByText(settingsDoc, 'Публикация и контакты')!);
        await waitFor(() => settingsDoc.querySelector('[aria-label="Анкета на сайте без контактов после верификации"]'), { label: 'переключатель режима' });
        ctx.assert(settingsDoc.querySelector('[aria-label="Анкета на сайте без контактов после верификации"]')?.getAttribute('aria-checked') === 'true', 'Переключатель режима выключен');

        ctx.action('Проверяем баннер в кабинете модели B с contactsHidden=true');
        const modelB = await ensureModelB(ctx);
        const bProfileId = ctx.state.modelBProfileId!;
        const bMe = await ctx.request('GET', '/models/me', { token: modelB.accessToken });
        if (bMe.data?.verificationStatus !== 'verified') {
          await uploadFixtureMedia(ctx, modelB.accessToken, bProfileId, 'verified');
          await uploadFixtureMedia(ctx, modelB.accessToken, bProfileId, 'verification_video');
          const bVer = await ctx.request('PATCH', `/models/moderation/profiles/${bProfileId}/verification`, {
            token: admin.accessToken,
            body: { verificationStatus: 'verified' },
          });
          ctx.expectStatus(bVer, 200);
          ctx.assert(bVer.data?.isPublished === true && bVer.data?.contactsHidden === true, 'При верификации анкета B не получила режим «без контактов»');
        }
        const bUpd = await ctx.request('PUT', `/models/${bProfileId}`, {
          token: admin.accessToken,
          body: { isPublished: true, contactsHidden: true, contactTelegram: '@qa_b_hidden', contactWhatsapp: '+79168614508' },
        });
        ctx.expectStatus(bUpd, 200);
        const bSlug = bUpd.data?.slug ?? ctx.state.modelB?.user?.login;

        ctx.setSession(modelB);
        const cabDoc = await ctx.navigate('/model');
        await waitFor(() => cabDoc.querySelector('[data-qa="cabinet-contacts-hidden-banner"]'), { timeoutMs: 15_000, label: 'баннер «без контактов» в кабинете' });
        ctx.assert(cabDoc.body.textContent?.includes('Ваша анкета на сайте, но пока без контактов'), 'Текст баннера в кабинете модели не найден');

        ctx.action('Проверяем публичную анкету B гостем — без контактов');
        ctx.setSession(null);
        const pubDoc = await ctx.navigate(`/models/${bSlug}`);
        await waitFor(() => pubDoc.querySelector('[data-qa="contacts-hidden-notice"]'), { timeoutMs: 15_000, label: 'уведомление о скрытых контактах' });
        const pubLinks = Array.from(pubDoc.querySelectorAll<HTMLAnchorElement>('a[href]')).map((a) => a.href);
        ctx.assert(!pubLinks.some((h) => h.startsWith('https://t.me/') || h.startsWith('https://wa.me/')), 'Ссылки мессенджеров утекли в публичную анкету при contactsHidden=true');

        ctx.action('Открываем контакты через редактор анкеты в админке');
        ctx.setSession(admin);
        const editDoc = await ctx.navigate(`/dashboard/models/${bProfileId}/edit`);
        await waitFor(() => editDoc.querySelector('[data-qa="admin-contacts-hidden-toggle"]'), { timeoutMs: 20_000, label: 'переключатель «без контактов» в редакторе' });
        const toggle = editDoc.querySelector<HTMLInputElement>('[data-qa="admin-contacts-hidden-toggle"]')!;
        ctx.assert(toggle.checked, 'Переключатель «без контактов» должен быть включён');
        await ctx.click(toggle);
        await waitFor(() => !editDoc.querySelector<HTMLInputElement>('[data-qa="admin-contacts-hidden-toggle"]')?.checked, { label: 'снятие галочки «без контактов»' });
        const saveBtn = findButtonByText(editDoc, 'Сохранить')!;
        await waitFor(() => !saveBtn.hasAttribute('disabled'), { label: 'активная кнопка «Сохранить»' });
        await ctx.click(saveBtn);
        await waitFor(async () => {
          const pub = await ctx.request('GET', `/models/${bSlug}`);
          return pub.data?.contactsHidden === false ? pub.data : null;
        }, { timeoutMs: 15_000, label: 'contactsHidden=false после сохранения' });
      } finally {
        await ctx.request('POST', '/settings', { token: admin.accessToken, body: { hideContactsOnVerify: originalHide } });
        await ctx.request('PUT', `/models/${ctx.state.modelBProfileId}`, { token: admin.accessToken, body: { contactsHidden: false } });
      }
    },
  },
  {
    id: 'A-15',
    group: 'admin',
    title: 'Верификация анкеты из очереди админом: цель model_verification_success из сессии админа',
    expected: 'После нажатия «Подтвердить верификацию» анкета становится verified, а в window.ym админа уходит reachGoal model_verification_success с profile_id.',
    actions: [
      'Зарегистрировать новую модель и загрузить верификационные фото и видео',
      'Открыть /dashboard/moderation?tab=verification под админом и выбрать анкету',
      'Нажать «Подтвердить верификацию» и проверить отправку цели model_verification_success в window.ym',
      'Проверить через API, что анкета перешла в статус verified',
    ],
    async run(ctx) {
      ctx.action('Готовим новую анкету с верификационными фото и видео');
      const admin = await ensureAdmin(ctx);
      const login = `qa_ver_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'QaVerPass123', role: 'model', contactMethod: 'max', contactValue: `@ver_${ctx.state.runId}` },
      });
      ctx.expectStatus(reg, 201);
      const token = reg.data.accessToken as string;
      const me = await ctx.request('GET', '/models/me', { token });
      const profileId = me.data.id as string;
      await uploadFixtureMedia(ctx, token, profileId, 'verified');
      await uploadFixtureMedia(ctx, token, profileId, 'verification_video');

      ctx.action('Открываем очередь верификации под админом и выбираем анкету');
      ctx.setSession(admin);
      const doc = await ctx.navigate('/dashboard/moderation?tab=verification');
      const item = await waitFor(
        () => doc.querySelector<HTMLElement>(`[data-qa="verification-queue-item-${profileId}"]`),
        { timeoutMs: 15_000, label: 'анкета в очереди верификации' },
      );
      await ctx.click(item);
      const approveBtn = await waitFor(
        () => doc.querySelector<HTMLButtonElement>('[data-qa="verify-approve"]:not([disabled])'),
        { timeoutMs: 10_000, label: 'активная кнопка «Подтвердить верификацию»' },
      );

      ctx.action('Подтверждаем верификацию и проверяем цель Метрики в сессии админа');
      const win = doc.defaultView as any;
      const ymCalls: unknown[][] = [];
      win.ym = (...args: unknown[]) => { ymCalls.push(args); };
      await ctx.click(approveBtn);
      await waitFor(() => !doc.contains(item), { timeoutMs: 15_000, label: 'анкета исчезла из очереди после верификации' });
      ctx.assert(
        ymCalls.some((c) => c[0] === 111497387 && c[1] === 'reachGoal' && c[2] === 'model_verification_success' && (c[3] as any)?.profile_id === profileId),
        `Не отправлена цель model_verification_success из сессии админа: ${JSON.stringify(ymCalls)}`,
      );

      ctx.action('Проверяем статус анкеты через API');
      const after = await ctx.request('GET', '/models/me', { token });
      ctx.assert(after.data?.verificationStatus === 'verified' && after.data?.isPublished === true, 'Анкета не стала verified и опубликованной после одобрения админом');
    },
  },
];
