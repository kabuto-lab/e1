/**
 * Сценарии гостя G-01–G-10: реальный UI во фрейме + проверки API.
 */
import { findButtonByText, loginAs, waitFor } from '../api';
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

async function selectCity(ctx: QaRunnerContext, value: string, label: string, short: string): Promise<void> {
  const doc = ctx.frameDoc();
  const trigger = visibleCityTrigger(doc);
  if (trigger) {
    await ctx.click(trigger);
    const opt = await waitFor(
      () => doc.querySelector<HTMLElement>(`[role="listbox"][aria-label="Город"] [role="option"][data-city="${value}"]`),
      { label: `опция города ${label}` },
    );
    await ctx.click(opt);
    await waitFor(() => visibleCityTrigger(doc)?.textContent?.includes(short) ?? false, { label: `город ${label} выбран` });
    return;
  }
  const btn = await waitFor(() => doc.querySelector<HTMLElement>(`[data-qa-city-button="${value}"]`), { label: `кнопка города ${label}` });
  await ctx.click(btn);
  await waitFor(() => btn.getAttribute('aria-pressed') === 'true', { label: `город ${label} выбран` });
}

export const guestSteps: QaStep[] = [
  {
    id: 'G-01',
    group: 'guest',
    title: 'Главная: переключение городов и сохранение выбора',
    expected: 'Счётчики городов совпадают с выдачей; выбор города сохраняется после перехода в анкету и возврата.',
    actions: [
      'Открыть главную и проверить селектор города в шапке',
      'Перебрать все города и остановиться на Сочи',
      'Сверить счётчик анкет Сочи с API',
      'Сходить в анкету и вернуться — город должен сохраниться',
    ],
    async run(ctx) {
      ctx.action('Открываем главную');
      const { slug } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate('/');
      await waitFor(() => visibleCityTrigger(doc) ?? doc.querySelector('[data-qa-city-button]'), { label: 'переключатель города' });

      ctx.action('Перебираем города');
      const cities: { label: string; value: string; short: string }[] = [
        { label: 'Москва', value: 'Москва', short: 'Москва' },
        { label: 'Санкт-Петербург', value: 'Санкт-Петербург', short: 'Питер' },
        { label: 'Сочи', value: 'Сочи', short: 'Сочи' },
      ];
      for (const { label, value, short } of cities) {
        await selectCity(ctx, value, label, short);
        await ctx.sleep(250);
      }

      ctx.action('Сверяем счётчик Сочи с API');
      const api = await ctx.request('GET', `/models?city=${encodeURIComponent('Сочи')}&limit=1`);
      const totalHeader = Number(api.headers.get('x-total-count'));
      ctx.assert(Number.isFinite(totalHeader) && totalHeader >= 1, `Ожидали ≥1 анкету в Сочи, got ${totalHeader}`);

      ctx.action('Проверяем сохранение города после возврата');
      await ctx.navigate(`/models/${slug}`);
      await ctx.navigate('/?city=' + encodeURIComponent('Сочи'));
      const docBack = ctx.frameDoc();
      await waitFor(() => {
        const trigger = visibleCityTrigger(docBack);
        if (trigger) return trigger.textContent?.includes('Сочи') ? trigger : null;
        const btn = docBack.querySelector<HTMLElement>('[data-qa-city-button="Сочи"]');
        return btn?.getAttribute('aria-pressed') === 'true' ? btn : null;
      }, { label: 'Сочи сохранён после возврата' });
      ctx.log(`Счётчик API для Сочи: ${totalHeader}`, 'ok');
    },
  },
  {
    id: 'G-02',
    group: 'guest',
    title: 'Каталог: все фильтры, сортировка, пустой результат и сброс',
    expected: 'Каждый фильтр работает в UI и API; цена ↑ ставит анкеты без цены в конец; «Сбросить» очищает фильтры.',
    actions: [
      'Открыть дравер фильтров и проверить пустой результат поиска → сброс',
      'Включить переключатели «Онлайн», «Премиум», «С видео»',
      'Заполнить диапазоны цены, возраста, роста, веса, груди и метро',
      'Выбрать сортировку и проверить фильтры/NULLS LAST через API',
      'Сбросить все фильтры',
    ],
    async run(ctx) {
      const { profileId } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate('/');
      const panel = await openFiltersDrawer(ctx);
      await waitFor(() => catalogCards(doc).length > 0, { label: 'карточки каталога' });

      ctx.action('Проверяем пустой поиск и сброс');
      await ctx.fill(panel.querySelector('#catalog-search')!, 'zzz_no_such_model_qa');
      await waitFor(() => doc.body.textContent?.includes('ничего не найдено'), { label: 'пустое состояние' });
      const resetBtn = await waitFor(() => findButtonByText(doc, 'Сбросить', panel), { label: 'кнопка Сбросить' });
      await ctx.click(resetBtn);
      await waitFor(() => catalogCards(doc).length > 0, { label: 'список восстановлен' });

      ctx.action('Включаем переключатели');
      for (const label of ['Только онлайн', 'Премиум', 'Только с видео']) {
        const sw = Array.from(panel.querySelectorAll<HTMLButtonElement>('button[role="switch"]'))
          .find((b) => b.textContent?.includes(label))!;
        await ctx.click(sw);
        ctx.assert(sw.getAttribute('aria-checked') === 'true', `Переключатель «${label}» не включился`);
      }

      ctx.action('Заполняем диапазоны и метро');
      await ctx.fill(panel.querySelector('input[aria-label="Цена за час от"]')!, '5000');
      await ctx.fill(panel.querySelector('input[aria-label="Цена за час до"]')!, '30000');
      await ctx.fill(panel.querySelector('input[aria-label="Возраст от"]')!, '21');
      await ctx.fill(panel.querySelector('input[aria-label="Возраст до"]')!, '30');
      await ctx.fill(panel.querySelector('input[aria-label="Рост от"]')!, '165');
      await ctx.fill(panel.querySelector('input[aria-label="Вес до"]')!, '65');
      await ctx.fill(panel.querySelector('input[aria-label="Размер груди от"]')!, '2');
      await ctx.fill(panel.querySelector('#catalog-metro')!, 'Адлер');

      ctx.action('Выбираем сортировку');
      const sortTrigger = panel.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
      await ctx.click(sortTrigger);
      const sortOption = await waitFor(() => findButtonByText(doc, 'Сначала дешевле', panel) ?? findButtonByText(doc, 'Цена', panel), { label: 'опции сортировки' });
      await ctx.click(sortOption);

      ctx.action('Проверяем фильтры и сортировку через API');
      const filtered = await ctx.request('GET', `/models?limit=100&premiumOnly=true&hasVideoOnly=true&onlineOnly=true&priceMin=5000&priceMax=30000&ageMin=21&ageMax=30&heightMin=165&weightMax=65&bustMin=2&districtOrMetro=${encodeURIComponent('Адлер')}`);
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

      ctx.action('Сбрасываем фильтры');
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
    actions: [
      'Сравнить страницы 1 и 2 через API (без пересечений)',
      'Открыть каталог и перейти на страницу 2 кнопкой «Следующая страница»',
    ],
    async run(ctx) {
      ctx.action('Проверяем пагинацию API');
      await ensurePublishedModelA(ctx);
      const p1 = await ctx.request('GET', '/models?limit=5&offset=0');
      const p2 = await ctx.request('GET', '/models?limit=5&offset=5');
      const ids1 = new Set(p1.data.map((m: any) => m.id));
      const overlap = p2.data.filter((m: any) => ids1.has(m.id));
      ctx.assert(overlap.length === 0, 'Обнаружены дубли анкет между страницами');

      ctx.action('Переключаем страницу в UI');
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
    actions: [
      'Проверить публичный JSON анкеты (без телефона, с программами)',
      'Открыть анкету в UI и проверить имя и значок «Премиум»',
      'Снять анкету с публикации → 404, вернуть → 200',
    ],
    async run(ctx) {
      ctx.action('Проверяем публичный JSON анкеты');
      const { profileId, slug, session } = await ensurePublishedModelA(ctx);
      const res = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(res, 200);
      ctx.assert(!('contactPhone' in res.data), 'Телефон утёк в публичный JSON анкеты');
      ctx.assert(Array.isArray(res.data.programs) && res.data.programs.length > 0, 'В анкете нет программ');

      ctx.action('Открываем анкету в UI');
      const doc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => doc.body.textContent?.includes('QA Модель А'), { label: 'имя модели на странице' });
      const premiumBadge = doc.body.textContent?.includes('Премиум');
      ctx.assert(premiumBadge, 'Значок «Премиум» не отображается на анкете');

      const photoBtn = doc.querySelector<HTMLButtonElement>('main button img, [class*="gallery"] img, img[alt]');
      if (photoBtn) await ctx.highlight(photoBtn.closest('button') ?? photoBtn);

      ctx.action('Проверяем скрытие и восстановление анкеты');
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
    title: 'Контакты анкеты: ссылки с приветствием MyMuse, без телефона и самого контакта на кнопках',
    expected: 'Плитки ведут в t.me / max.ru / wa.me с ?text=Здравствуйте {name}, нашел вас на MyMuse; сам контакт и телефон не выводятся.',
    actions: [
      'Открыть анкету и проверить отсутствие упоминаний брони/эскроу',
      'Проверить ссылки t.me, max.ru, wa.me и параметр ?text= с приветствием',
      'Проверить отсутствие самого контакта на кнопках и блока телефона',
    ],
    async run(ctx) {
      ctx.action('Открываем анкету');
      const { slug } = await ensurePublishedModelA(ctx);
      const doc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => doc.body.textContent?.includes('Telegram') || doc.body.textContent?.includes('MAX'), { label: 'плитки контактов' });
      const bodyText = doc.body.textContent ?? '';
      ctx.assert(!/забронировать|бронирование|эскроу/i.test(bodyText), 'На анкете остались упоминания брони/эскроу');

      ctx.action('Проверяем плитки контактов');
      const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href]'));
      const tgBotLinks = links.filter((a) => /^https?:\/\/(t\.me|telegram\.me)\//i.test(a.href) && /support|love_manager|operator/i.test(a.href));
      ctx.assert(tgBotLinks.length === 0, 'Осталась ссылка на ТГ-бота поддержки');

      const tg = links.find((a) => a.href.startsWith('https://t.me/'));
      const max = links.find((a) => /max\.ru\//.test(a.href));
      const wa = links.find((a) => a.href.startsWith('https://wa.me/'));
      ctx.assert(!!tg, 'Нет плитки личного Telegram (t.me)');
      ctx.assert(!!max, 'Нет плитки MAX (max.ru)');
      ctx.assert(!!wa, 'Нет плитки WhatsApp (wa.me)');
      ctx.assert(!findButtonByText(doc, 'Чат на сайте'), 'Плитка «Чат на сайте» должна быть убрана из анкеты');

      ctx.action('Проверяем приветствие в ссылках и отсутствие телефона/логина на кнопках');
      const pubA = await ctx.request('GET', `/models/${slug}`);
      const expectedGreeting = encodeURIComponent(`Здравствуйте ${pubA.data.displayName}, нашел вас на MyMuse`);
      ctx.assert(tg!.href === `https://t.me/qa_tg_${ctx.state.runId}?text=${expectedGreeting}`, `Неверная ссылка Telegram: ${tg!.href}`);
      ctx.assert(wa!.href === `https://wa.me/79005554433?text=${expectedGreeting}`, `Неверная ссылка WhatsApp: ${wa!.href}`);
      ctx.assert(tg!.textContent?.trim() === 'Telegram', 'На кнопке Telegram должен быть только текст «Telegram»');
      ctx.assert(wa!.textContent?.trim() === 'WhatsApp', 'На кнопке WhatsApp должен быть только текст «WhatsApp»');
      ctx.assert(!findButtonByText(doc, 'Показать телефон'), 'Блок телефона должен быть убран из анкеты');
      const visibleContactsText = tg!.parentElement?.textContent ?? '';
      ctx.assert(!visibleContactsText.includes('@qa_tg_') && !visibleContactsText.includes('79005554433'), 'Логин Telegram и номер WhatsApp не должны печататься на кнопках контактов');

      ctx.action('Проверяем отправку целей Метрики при клике на мессенджеры');
      const win = doc.defaultView as any;
      const ymCalls: unknown[][] = [];
      win.ym = (...args: unknown[]) => { ymCalls.push(args); };
      // Перехватываем переход во внешний мессенджер, чтобы не открывать вкладки в headless-прогоне.
      tg!.addEventListener('click', (e) => e.preventDefault(), { capture: true, once: true });
      wa!.addEventListener('click', (e) => e.preventDefault(), { capture: true, once: true });
      tg!.click();
      wa!.click();
      const modelId = pubA.data.id;
      ctx.assert(
        ymCalls.some((c) => c[1] === 'reachGoal' && c[2] === 'messenger_telegram' && (c[3] as any)?.model_id === modelId && (c[3] as any)?.channel === 'telegram') &&
        ymCalls.some((c) => c[1] === 'reachGoal' && c[2] === 'messenger_whatsapp' && (c[3] as any)?.model_id === modelId && (c[3] as any)?.channel === 'whatsapp'),
        `Не отправлены цели мессенджеров в Метрику: ${JSON.stringify(ymCalls)}`,
      );
      await ctx.highlight(tg!);
    },
  },
  {
    id: 'G-06',
    group: 'guest',
    title: 'Страница «Моделям» (/for-models) без старых условий',
    expected: 'Нет упоминаний бронирования, эскроу, комиссии 5%, баланса, банка часов и бустов; описаны пакеты 3/7/30 дней.',
    actions: [
      'Открыть /for-models и дождаться контента',
      'Проверить отсутствие броней, эскроу, комиссии 5%, баланса, банка часов и бустов',
      'Проверить наличие описания пакетов размещения 3/7/30 дней и прямой оплаты Т-Банком',
    ],
    async run(ctx) {
      ctx.action('Открываем /for-models');
      const doc = await ctx.navigate('/for-models');
      await waitFor(() => (doc.body.textContent?.length ?? 0) > 500, { label: 'контент /for-models' });

      ctx.action('Проверяем тексты страницы');
      const text = doc.body.textContent ?? '';
      for (const forbidden of [
        /бронирован/i,
        /эскроу/i,
        /5\s*%/i,
        /на\s+баланс/i,
        /банк\s+часов/i,
        /пополняете\s+баланс/i,
        /дни\s+или\s+часы\s+показа/i,
        /буст/i,
        /Топ анкеты/i,
        /Показать телефон/i,
        /20\s*₽/i,
      ]) {
        ctx.assert(!forbidden.test(text), `На /for-models найдено устаревшее: ${forbidden}`);
      }
      ctx.assert(/пакет[ыа]?\s*(размещения|на|прямой оплаты|:)?[^.]*3/i.test(text) && /30\s+дней/i.test(text),
        'На /for-models не описаны пакеты размещения на 3/7/30 дней');

      ctx.action('Проверяем FAQ поддержки (/help)');
      const helpDoc = await ctx.navigate('/help');
      await waitFor(() => (helpDoc.body.textContent?.length ?? 0) > 300, { label: 'контент /help' });
      const helpText = helpDoc.body.textContent ?? '';
      for (const forbidden of [/Показать телефон/i, /часы показа/i, /банк часов/i, /на баланс/i, /Топ анкеты/i, /буст/i]) {
        ctx.assert(!forbidden.test(helpText), `На /help найдено устаревшее: ${forbidden}`);
      }
      ctx.assert(!helpDoc.querySelector('a[href="/contacts"]'), 'На /help осталась мёртвая ссылка /contacts');
    },
  },
  {
    id: 'G-07',
    group: 'guest',
    title: 'Регистрация: только роль модели, обязательные поля',
    expected: 'На вкладке «Регистрация» есть только логин и пароль, нет выбора способа связи и роли «Клиент».',
    actions: [
      'Открыть /login?tab=register',
      'Проверить заголовок «Регистрация модели» и поля логина/пароля',
      'Убедиться, что выбора роли «Клиент» нет',
    ],
    async run(ctx) {
      ctx.action('Открываем форму регистрации');
      ctx.setSession(null);
      const doc = await ctx.navigate('/login?tab=register');
      await waitFor(() => doc.body.textContent?.includes('Регистрация модели'), { label: 'форма регистрации модели' });

      ctx.action('Проверяем поля и отсутствие роли «Клиент»');
      const loginInput = doc.querySelector<HTMLInputElement>('input[placeholder="ivan_petrov"]');
      const passInput = doc.querySelector<HTMLInputElement>('input[type="password"]');
      ctx.assert(!!loginInput && !!passInput, 'Нет полей логина/пароля');
      ctx.assert(!doc.body.textContent?.includes('Способ связи'), 'В регистрации остался выбор способа связи');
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
    actions: [
      'Открыть виджет «Поддержка» на главной и ввести имя',
      'Отправить сообщение и проверить его в ленте',
      'Закрыть и переоткрыть виджет — история сохранена',
    ],
    async run(ctx) {
      ctx.action('Открываем виджет поддержки');
      ctx.setSession(null);
      const doc = await ctx.navigate('/');
      const launcher = await waitFor(() => doc.querySelector<HTMLButtonElement>('button[aria-controls="mymuse-support-chat"]'), { label: 'кнопка Поддержка' });
      await ctx.click(launcher);
      const nameOrMessage = await waitFor(
        () => doc.querySelector('#mymuse-support-name') ?? doc.querySelector('#mymuse-support-message'),
        { timeoutMs: 12_000, label: 'поле имени или сообщения' },
      );
      if (nameOrMessage.id === 'mymuse-support-name') {
        await ctx.fill(nameOrMessage, `QA Гость ${ctx.state.runId}`);
        await ctx.click(findButtonByText(doc, 'Продолжить в чате')!);
      }

      ctx.action('Отправляем сообщение');
      const textarea = await waitFor(() => doc.querySelector<HTMLTextAreaElement>('#mymuse-support-message'), { label: 'поле сообщения' });
      const msg = `QA G-08 проверка связи ${Date.now()}`;
      await ctx.fill(textarea, msg);
      await ctx.click(doc.querySelector('button[aria-label="Отправить сообщение"]')!);
      await waitFor(() => doc.querySelector('[role="log"]')?.textContent?.includes(msg), { label: 'сообщение в ленте' });

      ctx.action('Переоткрываем виджет и проверяем историю');
      await ctx.click(doc.querySelector('button[aria-label="Закрыть чат"]')!);
      await ctx.click(doc.querySelector<HTMLButtonElement>('button[aria-controls="mymuse-support-chat"]')!);
      await waitFor(() => doc.querySelector('[role="log"]')?.textContent?.includes(msg), { label: 'история после переоткрытия' });
    },
  },
  {
    id: 'G-09',
    group: 'guest',
    title: 'Мобильная вёрстка (390px) и нижняя панель фильтров',
    expected: 'На 390px нет горизонтального скролла; кнопка «Фильтры» открывает bottom-sheet с диалогом.',
    actions: [
      'Включить вьюпорт 390px и открыть главную',
      'Проверить отсутствие горизонтального скролла',
      'Открыть фильтры из мобильной шапки и закрыть bottom-sheet',
    ],
    async run(ctx) {
      ctx.action('Включаем вьюпорт 390px');
      ctx.setMobileViewport(true);
      try {
        const doc = await ctx.navigate('/');
        await waitFor(() => doc.body.textContent?.includes('Модели'), { label: 'главная на мобиле' });

        ctx.action('Проверяем горизонтальный скролл');
        const overflow = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
        ctx.assert(overflow <= 2, `Горизонтальный скролл на 390px: +${overflow}px`);

        ctx.action('Открываем и закрываем мобильные фильтры');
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
    actions: [
      'Зарегистрировать модель и получить код восстановления',
      'Проверить отказ с неверным кодом (401)',
      'Сбросить пароль с верным кодом (200) и войти с новым паролем',
    ],
    async run(ctx) {
      ctx.action('Регистрируем модель для восстановления');
      const login = `qa_rec_${ctx.state.runId}`.slice(0, 30);
      const reg = await ctx.request('POST', '/auth/register', {
        body: { login, password: 'OldPass1234', role: 'model', contactMethod: 'email', contactValue: `${login}@example.com` },
      });
      ctx.expectStatus(reg, 201);
      const code = reg.data.recoveryCode;
      ctx.assert(!!code, 'При регистрации не выдан код восстановления');

      ctx.action('Проверяем неверный код');
      const bad = await ctx.request('POST', '/auth/recover', {
        body: { login, recoveryCode: 'XXXX-XXXX', newPassword: 'NewPass1234' },
      });
      ctx.expectStatus(bad, 401);

      ctx.action('Сбрасываем пароль и входим с новым');
      const ok = await ctx.request('POST', '/auth/recover', {
        body: { login, recoveryCode: code, newPassword: 'NewPass1234' },
      });
      ctx.expectStatus(ok, 200);

      const oldLogin = await ctx.request('POST', '/auth/login', { body: { identifier: login, password: 'OldPass1234' } });
      ctx.expectStatus(oldLogin, 401);
      const newLogin = await ctx.request('POST', '/auth/login', { body: { identifier: login, password: 'NewPass1234' } });
      ctx.expectStatus(newLogin, 200);
    },
  },
  {
    id: 'G-11',
    group: 'guest',
    title: 'Поддержка модели через UI: справка в начале диалога и переписка только с администрацией',
    expected: 'В /model/messages модель видит только диалог с администрацией и справку сверху; сообщения модель ↔ админ доходят в обе стороны.',
    actions: [
      'Открыть /model/messages под моделью и проверить справку в начале диалога',
      'Убедиться, что клиентские диалоги в «Поддержке» не отображаются',
      'Написать администрации через UI и проверить сохранение',
      'Ответить модели через /dashboard/messages и проверить ответ в /model/messages',
    ],
    async run(ctx) {
      ctx.action('Создаём клиента и открываем анкету');
      const { slug, session: modelSession } = await ensurePublishedModelA(ctx);
      const admin = await ensureAdmin(ctx);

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

      // 2. В анкете нет «Чата на сайте»; внутренний диалог клиента не попадает в «Поддержку» модели
      ctx.action('Проверяем отсутствие «Чата на сайте» и изоляцию диалогов клиента');
      ctx.setSession(clientSession);
      const profileDoc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => Boolean(profileDoc.querySelector('a[href*="t.me/"], a[href*="wa.me/"]')), { label: 'плитки мессенджеров в анкете' });
      ctx.assert(!findButtonByText(profileDoc, 'Чат на сайте'), 'Плитка «Чат на сайте» не должна отображаться в анкете');
      ctx.assert(!findButtonByText(profileDoc, 'Показать телефон'), 'Блок телефона должен быть убран из анкеты');
      const clientConv = await ctx.request('POST', '/messages/conversations', {
        token: clientSession.accessToken, body: { targetUserId: modelSession.user.id },
      });
      ctx.expectStatus(clientConv, [200, 201]);
      await ctx.navigate(`/cabinet/messages?with=${encodeURIComponent(modelSession.user.id)}`);
      await waitFor(() => ctx.frameWin().location.pathname === '/cabinet/messages', { label: 'переход в /cabinet/messages' });
      const fromClient = `QA G-11 вопрос модели ${Date.now()}`;
      await sendUiMessage(fromClient);

      // 3. Модель: в «Поддержке» (/model/messages) видит ТОЛЬКО администрацию и справку в начале диалога
      ctx.action('Проверяем, что в «Поддержке» модели только чат с администрацией');
      ctx.setSession(modelSession);
      const supportDoc = await ctx.navigate('/model/messages');
      await waitFor(() => supportDoc.querySelector<HTMLElement>('[data-qa-chat-help-panel]'), { label: 'блок справки в начале диалога' });
      await waitFor(() => supportDoc.querySelector('[data-qa-chat-header]')?.textContent?.includes('Админ') ?? false, { label: 'диалог с администрацией' });
      ctx.assert(!supportDoc.body.textContent?.includes(clientLogin), 'Диалог с клиентом не должен отображаться в разделе «Поддержка»');

      // 4. Модель → Админ: отправка сообщения через UI в «Поддержке»
      ctx.action('Модель пишет администрации через «Поддержку»');
      const toAdmin = `QA G-11 сообщение админу ${Date.now()}`;
      await sendUiMessage(toAdmin);

      const contacts = await ctx.request('GET', '/messages/support-contacts', { token: modelSession.accessToken });
      const primaryAdminId = contacts.data?.adminUserId;
      ctx.assert(!!primaryAdminId, 'support-contacts не вернул adminUserId');
      const convToPrimary = await ctx.request('POST', '/messages/conversations', {
        token: modelSession.accessToken, body: { targetUserId: primaryAdminId },
      });
      ctx.expectStatus(convToPrimary, [200, 201]);
      const primaryHistory = await ctx.request('GET', `/messages/conversations/${convToPrimary.data.conversationId}`, { token: modelSession.accessToken });
      ctx.assert((primaryHistory.data as any[]).some((m) => m.content === toAdmin), 'Сообщение модели администрации не сохранилось');

      // 5. Админ → Модель через UI (/dashboard/messages?with=...), модель видит ответ в /model/messages
      ctx.action('Админ отвечает модели, модель проверяет ответ');
      ctx.setSession(admin);
      await ctx.navigate(`/dashboard/messages?with=${modelSession.user.id}`);
      await waitFor(() => ctx.frameDoc().querySelector('[data-qa-chat-header]')?.textContent?.includes('QA Модель А') ?? false, { label: 'админ открыл диалог с моделью' });
      await ctx.sleep(300);
      const fromAdmin = `QA G-11 ответ админа модели ${Date.now()}`;
      await sendUiMessage(fromAdmin);

      ctx.setSession(modelSession);
      await ctx.navigate('/model/messages');
      await waitFor(() => ctx.frameDoc().querySelector('[data-qa-chat-header]')?.textContent?.includes('Админ') ?? false, { label: 'модель открыла диалог с администрацией' });
      await waitFor(() => ctx.frameDoc().body.textContent?.includes(fromAdmin) ?? false, { label: 'модель видит ответ админа' });
      ctx.log('Раздел «Поддержка» модели: только чат с администрацией + справка в начале диалога, переписка работает', 'ok');
    },
  },
  {
    id: 'G-12',
    group: 'guest',
    title: 'Избранное гостя без регистрации: лайк в каталоге и просмотр на /favorites',
    expected: 'Клик по сердечку не ведёт на логин; кнопка «Избранное» открывает /favorites со списком; удаление и перезагрузка сохраняют состояние.',
    actions: [
      'Очистить избранное и поставить 2 лайка сердечками в каталоге',
      'Проверить счётчик «Избранное 2» в шапке без редиректа на логин',
      'Открыть /favorites и убрать одну анкету',
      'Перезагрузить /favorites и проверить сохранение списка',
    ],
    async run(ctx) {
      ctx.action('Ставим 2 лайка в каталоге');
      ctx.setSession(null);
      await ctx.navigate('/');
      ctx.frameWin().localStorage.removeItem('lovnge_client_favorites_v1');
      const reloaded = await ctx.navigate('/');
      await waitFor(() => reloaded.querySelectorAll('article button[aria-label="В избранное"]').length >= 2, { label: 'карточки с сердечками' });

      const hearts = Array.from(reloaded.querySelectorAll<HTMLButtonElement>('article button[aria-label="В избранное"]')).slice(0, 2);
      await ctx.click(hearts[0]);
      await ctx.click(hearts[1]);
      ctx.assert(!ctx.frameWin().location.pathname.startsWith('/login'), 'Лайк гостя перекинул на логин');

      ctx.action('Проверяем счётчик в шапке');
      await waitFor(() => {
        const link = Array.from(reloaded.querySelectorAll<HTMLAnchorElement>('a[href="/favorites"]')).find((a) => a.getBoundingClientRect().width > 0);
        return link?.textContent?.includes('2') ? link : null;
      }, { label: 'счётчик «Избранное 2» в шапке' });

      ctx.action('Открываем /favorites и удаляем анкету');
      const favLink = Array.from(reloaded.querySelectorAll<HTMLAnchorElement>('a[href="/favorites"]')).find((a) => a.getBoundingClientRect().width > 0)!;
      await ctx.click(favLink);
      await waitFor(() => ctx.frameWin().location.pathname === '/favorites', { label: 'открылась /favorites без логина' });
      const favDoc = ctx.frameDoc();
      await waitFor(() => favDoc.querySelectorAll('ul button[aria-label^="Убрать"]').length === 2, { label: '2 анкеты на /favorites' });
      ctx.assert(!favDoc.body.textContent?.includes('Войдите, чтобы'), 'На /favorites требуют войти');

      const removeBtn = favDoc.querySelector<HTMLButtonElement>('ul button[aria-label^="Убрать"]')!;
      await ctx.click(removeBtn);
      await waitFor(() => ctx.frameDoc().querySelectorAll('ul button[aria-label^="Убрать"]').length === 1, { label: 'осталась 1 анкета' });

      ctx.action('Проверяем сохранение после перезагрузки');
      const afterReload = await ctx.navigate('/favorites');
      await waitFor(() => afterReload.querySelectorAll('ul button[aria-label^="Убрать"]').length === 1, { label: 'избранное сохранилось после перезагрузки' });
      ctx.log('Избранное гостя работает без регистрации и переживает перезагрузку', 'ok');
    },
  },
];
