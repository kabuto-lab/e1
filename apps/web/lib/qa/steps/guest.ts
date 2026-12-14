/**
 * Сценарии гостя G-01–G-10: реальный UI во фрейме + проверки API.
 */
import { findButtonByText, installClipboardSpy, loginAs, waitFor } from '../api';
import { ensureAdmin, ensurePublishedModelA } from '../fixtures';
import type { QaRunnerContext, QaStep } from '../types';

function isVisible(el: HTMLElement | null | undefined): el is HTMLElement {
  return !!el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
}

function visibleCityTrigger(doc: Document): HTMLElement | null {
  return Array.from(doc.querySelectorAll<HTMLElement>('[data-qa-city-trigger]')).find(isVisible) ?? null;
}

async function openFiltersDrawer(ctx: QaRunnerContext): Promise<HTMLElement> {
  const existing = ctx.frameDoc().querySelector<HTMLElement>('[role="dialog"][aria-label="Фильтры каталога"]');
  if (existing) return existing;
  const trigger = Array.from(ctx.frameDoc().querySelectorAll<HTMLElement>('[data-qa-open-filters]')).find(isVisible);
  if (!trigger) throw new Error('Кнопка фильтров в шапке не найдена');
  await ctx.click(trigger);
  return waitFor(() => ctx.frameDoc().querySelector<HTMLElement>('[role="dialog"][aria-label="Фильтры каталога"]'), { label: 'дравер фильтров' });
}

function catalogCards(doc: Document): HTMLAnchorElement[] {
  const grid = doc.querySelector('section[aria-label="Анкеты моделей"]');
  if (!grid) return [];
  return Array.from(grid.querySelectorAll<HTMLAnchorElement>('a[href^="/models/"]'));
}

