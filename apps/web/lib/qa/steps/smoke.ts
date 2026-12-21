/**
 * Быстрый смоук S1–S8: сквозная проверка ключевых путей перед релизом — через реальный UI.
 */
import { findButtonByText, mskDateString, PNG_1PX, QaAssertionError, waitFor } from '../api';
import { ensureAdmin, ensurePublishedModelA } from '../fixtures';
import type { QaRunnerContext, QaStep } from '../types';

const CALENDAR_MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

/** Календарь размещения показывает один месяц без дней соседних — листаем вперёд до нужного месяца. */
async function showCalendarDate(doc: Document, ctx: QaRunnerContext, dateStr: string): Promise<void> {
  const [targetYear, targetMonth] = dateStr.split('-').map(Number);
  const targetIndex = targetYear * 12 + (targetMonth - 1);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (doc.querySelector(`[data-qa-calendar-day="${dateStr}"]`)) return;
    const label = doc.querySelector('[data-qa-placement-calendar] p')?.textContent?.trim() ?? '';
    const [monthName, yearStr] = label.split(/\s+/);
    const currentIndex = Number(yearStr) * 12 + CALENDAR_MONTHS.indexOf(monthName);
    if (!Number.isFinite(currentIndex) || currentIndex >= targetIndex) return;
    await ctx.click(doc.querySelector<HTMLButtonElement>('button[aria-label="Следующий месяц"]')!);
  }
}

