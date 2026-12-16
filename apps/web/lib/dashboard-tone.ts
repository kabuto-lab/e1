/**
 * Классы админки: тёмная (премиум) и светлая в духе WordPress (wp-admin 5–6).
 * Используйте с useDashboardTheme().isWpAdmin
 */

export type DashboardTone = {
  page: string;
  h1: string;
  h2: string;
  h3: string;
  muted: string;
  card: string;
  cardTight: string;
  cardPad: string;
  input: string;
  select: string;
  textarea: string;
  label: string;
  btnPrimary: string;
  btnSecondary: string;
  btnDanger: string;
  tableWrap: string;
  th: string;
  td: string;
  tr: string;
  borderRow: string;
  link: string;
  noticeInfo: string;
  noticeOk: string;
  noticeErr: string;
  /** Секции форм (метабоксы) */
  formSection: string;
  inputXs: string;
  textareaXs: string;
  topBarModel: string;
  nestedPanel: string;
  quickActionTile: string;
  welcomeBanner: string;
  chipActive: string;
  chipInactive: string;
  stickyHeader: string;
  phoneOuter: string;
  phonePhotoArea: string;
  phoneToolbar: string;
  phoneThumb: string;
  sectionTitleBar: string;
  publishBox: string;
  /** Поля поверх превью «телефона» */
  phoneTitleInput: string;
  phoneNumInput: string;
  phoneCardText: string;
  phoneCardMuted: string;
  phoneRatesBar: string;
};

const dark: DashboardTone = {
  page: '',
  h1: 'text-2xl font-bold text-[#f5f2ec] font-display',
  h2: 'text-lg font-bold text-[#f5f2ec]',
  h3: 'text-base font-semibold text-[#f5f2ec]',
  muted: 'text-[#b8b3ab]',
  card: 'rounded-xl border border-white/[0.09] bg-[#171614]',
  cardTight: 'rounded-lg border border-white/[0.09] bg-[#171614]',
  cardPad: 'p-5 sm:p-6',
  input:
    'w-full rounded-lg border border-white/[0.1] bg-[#0f0e0d] px-3 py-2 text-sm text-[#f5f2ec] placeholder:text-white/40 outline-none focus:border-[#d4af37]',
  select:
    'w-full rounded-lg border border-white/[0.1] bg-[#0f0e0d] px-3 py-2 text-sm text-[#f5f2ec] outline-none focus:border-[#d4af37]',
  textarea:
    'w-full rounded-lg border border-white/[0.1] bg-[#0f0e0d] px-3 py-2 text-sm text-[#f5f2ec] placeholder:text-white/40 outline-none focus:border-[#d4af37]',
  label: 'block text-xs font-medium uppercase tracking-wide text-[#b8b3ab]',
  btnPrimary:
    'inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-4 py-2 text-sm font-semibold text-[#1b1712] transition-all hover:bg-[#e0c25a] disabled:opacity-50',
  btnSecondary:
    'inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#0f0e0d] px-4 py-2 text-sm font-medium text-[#e5e1da] transition-colors hover:border-[#d4af37]/40 hover:bg-white/[0.04] disabled:opacity-50',
  btnDanger:
    'inline-flex items-center justify-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50',
  tableWrap: 'overflow-x-auto rounded-xl border border-white/[0.09] bg-[#171614]',
  th: 'border-b border-white/[0.09] bg-[#0f0e0d] min-w-[160px] px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#c9c4bc]',
  td: 'border-b border-white/[0.07] px-4 py-3 text-sm text-[#e0dcd5]',
  tr: 'transition-colors hover:bg-white/[0.03]',
  borderRow: 'border-white/[0.08]',
  link: 'text-[#e0c25a] hover:underline',
  noticeInfo: 'rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-sm text-blue-200',
  noticeOk: 'rounded-xl border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-200',
  noticeErr: 'rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200',
  formSection: 'rounded-xl border border-white/[0.09] bg-[#171614] p-5',
  inputXs:
    'w-full rounded-lg border border-white/[0.1] bg-[#0f0e0d] px-3 py-2 text-xs text-[#f5f2ec] outline-none focus:border-[#d4af37]',
  textareaXs:
    'min-h-[100px] w-full resize-y rounded-lg border border-white/[0.1] bg-[#0f0e0d] px-3 py-2 text-xs text-[#f5f2ec] outline-none focus:border-[#d4af37]',
  topBarModel:
    'flex min-h-16 flex-shrink-0 flex-col gap-3 border-b border-white/[0.09] bg-[#0f0e0d] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-0',
  nestedPanel: 'rounded-lg border border-white/[0.08] bg-[#0f0e0d]',
  quickActionTile:
    'flex flex-col items-center justify-center rounded-lg border border-white/[0.09] bg-[#0f0e0d] p-6 transition-all hover:border-[#d4af37]/35 hover:bg-[#d4af37]/10 group',
  welcomeBanner: 'rounded-xl border border-[#d4af37]/25 bg-[#d4af37]/[0.07] p-6',
  chipActive: 'rounded-lg bg-[#d4af37] px-4 py-2 font-medium text-[#1b1712]',
  chipInactive: 'rounded-lg border border-white/[0.09] bg-[#171614] px-4 py-2 font-medium text-[#b8b3ab]',
  stickyHeader: 'sticky top-0 z-50 border-b border-white/[0.09] bg-[#171614]/95 backdrop-blur',
  /** Как правый блок галереи на /models/[slug]: золотая рамка + скругление; ширину задаёт колонка */
  phoneOuter:
    'mx-auto flex min-h-0 w-full flex-col overflow-hidden rounded-[2rem] border-[3px] border-[#d4af37]/40 bg-[#0f0e0d] shadow-2xl shadow-black/40',
  phonePhotoArea: 'relative min-h-[200px] shrink-0 aspect-[3/4] bg-[#171614]',
  phoneToolbar: 'shrink-0 border-t border-white/[0.09] bg-[#171614] p-4',
  /** Ячейка сетки медиатеки: квадрат, как на публичной /models/[slug] */
  phoneThumb:
    'group relative aspect-square w-full overflow-hidden bg-[#171614]',
  sectionTitleBar:
    'mb-3 border-b border-white/[0.09] pb-2 text-[11px] font-bold uppercase tracking-wide text-[#d8d3cb]',
  publishBox: 'rounded-xl border border-white/[0.1] bg-[#171614] p-4 shadow-lg shadow-black/20',
  phoneTitleInput:
    'w-full rounded border border-white/20 bg-black/70 px-2 py-1.5 font-display text-lg font-bold text-white outline-none focus:border-[#d4af37]',
  phoneNumInput:
    'w-14 rounded border border-white/20 bg-black/70 px-1.5 py-0.5 text-center text-[11px] text-white outline-none focus:border-[#d4af37]',
  phoneCardText: 'font-body text-[11px] tabular-nums text-white/95',
  phoneCardMuted: 'font-body text-white/65',
  phoneRatesBar: 'shrink-0 border-t border-white/[0.09] bg-[#171614] p-4',
};

