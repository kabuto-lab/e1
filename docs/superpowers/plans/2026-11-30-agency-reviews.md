# Отзывы от агентства — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Управляющие роли (admin, moderator, manager, employee с `canEditModels`) создают и редактируют на анкетах отзывы с подписью «MyMuse · от агентства»; удаляет их admin.

**Architecture:** Две новые колонки в существующей таблице `reviews` (`author_name`, `is_agent`). Доработка `POST /reviews/staff`, новый `PATCH /reviews/staff/:id`, вывод имени и флага в публичном списке. Форма `StaffReviewComposer` на странице анкеты получает имя, характеристики, дату и режим правки.

**Tech Stack:** NestJS + Drizzle + PostgreSQL (api), Next.js (web), Jest.

**Spec:** `docs/superpowers/specs/2026-11-30-agency-reviews-design.md`

## Global Constraints

- Стек не меняется, новых зависимостей нет (ENTITY §1).
- Подпись дописывает сервер, точная строка суффикса: `''`.
- `authorName`: обязательное при создании, 1–60 символов после trim.
- `reviewDate`: ISO-дата, не позже сегодняшнего дня (сравнение по концу текущего дня, UTC).
- Агентский отзыв: `is_agent = true`, `is_verified = true`, `is_public = true`, `booking_id = null`, `client_id` = ID автора-сотрудника.
- Модерация: admin/moderator → `approved`, manager/employee → `pending`; при правке — по роли того, кто правит.
- Клиентские отзывы (`is_agent = false`) путями staff не правятся: 403.
- Удаление: существующий `DELETE /reviews/:id`, только admin, без изменений.
- Spine-файлы этой задачи: `packages/db/src/schema/reviews.ts`, `packages/db/drizzle/0055_agency_reviews.sql`, `packages/db/drizzle/meta/_journal.json`. Ок получен утверждением спеки.
- UI — по `DESIGN.md`.

## Review Focus

1. Правка агентского отзыва без смены имени: суффикс не должен задвоиться («Анна»).
2. Имя, которое пользователь сам ввёл с суффиксом или только из пробелов: суффикс не дублируется, пустое имя → 400.
3. Сотрудник без `canEditModels` или чужого менеджера: 403 и на создание, и на правку.
4. `PATCH` на клиентский отзыв по id (подставлен руками): 403, отзыв не меняется.
5. Дата «сегодня» в часовом поясе Москвы, когда в UTC ещё вчера/уже завтра: сегодняшняя дата должна приниматься.

---

### Task 1: Колонки `author_name` и `is_agent`

**Files:**
- Create: `packages/db/drizzle/0055_agency_reviews.sql`
- Modify: `packages/db/drizzle/meta/_journal.json` (запись `idx: 55`, `tag: "0055_agency_reviews"`, `when` больше, чем у 0054)
- Modify: `packages/db/src/schema/reviews.ts`

**Interfaces:**
- Produces: `reviews.authorName: varchar(100) | null`, `reviews.isAgent: boolean` (notNull, default false) в Drizzle-схеме; поля попадают в тип `Review`.

- [ ] **Step 1: Написать миграцию** — по образцу `0054_chat_attachment_url.sql` (ручной SQL с `IF NOT EXISTS`, без snapshot):

```sql
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "author_name" varchar(100);
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "is_agent" boolean DEFAULT false NOT NULL;
```

- [ ] **Step 2: Добавить запись в `_journal.json`.**
- [ ] **Step 3: Добавить в схему** `authorName: varchar('author_name', { length: 100 })` и `isAgent: boolean('is_agent').default(false).notNull()` с короткими комментариями.
- [ ] **Step 4: Применить к локальной БД** — Run: `npm run db:migrate -w packages/db` (или из `packages/db`: `npm run db:migrate`). Expected: миграция 0055 применена, `\d reviews` показывает обе колонки.
- [ ] **Step 5: Проверить типы** — Run: `npx tsc --noEmit -p apps/api`. Expected: без ошибок.
- [ ] **Step 6: Commit** `feat(db): колонки author_name и is_agent в reviews`.

---

### Task 2: Создание агентского отзыва (`POST /reviews/staff`)

**Files:**
- Modify: `apps/api/src/reviews/reviews.service.ts` (`createStaffReview`, новые хелперы)
- Modify: `apps/api/src/reviews/reviews.controller.ts` (`CreateStaffReviewDto`, `@Roles`)
- Create: `apps/api/src/reviews/reviews.service.spec.ts`