export const smokeSteps: QaStep[] = [
  {
    id: 'S1',
    group: 'smoke',
    title: 'Главная: города, фильтры и карточки (без блока «Топ анкеты»)',
    expected: 'Главная открывается, карточки видны, селектор города и дравер фильтров работают.',
    actions: [
      'Подготовить тестовую анкету с активным показом',
      'Открыть главную «/» и дождаться карточек каталога',
      'Открыть выбор города в шапке и выбрать Москву',
      'Открыть дравер фильтров кнопкой «Фильтры» в шапке и закрыть его',
      'Проверить блок «Топ анкеты» на главной',
    ],
    async run(ctx) {
      ctx.action('Подготавливаем тестовую анкету модели');
      await ensurePublishedModelA(ctx);

      ctx.action('Открываем главную «/»');
      const doc = await ctx.navigate('/');
      await waitFor(() => doc.querySelectorAll('section[aria-label="Анкеты моделей"] article').length > 0, { label: 'карточки на главной' });

      ctx.action('Переключаем город (компактная кнопка на десктопе / селектор на мобиле)');
      const cityTrigger = Array.from(doc.querySelectorAll<HTMLElement>('[data-qa-city-trigger]')).find((el) => el.getBoundingClientRect().width > 0);
      if (cityTrigger) {
        await ctx.click(cityTrigger);
        const mskOpt = await waitFor(() => doc.querySelector<HTMLElement>('[role="listbox"][aria-label="Город"] [role="option"][data-city="Москва"]'), { label: 'опция Москва' });
        await ctx.click(mskOpt);
      } else {
        const mskBtn = await waitFor(() => doc.querySelector<HTMLElement>('[data-qa-city-button="Москва"]'), { label: 'кнопка города Москва' });
        await ctx.click(mskBtn);
      }

      ctx.action('Открываем и закрываем дравер фильтров кнопкой «Все фильтры»');
      const filterBtn = Array.from(doc.querySelectorAll<HTMLElement>('[data-qa-open-filters]')).find((el) => el.getBoundingClientRect().width > 0);
      if (!filterBtn) throw new QaAssertionError('Кнопка «Фильтры» в шапке не найдена');
      await ctx.click(filterBtn);
      await waitFor(() => doc.querySelector('[role="dialog"][aria-label="Фильтры каталога"] #catalog-search'), { label: 'дравер фильтров' });
      await ctx.click(doc.querySelector('button[aria-label="Закрыть фильтры"]')!);

      ctx.action('Проверяем, что блок «Топ анкеты» скрыт вместе с продвижением');
      ctx.assert(!doc.querySelector('section[aria-label="Топ анкеты"]'), 'Блок «Топ анкеты» должен быть скрыт, пока продвижение отключено');

      ctx.action('Проверяем, что в FAQ и блоке доверия нет старых текстов про телефон и часы');
      const homeText = doc.body.textContent ?? '';
      for (const forbidden of [/Показать телефон/i, /часы показа/i, /банк часов/i, /20\s*₽/i]) {
        ctx.assert(!forbidden.test(homeText), `На главной найдено устаревшее: ${forbidden}`);
      }
    },
  },
  {
    id: 'S2',
    group: 'smoke',
    title: 'Анкета модели: переход из каталога, параметры, программы и контакты',
    expected: 'По клику на карточку открывается анкета со всеми ключевыми блоками.',
    actions: [
      'Подготовить опубликованную анкету модели',
      'Найти модель через поиск в фильтрах каталога',
      'Кликнуть по карточке модели в результатах поиска',
      'Дождаться открытия страницы «/models/<slug>» и проверить блоки анкеты',
    ],
    async run(ctx) {
      ctx.action('Подготавливаем анкету модели');
      const { slug } = await ensurePublishedModelA(ctx);

      ctx.action('Ищем модель через поиск в фильтрах каталога');
      const doc = await ctx.navigate('/?city=' + encodeURIComponent('Сочи'));
      const filterBtn = Array.from(doc.querySelectorAll<HTMLElement>('[data-qa-open-filters]')).find((el) => el.getBoundingClientRect().width > 0)!;
      await ctx.click(filterBtn);
      const searchInput = await waitFor(() => doc.querySelector<HTMLInputElement>('#catalog-search'), { label: 'поле поиска в фильтрах' });
      await ctx.fill(searchInput, 'QA Модель А ' + ctx.state.runId);
      await ctx.click(doc.querySelector('button[aria-label="Закрыть фильтры"]')!);

      ctx.action('Кликаем по карточке модели в результатах поиска');
      const cardLink = await waitFor(() => doc.querySelector<HTMLAnchorElement>(`section[aria-label="Анкеты моделей"] a[href="/models/${slug}"]`), { timeoutMs: 15_000, label: `карточка /models/${slug}` });
      await ctx.click(cardLink);

      ctx.action('Проверяем открывшуюся анкету');
      await waitFor(() => ctx.frameWin().location.pathname === `/models/${slug}`, { label: `переход на /models/${slug}` });
      const profileDoc = ctx.frameDoc();
      await waitFor(() => profileDoc.body.textContent?.includes('QA Модель А') ?? false, { label: 'имя модели в анкете' });
      await waitFor(() => Boolean(profileDoc.querySelector('a[href*="t.me/"], a[href*="wa.me/"]')), { label: 'плитки мессенджеров в анкете' });
      const tgTile = profileDoc.querySelector<HTMLAnchorElement>('a[href*="t.me/"]');
      ctx.assert(Boolean(tgTile?.href.includes('?text=')), 'В ссылке Telegram нет ?text= с приветствием');
      ctx.assert(!findButtonByText(profileDoc, 'Показать телефон'), 'Блок телефона должен быть убран из анкеты');
      ctx.assert(!findButtonByText(profileDoc, 'Чат на сайте'), 'Плитка «Чат на сайте» должна быть убрана из анкеты');
    },
  },
  {
    id: 'S3',
    group: 'smoke',
    title: 'Регистрация модели через форму UI и скрытость из каталога',
    expected: 'Форма регистрации создаёт аккаунт, показывает код восстановления и ведёт в кабинет; в каталоге новой модели нет.',
    actions: [
      'Открыть «/login?tab=register»',
      'Заполнить только логин и пароль',
      'Нажать «Создать аккаунт» и сохранить код восстановления',
      'Попасть в кабинет модели и проверить, что в каталоге анкеты ещё нет',
    ],
    async run(ctx) {
      const login = `qa_smoke_${ctx.state.runId}`.slice(0, 30);
      ctx.setSession(null);

      ctx.action('Открываем форму регистрации');
      const doc = await ctx.navigate('/login?tab=register');
      await waitFor(() => doc.querySelector('input[placeholder="ivan_petrov"]'), { label: 'форма регистрации' });

      ctx.action('Заполняем только логин и пароль');
      await ctx.fill(doc.querySelector('input[placeholder="ivan_petrov"]')!, login);
      await ctx.fill(doc.querySelector('input[type="password"]')!, 'QaSmokePass123');
      ctx.assert(!doc.body.textContent?.includes('Способ связи'), 'В форме регистрации не должно быть выбора способа связи');

      ctx.action('Отправляем форму и подтверждаем сохранение кода восстановления');
      await ctx.click(doc.querySelector('button[type="submit"]')!);
      const continueBtn = await waitFor(() => findButtonByText(doc, 'Я сохранил(а) код, продолжить'), { timeoutMs: 15_000, label: 'экран кода восстановления' });
      await ctx.click(continueBtn);
      await waitFor(() => ctx.frameWin().location.pathname.startsWith('/model'), { timeoutMs: 15_000, label: 'редирект в кабинет модели' });

      ctx.action('Проверяем, что новая модель скрыта из каталога');
      const list = await ctx.request('GET', `/models?search=${login}`);
      ctx.expectStatus(list, 200);
      ctx.assert(list.data.length === 0, 'Новая модель видна в каталоге без верификации и размещения');
    },
  },
  {
    id: 'S4',
    group: 'smoke',
    title: 'Пополнение баланса на 5 000 ₽ через UI с бонусом 500 ₽',
    expected: 'После оплаты баланс увеличивается ровно на 5 500 ₽, операция видна в истории.',
    actions: [
      'Открыть «/model/wallet» под моделью и запомнить баланс',
      'Выбрать пакет «5 000 ₽ (+500 ₽ бонус)» и нажать «Пополнить»',
      'Подтвердить оплату кнопкой «Эмулировать оплату (dev)»',
      'Проверить новый баланс на экране и запись в истории операций',
    ],
    async run(ctx) {
      ctx.action('Открываем кошелёк модели');
      const { session } = await ensurePublishedModelA(ctx);
      ctx.setSession(session);
      const doc = await ctx.navigate('/model/wallet');
      const balanceEl = await waitFor(() => doc.querySelector<HTMLElement>('[data-qa-wallet-balance]'), { label: 'баланс на странице кошелька' });
      const before = Number(balanceEl.getAttribute('data-qa-wallet-balance'));

      ctx.action('Выбираем пакет 5 000 ₽ и создаём заявку');
      const preset = await waitFor(
        () => Array.from(doc.querySelectorAll<HTMLButtonElement>('button')).find((b) => {
          const t = (b.textContent ?? '').replace(/\s+/g, ' ');
          return t.includes('5 000 ₽') && t.includes('+500 ₽');
        }),
        { label: 'пакет 5 000 ₽' },
      );
      await ctx.click(preset);
      const topupBtn = await waitFor(() => findButtonByText(doc, 'Пополнить на 5 000 ₽') as HTMLButtonElement, { label: 'кнопка пополнения' });
      await ctx.click(topupBtn);

      ctx.action('Подтверждаем оплату (dev-эмуляция)');
      const simBtn = await waitFor(() => findButtonByText(doc, 'Эмулировать оплату (dev)') as HTMLButtonElement, { timeoutMs: 15_000, label: 'кнопка dev-эмуляции' });
      await ctx.click(simBtn);
      await waitFor(() => doc.body.textContent?.includes('Оплата эмулирована') ?? false, { label: 'уведомление о зачислении' });

      ctx.action('Проверяем баланс и историю операций');
      await waitFor(() => Number(doc.querySelector<HTMLElement>('[data-qa-wallet-balance]')?.getAttribute('data-qa-wallet-balance')) === before + 550_000, { label: 'баланс +5 500 ₽' });
      const walletText = (doc.body.textContent ?? '').replace(/\s+/g, ' ');
      ctx.assert(walletText.includes('+5 500 ₽') || walletText.includes('5 000 ₽'), 'В истории операций нет пополнения');
    },
  },
  {
    id: 'S5',
    group: 'smoke',
    title: 'Размещение и верификация открывают анкету в каталоге',
    expected: 'У верифицированной модели с активным показом размещение активно, анкета открывается публично.',
    actions: [
      'Открыть «/model/placement» под моделью',
      'Проверить активный статус размещения',
      'Открыть публичную анкету «/models/<slug>» и проверить доступность',
    ],
    async run(ctx) {
      ctx.action('Открываем размещение модели');
      const { session, slug } = await ensurePublishedModelA(ctx);
      ctx.setSession(session);
      const doc = await ctx.navigate('/model/placement');
      await waitFor(() => doc.querySelector('[data-qa-package-option]') ?? undefined, { label: 'страница размещения' });
      const overview = await ctx.request('GET', '/model/placement', { token: session.accessToken });
      ctx.expectStatus(overview, 200);
      ctx.assert(overview.data.isActiveNow === true, 'Размещение не активно после подготовки');

      ctx.action('Открываем публичную анкету');
      const pubDoc = await ctx.navigate(`/models/${slug}`);
      await waitFor(() => pubDoc.body.textContent?.includes('QA Модель А') ?? false, { label: 'публичная анкета открыта' });
    },
  },
  {
    id: 'S6',
    group: 'smoke',
    title: 'Покупка пакета размещения через UI и статус «В смене» в каталоге',
    expected: 'Модель выбирает 3 свободных дня и оплачивает пакет напрямую; кнопки оплаты с баланса и пунктов «Продвижение»/«Баланс»/«Статус» в меню нет; в оплаченные дни анкета «В смене» и идёт первой в каталоге.',
    actions: [
      'Открыть «/model/placement» под моделью и проверить отсутствие скрытых пунктов меню',
      'Выбрать пакет «3 дня» и три свободные даты в календаре',
      'Нажать «Оплатить 3 дня» и подтвердить dev-эмуляцию',
      'Проверить, что анкета стала «В смене» и поднялась вверх в поиске каталога',
    ],
    async run(ctx) {
      ctx.action('Открываем размещение модели');
      const { session, slug } = await ensurePublishedModelA(ctx);
      ctx.setSession(session);
      const doc = await ctx.navigate('/model/placement');
      await waitFor(() => doc.querySelector('[data-qa-package-option]') ?? undefined, { label: 'страница размещения' });

      ctx.action('Проверяем меню кабинета без «Баланс», «Продвижение» и «Статус»');
      const navText = doc.querySelector('aside')?.textContent ?? '';
      for (const hidden of ['Баланс', 'Продвижение', 'Статус']) {
        ctx.assert(!navText.includes(hidden), `Пункт меню «${hidden}» должен быть скрыт`);
      }
      ctx.assert(!findButtonByText(doc, 'Оплатить с баланса'), 'Кнопка «Оплатить с баланса» должна быть удалена');

      ctx.action('Выбираем пакет «3 дня» и три свободные даты');
      await ctx.click(await waitFor(() => doc.querySelector<HTMLButtonElement>('[data-qa-package-option="3"]'), { label: 'пакет 3 дня' }));
      const dates = [mskDateString(10), mskDateString(11), mskDateString(12)];
      for (const d of dates) {
        await showCalendarDate(doc, ctx, d);
        const cell = await waitFor(() => doc.querySelector<HTMLButtonElement>(`[data-qa-calendar-day="${d}"]`), { label: `день ${d}` });
        if (cell.getAttribute('aria-pressed') !== 'true' && !(cell.className.includes('border-[#d4af37]') && cell.className.includes('shadow-'))) {
          await ctx.click(cell);
        }
      }

      ctx.action('Оплачиваем пакет напрямую (dev-эмуляция Т-Банка)');
      const payBtn = await waitFor(() => doc.querySelector<HTMLButtonElement>('[data-qa-pay-package]'), { label: 'кнопка оплаты пакета' });
      ctx.assert(!payBtn.disabled, 'Кнопка оплаты пакета неактивна при выбранных 3 днях');
      await ctx.click(payBtn);
      await ctx.click(await waitFor(() => doc.querySelector<HTMLButtonElement>('[data-qa-simulate-placement-order]'), { label: 'dev-эмуляция оплаты пакета' }));
      await waitFor(() => doc.body.textContent?.includes('дни открыты в календаре') ?? false, { timeoutMs: 15_000, label: 'подтверждение оплаты пакета' });

      ctx.action('Проверяем приоритет анкеты «В смене» в поиске каталога');
      const pub = await ctx.request('GET', `/models/${slug}`);
      ctx.expectStatus(pub, 200);
      ctx.assert(pub.data.isPlacementActive === true && pub.data.availabilityStatus === 'in_shift', 'Анкета должна быть активна и иметь статус in_shift («В смене»)');
      const search = await ctx.request('GET', `/models?search=${encodeURIComponent(`QA Модель А ${ctx.state.runId}`)}`);
      ctx.expectStatus(search, 200);
      ctx.assert(search.data[0]?.id === pub.data.id && search.data[0]?.availabilityStatus === 'in_shift', 'Анкета «В смене» должна быть первой в поиске');
    },
  },
  {
    id: 'S7',
    group: 'smoke',
    title: 'Загрузка фото моделью через UI и одобрение админом в очереди',
    expected: 'Фото модели появляется в очереди модерации админа и исчезает после «Одобрить».',
    actions: [
      'Открыть «/model/photos» под моделью и загрузить фото через UI',
      'Войти под админом и открыть «/dashboard/moderation?tab=media»',
      'Найти фото модели в сетке медиа и нажать «Одобрить»',
      'Проверить, что фото исчезло из очереди на модерации',
    ],
    async run(ctx) {
      ctx.action('Загружаем фото через UI кабинета модели');
      const { session, profileId } = await ensurePublishedModelA(ctx);
      ctx.setSession(session);
      const photosDoc = await ctx.navigate('/model/photos');
      const fileInput = await waitFor(() => photosDoc.querySelector<HTMLInputElement>('input[type="file"][accept*="image"]'), { label: 'input загрузки фото' });
      const beforeImgs = photosDoc.querySelectorAll('.grid img').length;
      const win = ctx.frameWin() as Window & typeof globalThis;
      const dt = new win.DataTransfer();
      dt.items.add(new win.File([PNG_1PX], `qa-smoke-s7-${Date.now()}.png`, { type: 'image/png' }));
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new win.Event('change', { bubbles: true }));
      await waitFor(() => photosDoc.querySelectorAll('.grid img').length > beforeImgs && (photosDoc.body.textContent?.includes('Главное') ?? false), { timeoutMs: 15_000, label: 'фото появилось в сетке модели' });

      ctx.action('Открываем вкладку «Медиа на проверке» под админом');
      const admin = await ensureAdmin(ctx);
      ctx.setSession(admin);
      const dashDoc = await ctx.navigate('/dashboard/moderation?tab=media');
      const grid = await waitFor(() => dashDoc.querySelector('[data-qa="media-moderation-grid"]'), { timeoutMs: 15_000, label: 'сетка медиа на модерации' });

      ctx.action('Одобряем фото модели в очереди');
      const card = await waitFor(() => {
        const cards = Array.from(grid.querySelectorAll<HTMLElement>('div.relative.group, article, div.rounded-xl, div.rounded-lg'));
        return cards.find((c) => c.textContent?.includes('QA Модель А') && !!findButtonByText(c, 'Одобрить')) ?? null;
      }, { timeoutMs: 15_000, label: 'карточка фото модели в очереди' });
      const approveBtn = findButtonByText(card, 'Одобрить') as HTMLButtonElement;
      if (!approveBtn) throw new QaAssertionError('Кнопка «Одобрить» не найдена');
      await ctx.click(approveBtn);
      await waitFor(() => !dashDoc.contains(card), { timeoutMs: 15_000, label: 'карточка исчезла из очереди' });
      void profileId;
    },
  },
  {
    id: 'S8',
    group: 'smoke',
    title: 'Поддержка через UI: гость → оператор в админке → ответ гостю',
    expected: 'Переписка идёт целиком через виджет на сайте и инбокс админа, без Telegram.',
    actions: [
      'Гость открывает виджет «Поддержка», вводит имя и отправляет сообщение',
      'Админ открывает «/dashboard/dialogs?tab=guests» и находит диалог гостя',
      'Админ отправляет ответ через форму инбокса',
      'Гость снова открывает виджет «Поддержка» и видит ответ оператора',
    ],
    async run(ctx) {
      const visitorName = `QA Смоук ${ctx.state.runId}`;
      const guestMsg = `S8 UI вопрос ${Date.now()}`;
      const operatorMsg = `S8 UI ответ поддержки ${Date.now()}`;

      ctx.action('Гость отправляет сообщение через виджет поддержки');
      ctx.setSession(null);
      const doc = await ctx.navigate('/');
      const launcher = await waitFor(() => doc.querySelector<HTMLButtonElement>('button[aria-controls="mymuse-support-chat"]'), { label: 'кнопка «Поддержка»' });
      await ctx.click(launcher);
      const nameOrMessage = await waitFor(() => doc.querySelector<HTMLInputElement>('#mymuse-support-name') ?? doc.querySelector<HTMLTextAreaElement>('#mymuse-support-message'), { timeoutMs: 12_000, label: 'форма поддержки' });
      if (nameOrMessage.id === 'mymuse-support-name') {
        await ctx.fill(nameOrMessage, visitorName);
        await ctx.click(findButtonByText(doc, 'Продолжить в чате')!);
      }
      const textarea = await waitFor(() => doc.querySelector<HTMLTextAreaElement>('#mymuse-support-message'), { label: 'поле сообщения гостя' });
      await ctx.fill(textarea, guestMsg);
      await ctx.click(doc.querySelector('button[aria-label="Отправить сообщение"]')!);
      await waitFor(() => doc.querySelector('[role="log"]')?.textContent?.includes(guestMsg) ?? false, { label: 'сообщение гостя в ленте' });

      ctx.action('Админ открывает инбокс поддержки');
      const admin = await ensureAdmin(ctx);
      ctx.setSession(admin);
      const supportDoc = await ctx.navigate('/dashboard/support');
      await waitFor(() => supportDoc.querySelector('[data-qa-dashboard-dialogs]'), { timeoutMs: 15_000, label: 'единый раздел «Диалоги»' });
      const search = await waitFor(() => supportDoc.querySelector<HTMLInputElement>('[data-qa-dialogs-search]'), { label: 'поиск диалогов поддержки' });
      await ctx.fill(search, visitorName);

      ctx.action('Админ отвечает гостю');
      const threadBtn = await waitFor(
        () => Array.from(supportDoc.querySelectorAll<HTMLButtonElement>('[data-qa-dialog-item="guest"]')).find((b) => b.textContent?.includes(visitorName) && b.textContent?.includes(guestMsg)),
        { timeoutMs: 15_000, label: 'диалог гостя в инбоксе' },
      );
      await ctx.click(threadBtn);
      const replyInput = await waitFor(() => supportDoc.querySelector<HTMLTextAreaElement>('textarea[placeholder="Ответ посетителю…"]'), { label: 'поле ответа оператора' });
      await ctx.fill(replyInput, operatorMsg);
      await ctx.click(supportDoc.querySelector('button[aria-label="Отправить ответ"]')!);
      await waitFor(() => supportDoc.body.textContent?.includes(operatorMsg) ?? false, { label: 'ответ оператора в переписке' });

      ctx.action('Гость видит ответ оператора в виджете');
      ctx.setSession(null);
      const guestDoc = await ctx.navigate('/');
      await ctx.click(await waitFor(() => guestDoc.querySelector<HTMLButtonElement>('button[aria-controls="mymuse-support-chat"]'), { label: 'кнопка «Поддержка» у гостя' }));
      await waitFor(() => guestDoc.querySelector('[role="log"]')?.textContent?.includes(operatorMsg) ?? false, { timeoutMs: 15_000, label: 'ответ оператора в виджете гостя' });
    },
  },
];