/** Светлая тема — тёплая бумага и фирменное золото My Muse (без холодного WP-синего) */
const light: DashboardTone = {
  page: 'text-[#1b1712]',
  h1: 'text-2xl font-semibold text-[#1b1712] font-display',
  h2: 'text-lg font-semibold text-[#1b1712]',
  h3: 'text-base font-semibold text-[#1b1712]',
  muted: 'text-[#57534e]',
  card:
    'rounded-lg border border-[rgba(28,22,14,0.1)] bg-white shadow-[0_1px_2px_rgba(28,22,14,0.04)]',
  cardTight: 'rounded-lg border border-[rgba(28,22,14,0.1)] bg-white shadow-[0_1px_2px_rgba(28,22,14,0.04)]',
  cardPad: 'p-4 sm:p-5',
  input:
    'w-full rounded-lg border border-[rgba(28,22,14,0.18)] bg-white px-3 py-2 text-sm text-[#1b1712] placeholder:text-[#78716c] outline-none focus:border-[#b8941f] focus:ring-1 focus:ring-[#d4af37]/40',
  select:
    'w-full rounded-lg border border-[rgba(28,22,14,0.18)] bg-white px-3 py-2 text-sm text-[#1b1712] outline-none focus:border-[#b8941f] focus:ring-1 focus:ring-[#d4af37]/40',
  textarea:
    'w-full rounded-lg border border-[rgba(28,22,14,0.18)] bg-white px-3 py-2 text-sm text-[#1b1712] placeholder:text-[#78716c] outline-none focus:border-[#b8941f] focus:ring-1 focus:ring-[#d4af37]/40',
  label: 'mb-1 block text-xs font-semibold uppercase tracking-wide text-[#44403c]',
  btnPrimary:
    'inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-3.5 py-2 text-sm font-semibold text-[#1b1712] transition-colors hover:bg-[#e0c25a] disabled:opacity-50',
  btnSecondary:
    'inline-flex items-center justify-center gap-2 rounded-lg border border-[rgba(28,22,14,0.14)] bg-[#faf8f4] px-3.5 py-2 text-sm font-medium text-[#292524] hover:border-[#b8941f]/50 hover:bg-white disabled:opacity-50',
  btnDanger:
    'inline-flex items-center justify-center gap-2 rounded-lg border border-[#dc2626]/40 bg-white px-3.5 py-2 text-sm font-medium text-[#b91c1c] hover:bg-[#fef2f2] disabled:opacity-50',
  tableWrap: 'overflow-x-auto rounded-lg border border-[rgba(28,22,14,0.1)] bg-white shadow-[0_1px_2px_rgba(28,22,14,0.04)]',
  th: 'border-b border-[rgba(28,22,14,0.12)] bg-[#f6f2eb] px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-[#44403c]',
  td: 'border-b border-[rgba(28,22,14,0.07)] px-3 py-2.5 text-sm text-[#292524]',
  tr: 'transition-colors hover:bg-[#faf8f4]',
  borderRow: 'border-[rgba(28,22,14,0.1)]',
  link: 'font-medium text-[#8a6808] hover:text-[#6b4f05] hover:underline',
  noticeInfo:
    'rounded-lg border-l-4 border-l-[#b8941f] border border-[rgba(28,22,14,0.1)] bg-[#fdfaf2] p-3 text-sm text-[#292524]',
  noticeOk:
    'rounded-lg border-l-4 border-l-[#059669] border border-[rgba(28,22,14,0.1)] bg-white p-3 text-sm text-[#292524]',
  noticeErr:
    'rounded-lg border-l-4 border-l-[#dc2626] border border-[rgba(28,22,14,0.1)] bg-white p-3 text-sm text-[#292524]',
  formSection:
    'rounded-lg border border-[rgba(28,22,14,0.1)] bg-white p-5 shadow-[0_1px_2px_rgba(28,22,14,0.04)]',
  inputXs:
    'w-full rounded-lg border border-[rgba(28,22,14,0.18)] bg-white px-3 py-2 text-xs text-[#1b1712] outline-none focus:border-[#b8941f] focus:ring-1 focus:ring-[#d4af37]/40',
  textareaXs:
    'min-h-[100px] w-full resize-y rounded-lg border border-[rgba(28,22,14,0.18)] bg-white px-3 py-2 text-xs text-[#1b1712] outline-none focus:border-[#b8941f] focus:ring-1 focus:ring-[#d4af37]/40',
  topBarModel:
    'flex min-h-16 flex-shrink-0 flex-col gap-3 border-b border-[rgba(28,22,14,0.1)] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-0',
  nestedPanel: 'rounded-lg border border-[rgba(28,22,14,0.09)] bg-[#faf8f4]',
  quickActionTile:
    'group flex flex-col items-center justify-center rounded-lg border border-[rgba(28,22,14,0.1)] bg-white p-6 transition-all hover:border-[#b8941f]/50 hover:bg-[#fdfaf2]',
  welcomeBanner:
    'rounded-lg border border-[#d4af37]/30 bg-[#fdfaf2] p-6',
  chipActive: 'rounded-lg bg-[#d4af37] px-4 py-2 font-semibold text-[#1b1712]',
  chipInactive: 'rounded-lg border border-[rgba(28,22,14,0.1)] bg-[#f6f2eb] px-4 py-2 font-medium text-[#44403c]',
  stickyHeader: 'sticky top-0 z-50 border-b border-[rgba(28,22,14,0.1)] bg-white',
  phoneOuter:
    'mx-auto flex min-h-0 w-full flex-col overflow-hidden rounded-[2rem] border-[3px] border-[#d4af37]/45 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]',
  phonePhotoArea: 'relative min-h-[200px] shrink-0 aspect-[3/4] bg-[#f6f2eb]',
  phoneToolbar: 'shrink-0 border-t border-[rgba(28,22,14,0.09)] bg-white p-4',
  phoneThumb:
    'group relative aspect-square w-full overflow-hidden bg-[#f6f2eb]',
  sectionTitleBar:
    'mb-3 border-b border-[rgba(28,22,14,0.1)] pb-2 text-[11px] font-bold uppercase tracking-wide text-[#292524]',
  publishBox:
    'rounded-lg border border-[rgba(28,22,14,0.1)] bg-white p-4 shadow-[0_1px_2px_rgba(28,22,14,0.04)]',
  phoneTitleInput:
    'w-full rounded border border-[rgba(28,22,14,0.2)] bg-white/95 px-2 py-1.5 font-display text-lg font-bold text-[#1b1712] outline-none focus:border-[#b8941f]',
  phoneNumInput:
    'w-14 rounded border border-[rgba(28,22,14,0.2)] bg-white px-1.5 py-0.5 text-center text-[11px] text-[#1b1712] outline-none focus:border-[#b8941f]',
  phoneCardText: 'font-body text-[11px] tabular-nums text-[#1b1712]',
  phoneCardMuted: 'font-body text-[#57534e]',
  phoneRatesBar: 'shrink-0 border-t border-[rgba(28,22,14,0.09)] bg-white p-4',
};

export function dashboardTone(isLightWp: boolean): DashboardTone {
  return isLightWp ? light : dark;
}