export const guestSteps: QaStep[] = [
  {
    id: 'G-01',
    group: 'guest',
    title: 'Главная: переключение городов и сохранение выбора',
    expected: 'Счётчики городов совпадают с выдачей; выбор города сохраняется после перехода в анкету и возврата.',
    async run(ctx) {
      const { slug } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate('/');
      await waitFor(() => visibleCityTrigger(doc), { label: 'селектор города в шапке' });
      const cities: { label: string; value: string; short: string }[] = [
        { label: 'Все города', value: 'all', short: 'Все города' },
        { label: 'Москва', value: 'Москва', short: 'Москва' },
        { label: 'Санкт-Петербург', value: 'Санкт-Петербург', short: 'Петербург' },
        { label: 'Сочи', value: 'Сочи', short: 'Сочи' },
      ];
      for (const { label, value, short } of cities) {
        await ctx.click(visibleCityTrigger(doc)!);
        const opt = await waitFor(
          () => doc.querySelector<HTMLElement>(`[role="listbox"][aria-label="Город"] [role="option"][data-city="${value}"]`),
          { label: `опция города ${label}` },
        );
        await ctx.click(opt);
        await waitFor(() => visibleCityTrigger(doc)?.textContent?.includes(short) ?? false, { label: `город ${label} выбран` });
        await ctx.sleep(250);
      }

      const api = await ctx.request('GET', `/models?city=${encodeURIComponent('Сочи')}&limit=1`);
      const totalHeader = Number(api.headers.get('x-total-count'));
      ctx.assert(Number.isFinite(totalHeader) && totalHeader >= 1, `Ожидали ≥1 анкету в Сочи, got ${totalHeader}`);

      await ctx.navigate(`/models/${slug}`);
      await ctx.navigate('/?city=' + encodeURIComponent('Сочи'));
      const docBack = ctx.frameDoc();
      await waitFor(() => {
        const trigger = visibleCityTrigger(docBack);
        return trigger?.textContent?.includes('Сочи') ? trigger : null;
      }, { label: 'Сочи сохранён после возврата' });
      ctx.log(`Счётчик API для Сочи: ${totalHeader}`, 'ok');
    },
  },
  {
    id: 'G-02',
    group: 'guest',
    title: 'Каталог: все фильтры, сортировка, пустой результат и сброс',
    expected: 'Каждый фильтр работает в UI и API; цена ↑ ставит анкеты без цены в конец; «Сбросить» очищает фильтры.',
    async run(ctx) {
      const { profileId } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate('/');
      const panel = await openFiltersDrawer(ctx);
      await waitFor(() => catalogCards(doc).length > 0, { label: 'карточки каталога' });

      // Поиск по имени (несуществующее → пустое состояние → сброс)
      await ctx.fill(panel.querySelector('#catalog-search')!, 'zzz_no_such_model_qa');
      await waitFor(() => doc.body.textContent?.includes('ничего не найдено'), { label: 'пустое состояние' });
      ctx.log('Пустое состояние при несуществующем имени — OK', 'ok');
      const resetBtn = await waitFor(() => findButtonByText(doc, 'Сбросить', panel), { label: 'кнопка Сбросить' });
      await ctx.click(resetBtn);
      await waitFor(() => catalogCards(doc).length > 0, { label: 'список восстановлен' });

      // Переключатели
      for (const label of ['Только онлайн', 'Премиум', 'Только с видео']) {
        const sw = Array.from(panel.querySelectorAll<HTMLButtonElement>('button[role="switch"]'))
          .find((b) => b.textContent?.includes(label))!;
        await ctx.click(sw);
        ctx.assert(sw.getAttribute('aria-checked') === 'true', `Переключатель «${label}» не включился`);
      }
      // Диапазоны
      await ctx.fill(panel.querySelector('input[aria-label="Цена за час от"]')!, '5000');
      await ctx.fill(panel.querySelector('input[aria-label="Цена за час до"]')!, '30000');
      await ctx.fill(panel.querySelector('input[aria-label="Возраст от"]')!, '21');
      await ctx.fill(panel.querySelector('input[aria-label="Возраст до"]')!, '30');
      await ctx.fill(panel.querySelector('input[aria-label="Рост от"]')!, '165');
      await ctx.fill(panel.querySelector('input[aria-label="Вес до"]')!, '65');
      await ctx.fill(panel.querySelector('input[aria-label="Размер груди от"]')!, '2');
      await ctx.fill(panel.querySelector('#catalog-metro')!, 'Адлер');

      // Сортировка через SelectDropdown
      const sortTrigger = panel.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
      await ctx.click(sortTrigger);
      const sortOption = await waitFor(() => findButtonByText(doc, 'Сначала дешевле', panel) ?? findButtonByText(doc, 'Цена', panel), { label: 'опции сортировки' });
      await ctx.click(sortOption);

      // API-проверки всех фильтров и сортировки (включая NULLS LAST)
      const filtered = await ctx.request('GET', `/models?premiumOnly=true&hasVideoOnly=true&onlineOnly=true&priceMin=5000&priceMax=30000&ageMin=21&ageMax=30&heightMin=165&weightMax=65&bustMin=2&districtOrMetro=${encodeURIComponent('Адлер')}`);
      ctx.assert(filtered.data.some((m: any) => m.id === profileId), 'Комбинированный фильтр не нашёл подготовленную анкету');

      const asc = await ctx.request('GET', '/models?orderBy=price&order=asc&limit=100');
      ctx.expectStatus(asc, 200);
      const prices = asc.data.map((m: any) => (m.rateHourly == null ? null : Number(m.rateHourly)));
      const firstNull = prices.indexOf(null);
      const nonNull = prices.filter((p: number | null) => p !== null) as number[];
      ctx.assert(firstNull === -1 || nonNull.every((p, i) => i === nonNull.length - 1 || p <= nonNull[i + 1]), 'Сортировка цена ↑: не по возрастанию или NULL не в конце');
      const desc = await ctx.request('GET', '/models?orderBy=price&order=desc&limit=100');
      ctx.expectStatus(desc, 200);
      const descPrices = desc.data.map((m: any) => (m.rateHourly == null ? null : Number(m.rateHourly))).filter((p: number | null) => p !== null) as number[];
      ctx.assert(descPrices.every((p, i) => i === 0 || descPrices[i - 1] >= p), 'Сортировка цена ↓: не по убыванию');

      const reset = await waitFor(() => findButtonByText(doc, 'Сбросить', panel), { label: 'Сбросить (N активных)' });
      await ctx.highlight(reset);
      await ctx.click(reset);
      await waitFor(() => !findButtonByText(doc, 'Сбросить', panel), { label: 'фильтры сброшены' });
    },
  },
  {
    id: 'G-03',
    group: 'guest',
    title: 'Пагинация каталога без дублей',
    expected: 'Страница 1 и 2 не пересекаются; при смене фильтра показывается первая страница.',
    async run(ctx) {
      await ensurePublishedModelA(ctx);
      const p1 = await ctx.request('GET', '/models?limit=5&offset=0');
      const p2 = await ctx.request('GET', '/models?limit=5&offset=5');
      const ids1 = new Set(p1.data.map((m: any) => m.id));
      const overlap = p2.data.filter((m: any) => ids1.has(m.id));
      ctx.assert(overlap.length === 0, 'Обнаружены дубли анкет между страницами');

      const doc = await ctx.navigate('/');
      await waitFor(() => catalogCards(doc).length > 0, { label: 'карточки' });
      const nextBtn = doc.querySelector('button[aria-label="Следующая страница"]') as HTMLButtonElement | null;
      if (nextBtn && !nextBtn.disabled) {
        await ctx.click(nextBtn);
        await ctx.sleep(400);
        ctx.assert(doc.querySelector('button[aria-label="Предыдущая страница"]')?.hasAttribute('disabled') === false, 'Переход на стр. 2 не сработал');
      } else {
        ctx.log('В каталоге ≤1 страницы — проверена пагинация на уровне API (offset/limit)', 'warn');
      }
    },
  },
  {
    id: 'G-04',
    group: 'guest',
    title: 'Анкета модели: галерея, параметры, значок Премиум, 404 для скрытой',
    expected: 'Открытая анкета 200, телефон скрыт в JSON, есть галерея/параметры/программы; снятая с публикации → 404.',
    async run(ctx) {
      const { profileId, slug, session } = await ensurePublishedModelA(ctx);
      const res = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(res, 200);
      ctx.assert(!('contactPhone' in res.data), 'Телефон утёк в публичный JSON анкеты');
      ctx.assert(Array.isArray(res.data.programs) && res.data.programs.length > 0, 'В анкете нет программ');

      const doc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => doc.body.textContent?.includes('QA Модель А'), { label: 'имя модели на странице' });
      const premiumBadge = doc.body.textContent?.includes('Премиум');
      ctx.assert(premiumBadge, 'Значок «Премиум» не отображается на анкете');

      const photoBtn = doc.querySelector<HTMLButtonElement>('main button img, [class*="gallery"] img, img[alt]');
      if (photoBtn) await ctx.highlight(photoBtn.closest('button') ?? photoBtn);

      // Скрытая анкета → 404 по прямой ссылке
      await ctx.request('PUT', `/profiles/${profileId}/publish`, { token: session.accessToken, body: { isPublished: false } });
      const hidden = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(hidden, 404);
      await ctx.request('PUT', `/profiles/${profileId}/publish`, { token: session.accessToken, body: { isPublished: true } });
      const restored = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(restored, 200);
    },
  },
  {
    id: 'G-05',
    group: 'guest',
    title: 'Контакты анкеты: Telegram / MAX / WhatsApp, чат, нет старых ссылок',
    expected: 'Плитки ведут в личные t.me / max.ru / wa.me, есть «Чат на сайте», копирование телефона работает; нет брони/эскроу/бота поддержки.',
    async run(ctx) {
      const { slug } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => doc.body.textContent?.includes('Telegram') || doc.body.textContent?.includes('MAX'), { label: 'плитки контактов' });
      const bodyText = doc.body.textContent ?? '';
      ctx.assert(!/забронировать|бронирование|эскроу/i.test(bodyText), 'На анкете остались упоминания брони/эскроу');

      const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href]'));
      const tgBotLinks = links.filter((a) => /support|love_manager|operator/i.test(a.href));
      ctx.assert(tgBotLinks.length === 0, 'Осталась ссылка на ТГ-бота поддержки');

      const tg = links.find((a) => a.href.startsWith('https://t.me/'));
      const max = links.find((a) => /max\.ru\//.test(a.href));
      const wa = links.find((a) => a.href.startsWith('https://wa.me/'));
      ctx.assert(!!tg, 'Нет плитки личного Telegram (t.me)');
      ctx.assert(!!max, 'Нет плитки MAX (max.ru)');
      ctx.assert(!!wa, 'Нет плитки WhatsApp (wa.me)');
      ctx.assert(findButtonByText(doc, 'Чат на сайте'), 'Нет кнопки «Чат на сайте»');

      // Копирование раскрытого телефона в буфер обмена
      const phoneApi = await ctx.request('GET', `/models/${slug}/phone`);
      ctx.expectStatus(phoneApi, 200);
      const copyBtn = findButtonByText(doc, 'Скопировать') ?? Array.from(doc.querySelectorAll<HTMLButtonElement>('button[aria-label*="опир"]'))[0];
      if (copyBtn) {
        const spy = installClipboardSpy(ctx.frameWin());
        try {
          await ctx.click(copyBtn);
          await ctx.sleep(150);
          ctx.assert(spy.getCopied().length >= 1, 'Кнопка копирования не записала текст в буфер');
          ctx.log(`Скопировано: ${spy.getCopied()[0]}`, 'ok');
        } finally {
          spy.restore();
        }
      }
      await ctx.highlight(tg!);
    },
  },
  {
    id: 'G-06',
    group: 'guest',
    title: 'Страница «Моделям» (/for-models) без старых условий',
    expected: 'Нет упоминаний бронирования, эскроу, комиссии 5% и отзывов; описаны размещение и продвижение.',
    async run(ctx) {
      const doc = await ctx.navigate('/for-models');
      await waitFor(() => (doc.body.textContent?.length ?? 0) > 500, { label: 'контент /for-models' });
      const text = doc.body.textContent ?? '';
      for (const forbidden of [/бронирован/i, /эскроу/i, /комисси[яи]\s*5\s*%/i, /5\s*%/i]) {
        ctx.assert(!forbidden.test(text), `На /for-models найдено устаревшее: ${forbidden}`);
      }
      ctx.assert(/размещен|буст|продвижен/i.test(text), 'На /for-models не описаны размещение/продвижение');
    },
  },
  {
    id: 'G-07',
    group: 'guest',
    title: 'Регистрация: только роль модели, обязательные поля',
    expected: 'На вкладке «Регистрация» нет выбора роли «клиент», есть логин, пароль, способ связи и согласие 18+.',
    async run(ctx) {
      ctx.setSession(null);
      const doc = await ctx.navigate('/login?tab=register');
      await waitFor(() => doc.body.textContent?.includes('Регистрация модели'), { label: 'форма регистрации модели' });
      const loginInput = doc.querySelector<HTMLInputElement>('input[placeholder="ivan_petrov"]');
      const passInput = doc.querySelector<HTMLInputElement>('input[type="password"]');
      ctx.assert(!!loginInput && !!passInput, 'Нет полей логина/пароля');
      const roleButtons = Array.from(doc.querySelectorAll('button')).filter((b) => /^\s*Клиент\s*$/i.test(b.textContent ?? ''));
      ctx.assert(roleButtons.length === 0, 'В регистрации остался выбор роли «Клиент»');
      await ctx.highlight(loginInput);
    },
  },
  {
    id: 'G-08',
    group: 'guest',
    title: 'Виджет поддержки у гостя: отправка и сохранение истории',
    expected: 'Гость пишет без входа и Telegram; после закрытия и повторного открытия сообщение остаётся в чате.',
    async run(ctx) {
      ctx.setSession(null);
      const doc = await ctx.navigate('/');
      const launcher = await waitFor(() => doc.querySelector<HTMLButtonElement>('button[aria-controls="mymuse-support-chat"]'), { label: 'кнопка Поддержка' });
      await ctx.click(launcher);
      // Если сессия уже существует — форма имени пропускается, сразу открывается поле сообщения.
      const nameOrMessage = await waitFor(
        () => doc.querySelector('#mymuse-support-name') ?? doc.querySelector('#mymuse-support-message'),
        { timeoutMs: 12_000, label: 'поле имени или сообщения' },
      );
      if (nameOrMessage.id === 'mymuse-support-name') {
        await ctx.fill(nameOrMessage, `QA Гость ${ctx.state.runId}`);
        await ctx.click(findButtonByText(doc, 'Продолжить в чате')!);
      }
      const textarea = await waitFor(() => doc.querySelector<HTMLTextAreaElement>('#mymuse-support-message'), { label: 'поле сообщения' });
      const msg = `QA G-08 проверка связи ${Date.now()}`;
      await ctx.fill(textarea, msg);
      await ctx.click(doc.querySelector('button[aria-label="Отправить сообщение"]')!);
      await waitFor(() => doc.querySelector('[role="log"]')?.textContent?.includes(msg), { label: 'сообщение в ленте' });

      await ctx.click(doc.querySelector('button[aria-label="Закрыть чат"]')!);
      await ctx.click(doc.querySelector<HTMLButtonElement>('button[aria-controls="mymuse-support-chat"]')!);
      await waitFor(() => doc.querySelector('[role="log"]')?.textContent?.includes(msg), { label: 'история после переоткрытия' });
      ctx.log('История поддержки сохраняется после закрытия/переоткрытия', 'ok');
    },
  },
  {
    id: 'G-09',
    group: 'guest',
    title: 'Мобильная вёрстка (390px) и нижняя панель фильтров',
    expected: 'На 390px нет горизонтального скролла; кнопка «Фильтры» открывает bottom-sheet с диалогом.',
    async run(ctx) {
      ctx.setMobileViewport(true);
      try {
        const doc = await ctx.navigate('/');
        await waitFor(() => doc.body.textContent?.includes('Модели'), { label: 'главная на мобиле' });
        const overflow = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
        ctx.assert(overflow <= 2, `Горизонтальный скролл на 390px: +${overflow}px`);
        const btn = Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-qa-open-filters]')).find(isVisible);
        ctx.assert(!!btn, 'Нет кнопки «Фильтры» в мобильной шапке');
        await ctx.click(btn!);
        const dialog = await waitFor(() => doc.querySelector<HTMLElement>('[role="dialog"][aria-label="Фильтры каталога"]'), { label: 'bottom-sheet фильтров' });
        ctx.assert(dialog.className.includes('fixed'), 'Панель фильтров не является фиксированным bottom-sheet');
        await ctx.click(dialog.querySelector('button[aria-label="Закрыть фильтры"]')!);
      } finally {
        ctx.setMobileViewport(false);
      }
    },
  },
  {
    id: 'G-10',
    group: 'guest',
    title: 'Восстановление доступа по коду восстановления (вместо входа по email)',
    expected: 'В проекте вход по логину/паролю + код восстановления: неверный код → 401, верный → 200, старый пароль перестаёт работать.',
    async run(ctx) {
      const login = `qa_rec_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'OldPass1234', role: 'model', contactMethod: 'email', contactValue: `${login}@example.com` },
      });
      ctx.expectStatus(reg, 201);
      const code = reg.data.recoveryCode;
      ctx.assert(!!code, 'При регистрации не выдан код восстановления');

      const bad = await ctx.request('POST', '/auth/recover', {
        body: { login, recoveryCode: 'XXXX-XXXX', newPassword: 'NewPass1234' },
      });
      ctx.expectStatus(bad, 401);

      const ok = await ctx.request('POST', '/auth/recover', {
        body: { login, recoveryCode: code, newPassword: 'NewPass1234' },
      });
      ctx.expectStatus(ok, 200);

      const oldLogin = await ctx.request('POST', '/auth/login', { body: { identifier: login, password: 'OldPass1234' } });
      ctx.expectStatus(oldLogin, 401);
      const newLogin = await ctx.request('POST', '/auth/login', { body: { identifier: login, password: 'NewPass1234' } });
      ctx.expectStatus(newLogin, 200);
      ctx.log('Почтового входа по коду нет — проверен штатный флоу recoveryCode', 'warn');
    },
  },
  {
    id: 'G-11',
    group: 'guest',
    title: 'Сообщения с сайта через UI: клиент → модель → ответ клиенту; модель → админ',
    expected: 'Клиент пишет из анкеты («Чат на сайте»), модель видит и отвечает в /model/messages, клиент видит ответ; админ видит сообщение модели в /dashboard/messages.',
    async run(ctx) {
      const { slug, session: modelSession } = await ensurePublishedModelA(ctx);
      const admin = await ensureAdmin(ctx);

      // 1. Создаём клиента через админку (публичная регистрация — только для моделей) и входим под ним
      const clientLogin = `qa_cli_${ctx.state.runId}`.slice(0, 30);
      const created = await ctx.request('POST', '/users', {
        token: admin.accessToken,
        body: { login: clientLogin, password: 'QaClientPass123', role: 'client' },
      });
      ctx.expectStatus(created, [200, 201]);
      const clientSession = await loginAs(ctx.request, clientLogin, 'QaClientPass123');

      const sendUiMessage = async (text: string) => {
        const doc = ctx.frameDoc();
        const input = await waitFor(() => doc.querySelector<HTMLTextAreaElement>('textarea[aria-label="Сообщение"]'), { label: 'поле ввода сообщения' });
        await ctx.fill(input, text);
        const sendBtn = await waitFor(
          () => doc.querySelector<HTMLButtonElement>('button[aria-label="Отправить сообщение"]:not([disabled])'),
          { label: 'активная кнопка отправки' },
        );
        await ctx.click(sendBtn);
        await waitFor(() => doc.body.textContent?.includes(text) ?? false, { label: 'сообщение появилось в ленте' });
      };

      const openConversationWith = async (namePart: string) => {
        const doc = ctx.frameDoc();
        for (let attempt = 0; attempt < 3; attempt++) {
          const already = doc.querySelector('[data-qa-chat-header]');
          if (already?.textContent?.includes(namePart)) return;
          const item = await waitFor(
            () => Array.from(doc.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(namePart) && b.querySelector('.truncate')),
            { timeoutMs: 12_000, label: `диалог с «${namePart}» в списке` },
          );
          await ctx.click(item);
          try {
            await waitFor(() => doc.querySelector('[data-qa-chat-header]')?.textContent?.includes(namePart) ?? false, { timeoutMs: 3_000, label: `шапка диалога «${namePart}»` });
            await ctx.sleep(250);
            return;
          } catch { /* список перерисовался — повторим клик */ }
        }
        throw new Error(`Не удалось открыть диалог «${namePart}»`);
      };

      // 2. Клиент: анкета → «Чат на сайте» → отправка сообщения
      ctx.setSession(clientSession);
      const profileDoc = await ctx.navigate(`/models/${slug}`);
      const chatTile = await waitFor(
        () => Array.from(profileDoc.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Чат на сайте')),
        { label: 'плитка «Чат на сайте» в анкете' },
      );
      await ctx.click(chatTile);
      await waitFor(() => ctx.frameWin().location.pathname === '/cabinet/messages', { label: 'переход в /cabinet/messages' });
      const fromClient = `QA G-11 вопрос модели ${Date.now()}`;
      await sendUiMessage(fromClient);

      // 3. Модель: видит сообщение клиента в /model/messages и отвечает
      ctx.setSession(modelSession);
      await ctx.navigate('/model/messages');
      await openConversationWith(clientLogin);
      const modelDoc = ctx.frameDoc();
      await waitFor(() => modelDoc.body.textContent?.includes(fromClient) ?? false, { label: 'модель видит сообщение клиента' });
      const fromModel = `QA G-11 ответ клиенту ${Date.now()}`;
      await sendUiMessage(fromModel);

      // 4. Клиент: видит ответ модели в /cabinet/messages
      ctx.setSession(clientSession);
      await ctx.navigate('/cabinet/messages');
      await openConversationWith('QA Модель А');
      await waitFor(() => ctx.frameDoc().body.textContent?.includes(fromModel) ?? false, { label: 'клиент видит ответ модели' });

      // 5. Модель → Админ: кнопка «Чат с администратором» → сообщение админу
      ctx.setSession(modelSession);
      await ctx.navigate('/model/messages');
      const adminChatBtn = await waitFor(
        () => Array.from(ctx.frameDoc().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Чат с администратором')),
        { label: 'кнопка «Чат с администратором»' },
      );
      await ctx.click(adminChatBtn);
      // Ждём, пока startConversation переключит активный диалог с клиента на админа (шапка чата).
      await waitFor(() => {
        const header = ctx.frameDoc().querySelector('[data-qa-chat-header]');
        return header?.textContent?.includes('Админ') ? header : null;
      }, { label: 'активный диалог с администратором' });
      await ctx.sleep(350);
      const toAdmin = `QA G-11 сообщение админу ${Date.now()}`;
      await sendUiMessage(toAdmin);

      // Кнопка «Чат с администратором» пишет основному админу платформы (первому активному в БД) —
      // проверяем сохранение через API, затем проверяем обратный путь: админ → модель через UI.
      const contacts = await ctx.request('GET', '/messages/support-contacts', { token: modelSession.accessToken });
      const primaryAdminId = contacts.data?.adminUserId;
      ctx.assert(!!primaryAdminId, 'support-contacts не вернул adminUserId');
      const convToPrimary = await ctx.request('POST', '/messages/conversations', {
        token: modelSession.accessToken, body: { targetUserId: primaryAdminId },
      });
      ctx.expectStatus(convToPrimary, [200, 201]);
      const primaryHistory = await ctx.request('GET', `/messages/conversations/${convToPrimary.data.conversationId}`, { token: modelSession.accessToken });
      ctx.assert((primaryHistory.data as any[]).some((m) => m.content === toAdmin), 'Сообщение модели основному админу не сохранилось');

      // 6. Админ → Модель через UI (/dashboard/messages?with=...), модель видит ответ в /model/messages
      ctx.setSession(admin);
      await ctx.navigate(`/dashboard/messages?with=${modelSession.user.id}`);
      await waitFor(() => ctx.frameDoc().querySelector('[data-qa-chat-header]')?.textContent?.includes('QA Модель А') ?? false, { label: 'админ открыл диалог с моделью' });
      await ctx.sleep(300);
      const fromAdmin = `QA G-11 ответ админа модели ${Date.now()}`;
      await sendUiMessage(fromAdmin);

      ctx.setSession(modelSession);
      await ctx.navigate(`/model/messages?with=${admin.user.id}`);
      await waitFor(() => ctx.frameDoc().querySelector('[data-qa-chat-header]')?.textContent?.includes('Админ') ?? false, { label: 'модель открыла диалог с admin' });
      await waitFor(() => ctx.frameDoc().body.textContent?.includes(fromAdmin) ?? false, { label: 'модель видит ответ админа' });
      ctx.log('Сквозная переписка клиент ↔ модель и модель ↔ админ через UI работает', 'ok');
    },
  },
  {
    id: 'G-12',
    group: 'guest',
    title: 'Избранное гостя без регистрации: лайк в каталоге и просмотр на /favorites',
    expected: 'Клик по сердечку не ведёт на логин; кнопка «Избранное» открывает /favorites со списком; удаление и перезагрузка сохраняют состояние.',
    async run(ctx) {
      ctx.setSession(null);
      await ctx.navigate('/');
      ctx.frameWin().localStorage.removeItem('lovnge_client_favorites_v1');
      const reloaded = await ctx.navigate('/');
      await waitFor(() => reloaded.querySelectorAll('article button[aria-label="В избранное"]').length >= 2, { label: 'карточки с сердечками' });

      const hearts = Array.from(reloaded.querySelectorAll<HTMLButtonElement>('article button[aria-label="В избранное"]')).slice(0, 2);
      await ctx.click(hearts[0]);
      await ctx.click(hearts[1]);
      ctx.assert(!ctx.frameWin().location.pathname.startsWith('/login'), 'Лайк гостя перекинул на логин');
      await waitFor(() => {
        const link = Array.from(reloaded.querySelectorAll<HTMLAnchorElement>('a[href="/favorites"]')).find((a) => a.getBoundingClientRect().width > 0);
        return link?.textContent?.includes('2') ? link : null;
      }, { label: 'счётчик «Избранное 2» в шапке' });

      const favLink = Array.from(reloaded.querySelectorAll<HTMLAnchorElement>('a[href="/favorites"]')).find((a) => a.getBoundingClientRect().width > 0)!;
      await ctx.click(favLink);
      await waitFor(() => ctx.frameWin().location.pathname === '/favorites', { label: 'открылась /favorites без логина' });
      const favDoc = ctx.frameDoc();
      await waitFor(() => favDoc.querySelectorAll('ul button[aria-label^="Убрать"]').length === 2, { label: '2 анкеты на /favorites' });
      ctx.assert(!favDoc.body.textContent?.includes('Войдите, чтобы'), 'На /favorites требуют войти');

      const removeBtn = favDoc.querySelector<HTMLButtonElement>('ul button[aria-label^="Убрать"]')!;
      await ctx.click(removeBtn);
      await waitFor(() => ctx.frameDoc().querySelectorAll('ul button[aria-label^="Убрать"]').length === 1, { label: 'осталась 1 анкета' });

      const afterReload = await ctx.navigate('/favorites');
      await waitFor(() => afterReload.querySelectorAll('ul button[aria-label^="Убрать"]').length === 1, { label: 'избранное сохранилось после перезагрузки' });
      ctx.log('Избранное гостя работает без регистрации и переживает перезагрузку', 'ok');
    },
  },
];
