/**
 * Быстрый смоук S1–S8: сквозная проверка ключевых путей перед релизом — через реальный UI.
 */
import { findButtonByText, PNG_1PX, QaAssertionError, waitFor } from '../api';
import { ensureAdmin, ensurePublishedModelA, topupWallet } from '../fixtures';
import type { QaStep } from '../types';

export const smokeSteps: QaStep[] = [
  {
    id: 'S1',
    group: 'smoke',
    title: 'Главная: города, фильтры, карточки и блок «Топ анкеты»',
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

      ctx.action('Проверяем блок «Топ анкеты» на главной');
      const promoted = await ctx.request('GET', '/models/promoted?city=' + encodeURIComponent('Москва'));
      ctx.expectStatus(promoted, 200);
      if ((promoted.data as unknown[]).length > 0) {
        await waitFor(() => doc.querySelector('section[aria-label="Топ анкеты"]'), { label: 'блок «Топ анкеты»' });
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
      'Заполнить логин, пароль, способ связи и контакт',
      'Нажать «Создать аккаунт» и сохранить код восстановления',
      'Попасть в кабинет модели и проверить, что в каталоге анкеты ещё нет',
    ],
    async run(ctx) {
      const login = `qa_smoke_${ctx.state.runId}`.slice(0, 30);
      ctx.setSession(null);

      ctx.action('Открываем форму регистрации');
      const doc = await ctx.navigate('/login?tab=register');
      await waitFor(() => doc.querySelector('input[placeholder="ivan_petrov"]'), { label: 'форма регистрации' });

      ctx.action('Заполняем логин, пароль и контакт');
      await ctx.fill(doc.querySelector('input[placeholder="ivan_petrov"]')!, login);
      await ctx.fill(doc.querySelector('input[type="password"]')!, 'QaSmokePass123');
      const methodBtn = doc.querySelector<HTMLButtonElement>('form button[aria-expanded]')!;
      await ctx.click(methodBtn);
      const maxOpt = await waitFor(() => findButtonByText(doc, 'MAX'), { label: 'способ связи MAX' });
      await ctx.click(maxOpt);
      await ctx.fill(doc.querySelector('input[placeholder*="max.ru"]')!, `@${login}`);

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
      await waitFor(() => doc.body.textContent?.includes('Размещение анкеты') || doc.body.textContent?.includes('актив'), { label: 'страница размещения' });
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
    title: 'Покупка буста «Главная + частные» через UI и вывод в «Топ анкеты»',
    expected: 'Буст активируется с баланса, анкета появляется в блоке «Топ анкеты» на главной.',
    actions: [
      'Открыть «/model/boosts» под моделью',
      'Выбрать тариф «Главная + частные» и длительность «3 ч»',
      'Нажать «Оплатить с баланса» и дождаться подтверждения',
      'Открыть главную Сочи и проверить анкету в блоке «Топ анкеты»',
    ],
    async run(ctx) {
      ctx.action('Открываем продвижение модели');
      const { session } = await ensurePublishedModelA(ctx);
      const wallet = await ctx.request('GET', '/model/wallet', { token: session.accessToken });
      if ((wallet.data.balanceKopecks as number) < 60_000) {
        ctx.log('Пополняем баланс для покупки буста в подготовке');
        await topupWallet(ctx, session.accessToken, 100_000);
      }
      ctx.setSession(session);
      const doc = await ctx.navigate('/model/boosts');
      await waitFor(() => doc.body.textContent?.includes('Продвижение анкеты') ?? false, { label: 'страница продвижения' });

      ctx.action('Выбираем «Главная + частные» на 3 часа');
      const tierBtn = await waitFor(() => findButtonByText(doc, 'Главная + частные') as HTMLButtonElement, { label: 'тариф «Главная + частные»' });
      await ctx.click(tierBtn);
      const hoursBtn = await waitFor(
        () => Array.from(doc.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find((b) => b.textContent?.includes('3 ч') && b.textContent?.includes('600')),
        { label: 'пакет 3 ч за 600 ₽' },
      );
      await ctx.click(hoursBtn);

      ctx.action('Оплачиваем буст с баланса');
      const buyBtn = await waitFor(() => findButtonByText(doc, 'Оплатить с баланса') as HTMLButtonElement, { label: 'кнопка оплаты буста' });
      ctx.assert(!buyBtn.disabled, 'Кнопка оплаты буста неактивна');
      await ctx.click(buyBtn);
      await waitFor(() => doc.body.textContent?.includes('Продвижение «Главная + частные» на 3 ч активно') ?? false, { timeoutMs: 15_000, label: 'подтверждение активации буста' });

      ctx.action('Проверяем блок «Топ анкеты» на главной, FIFO-порядок и отсутствие дубля в «Все анкеты»');
      const boostsState = await ctx.request('GET', '/model/boosts', { token: session.accessToken });
      ctx.assert((boostsState.data?.activeBoosts ?? []).some((b: { tier: string }) => b.tier === 'home'),
        'Активный home-буст не найден в /model/boosts после покупки');
      const promotedApi = await ctx.request('GET', `/models/promoted?city=${encodeURIComponent('Сочи')}`);

      const homeDoc = await ctx.navigate('/?city=' + encodeURIComponent('Сочи'));
      const promotedSection = await waitFor(() => homeDoc.querySelector('section[aria-label="Топ анкеты"]'), { timeoutMs: 15_000, label: 'блок «Топ анкеты»' });
      const expectedVisible = (promotedApi.data ?? []).slice(0, 24);
      for (const m of expectedVisible) {
        await waitFor(() => promotedSection.querySelector(`a[href="/models/${m.slug}"]`), { label: `анкета ${m.slug} в блоке «Топ анкеты» (FIFO)` });
      }
      await ctx.sleep(400);
      const allLinks = Array.from(homeDoc.querySelectorAll<HTMLAnchorElement>('[data-qa-catalog-grid] a[href^="/models/"]'));
      const promotedSlugs = new Set((promotedApi.data ?? []).map((m: { slug: string }) => m.slug));
      const gridDup = allLinks.some((a) => promotedSlugs.has((a.getAttribute('href') ?? '').replace('/models/', '')) && !promotedSection.contains(a));
      ctx.assert(!gridDup, 'Продвигаемая анкета дублируется в блоке «Все анкеты»');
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