**Interfaces:**
- Consumes: `reviews.authorName`, `reviews.isAgent` (Task 1); `employeeProfiles` из `@escort/db`.
- Produces:
  - `export const AGENCY_SUFFIX = ''` в `reviews.service.ts`.
  - `buildAgencyAuthorName(name: string): string` — trim, срезает уже имеющийся `AGENCY_SUFFIX` в конце, пусто → `BadRequestException`, длина > 60 → `BadRequestException`, возвращает `name + AGENCY_SUFFIX`.
  - `private assertCanManageAgencyReview(role: string, userId: string, modelManagerId: string | null): Promise<void>` — admin/moderator проходят; manager — только если `modelManagerId === userId`; employee — запись в `employeeProfiles` с `canEditModels = true` и `managerId === modelManagerId`; иначе `ForbiddenException`.
  - `private moderationStatusForRole(role: string): 'approved' | 'pending'`.
  - `private parseReviewDate(iso: string): Date` — невалидная дата или позже конца текущего дня UTC+14 (самый ранний «сегодня» на Земле, покрывает Москву) → `BadRequestException`.
  - `createStaffReview(data: { authorUserId: string; authorRole: string; modelId: string; authorName: string; rating: number; comment?: string; characteristics?: string[]; reviewDate: string }): Promise<Review>`.
  - DTO: `authorName` (`@IsString @MaxLength(100)`), `characteristics?` (`@IsArray @IsString({ each: true })`, как в `CreateReviewDto`), `reviewDate` (`@IsDateString`).
  - `@Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER, Role.EMPLOYEE)`.

- [ ] **Step 1: Написать падающие тесты** в `reviews.service.spec.ts`. Мок `db` — по образцу `messages.service.spec.ts` (select/from/where/limit по таблице; insert/values/returning возвращает переданные значения).

```ts
describe('buildAgencyAuthorName', () => {
  it('appends suffix', () => expect(buildAgencyAuthorName(' Анна ')).toBe('Анна'));
  it('does not duplicate suffix', () =>
    expect(buildAgencyAuthorName('Анна')).toBe('Анна'));
  it('rejects blank', () => expect(() => buildAgencyAuthorName('   ')).toThrow(BadRequestException));
  it('rejects > 60 chars', () => expect(() => buildAgencyAuthorName('a'.repeat(61))).toThrow(BadRequestException));
});

describe('createStaffReview', () => {
  it('admin: approved, is_agent, verified, date from picker', async () => {
    // insert values contain:
    // { isAgent: true, isVerified: true, isPublic: true, bookingId: null, clientId: 'admin-id',
    //   authorName: 'Анна', moderationStatus: 'approved',
    //   createdAt: new Date('2026-11-01'), characteristics: ['polite'] }
  });
  it('moderator: approved for any model');
  it('manager: pending on own model; 403 on foreign model');
  it('employee with canEditModels of the model manager: pending');
  it('employee without canEditModels: 403');
  it('employee of another manager: 403');
  it('reviewDate tomorrow (UTC+14 end of day + 1ms): 400');
  it('reviewDate today: accepted');
});
```

- [ ] **Step 2: Run** `cd apps/api && npx jest src/reviews/reviews.service.spec.ts`. Expected: FAIL (`buildAgencyAuthorName` не экспортирован).
- [ ] **Step 3: Реализовать** хелперы и новую `createStaffReview` по Interfaces. Пустой массив характеристик → `null` (как в `createReview`). Обновить DTO, `@Roles`, вызов в контроллере и `@ApiOperation` («Отзыв агентства»).
- [ ] **Step 4: Run** тот же jest. Expected: PASS.
- [ ] **Step 5: Commit** `feat(reviews): отзывы агентства — имя, характеристики, дата, роли`.

---

### Task 3: Правка агентского отзыва (`PATCH /reviews/staff/:id`)

**Files:**
- Modify: `apps/api/src/reviews/reviews.service.ts`
- Modify: `apps/api/src/reviews/reviews.controller.ts` (импорт `Patch`, `UpdateStaffReviewDto`)
- Test: `apps/api/src/reviews/reviews.service.spec.ts`

**Interfaces:**
- Consumes: хелперы из Task 2.
- Produces:
  - `updateStaffReview(id: string, data: { editorUserId: string; editorRole: string; authorName?: string; rating?: number; comment?: string; characteristics?: string[]; reviewDate?: string }): Promise<Review>`.
  - `UpdateStaffReviewDto` — поля `CreateStaffReviewDto` без `modelId`, все `@IsOptional`.
  - Роут `@Patch('staff/:id')`, те же 4 роли. Объявить **до** `@Get(':id')`/`@Delete(':id')` не обязательно (разные методы), но рядом с `@Post('staff')`.

- [ ] **Step 1: Падающие тесты:**

```ts
describe('updateStaffReview', () => {
  it('404 when review not found');
  it('403 when review.isAgent === false (client review), nothing updated');
  it('rebuilds suffix once when authorName changes');           // 'Мария' -> 'Мария'
  it('keeps authorName untouched when not provided');            // update set has no authorName key
  it('manager edit -> moderationStatus pending; admin edit -> approved');
  it('employee without canEditModels: 403');
  it('reviewDate in future: 400');
  it('sets updatedAt');
});
```

- [ ] **Step 2: Run** jest. Expected: FAIL.
- [ ] **Step 3: Реализовать:** загрузить отзыв → `isAgent` → анкету (`modelProfiles.managerId`) → `assertCanManageAgencyReview` → собрать `set` только из переданных полей (`createdAt` из `parseReviewDate`, `authorName` через `buildAgencyAuthorName`) + `moderationStatus` по роли редактора + `updatedAt: new Date()` → `update(...).returning()`.
- [ ] **Step 4: Run** jest. Expected: PASS.
- [ ] **Step 5: Commit** `feat(reviews): PATCH /reviews/staff/:id для отзывов агентства`.

---

### Task 4: Вывод имени и флага `isAgent`

**Files:**
- Modify: `apps/api/src/reviews/reviews.service.ts` (`listPublicCatalogReviews`)
- Test: `apps/api/src/reviews/reviews.service.spec.ts`

**Interfaces:**
- Produces: элементы `reviews[]` в ответе `GET /reviews/public/model/:id` получают `isAgent: boolean`; `clientLabel` = `authorName` как есть, если `isAgent && authorName`, иначе `maskClientName(fullName)` как сейчас. `findApprovedByModel` / `findByModelAllStatuses` отдают сырые строки — новые поля в них появляются сами, правок не нужно.

- [ ] **Step 1: Падающие тесты:**

```ts
it('agency review: clientLabel is full authorName, isAgent true', async () => {
  // row { isAgent: true, authorName: 'Анна', clientFullName: 'Пётр Иванов' }
  // -> { clientLabel: 'Анна', isAgent: true }
});
it('client review: masked name, isAgent false');  // 'Пётр Иванов' -> 'Пётр И.'
```

- [ ] **Step 2: Run** jest. Expected: FAIL.
- [ ] **Step 3: Реализовать:** добавить `isAgent`, `authorName` в select и маппинг; обновить тип возврата.
- [ ] **Step 4: Run** `cd apps/api && npx jest src/reviews && npx tsc --noEmit`. Expected: PASS, без ошибок типов.
- [ ] **Step 5: Commit** `feat(reviews): имя и флаг агентства в публичном списке`.

---

### Task 5: Веб — форма, правка, удаление, бейдж

**Files:**
- Modify: `apps/web/lib/api-client.ts`
- Modify: `apps/web/app/models/[slug]/ModelProfilePageClient.tsx` (`ApiReview`, проверка роли ~строка 422, карточка отзыва ~1434–1458, `StaffReviewComposer` ~1570)

**Interfaces:**
- Consumes: API из Tasks 2–4.
- Produces (в `api-client.ts`, через `authFetch(apiUrl(...))` + `handleResponse`):
  - `createStaffReview(data: { modelId: string; authorName: string; rating: number; comment?: string; characteristics?: string[]; reviewDate: string }): Promise<unknown>` → `POST /reviews/staff`.
  - `updateStaffReview(id: string, data: Partial<Omit<..., 'modelId'>>): Promise<unknown>` → `PATCH /reviews/staff/:id`.
  - `deleteReview(id: string): Promise<void>` → `DELETE /reviews/:id`.
  - `getPublicModelReviews` — в тип элемента добавить `isAgent: boolean`.
  - `export const AGENCY_SUFFIX = ''` рядом с этими методами (для снятия суффикса при префилле имени).

- [ ] **Step 1: `api-client.ts`** — три метода и `isAgent` в типе.
- [ ] **Step 2: Роль на странице** — вместо `staffReviewer: boolean` хранить `viewerRole: string | null`; композер показывать для `admin | moderator | manager | employee` (область проверяет сервер, ошибка 403 выводится в `feedback` композера).
- [ ] **Step 3: `StaffReviewComposer`** — пропсы `{ modelId; onSaved: () => void; variant; editing?: { id; authorName; rating; comment; characteristics; createdAt } | null; onCancelEdit?: () => void }`. Поля: «Ваше имя» (maxLength 60, префилл без `AGENCY_SUFFIX`), звёзды (как сейчас), текст, чипы характеристик из `REVIEW_CHARACTERISTICS`, `<input type="date" max={сегодня локально}>` (по умолчанию сегодня). Кнопка сабмита вызывает `createStaffReview` или `updateStaffReview`. Сообщение после успеха: при роли admin/moderator «Опубликовано», иначе «Отправлено на модерацию». Убрать текст «Доступно для администратора и менеджера.»; прямой `fetch('/api/reviews/staff')` заменить на api-client.
- [ ] **Step 4: Карточка отзыва** — если `r.isAgent`: бейдж «Подтверждённое бронирование» не рендерить; для `viewerRole` из четырёх ролей кнопка «Редактировать» (ставит `editing` композера), для `admin` — «Удалить» с `window.confirm('Удалить отзыв?')` → `deleteReview` → `reloadReviews()`. Стиль кнопок — как мелкие действия в карточках по `DESIGN.md`.
- [ ] **Step 5: Проверка типов** — Run: `cd apps/web && npx tsc --noEmit`. Expected: без ошибок.
- [ ] **Step 6: Ручная проверка в браузере** (API + web локально): admin создаёт отзыв → сразу виден как «Анна», без бейджа брони, рейтинг анкеты пересчитан; правка имени → суффикс один; удаление → отзыв пропал; manager на своей анкете → «Отправлено на модерацию», после одобрения в очереди виден; дата завтра в датапикере недоступна.
- [ ] **Step 7: Commit** `feat(web): форма отзыва агентства — имя, характеристики, дата, правка, удаление`.
