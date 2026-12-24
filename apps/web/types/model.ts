export type ModelContactChannel = 'phone' | 'telegram' | 'whatsapp' | 'max';

interface PhysicalAttributes {
  age?: number;
  height?: number;
  weight?: number;
  bustSize?: number;
  bustType?: 'natural' | 'silicone';
  bodyType?: 'slim' | 'normal' | 'curvy' | 'bbw' | 'pear' | 'fit';
  temperament?: 'gentle' | 'active' | 'adaptable';
  sexuality?: 'active' | 'passive' | 'universal';
  hairColor?: string;
  eyeColor?: string;
  city?: string;
  district?: string;
  metro?: string;
}

interface CatalogPreviewRow {
    id: string;
    slug: string;
    name: string;
    age?: number;
    city?: string;
    verified: boolean;
    rateHourly?: string | number | null;
    image: string;
};

interface Profile {
  id: string;
  userId: string;
  managerId?: string | null;
  managerCommissionRate?: string | null;
  platformCommissionRate?: string | null;
  displayName: string;
  slug: string;
  biography?: string;
  verificationStatus: 'pending' | 'verified' | 'rejected';
  eliteStatus: boolean;
  isPublished: boolean;
  rateHourly?: string | number | null;
  mainPhotoUrl?: string;
  physicalAttributes?: PhysicalAttributes;
  availabilityStatus?: 'offline' | 'online' | 'in_shift' | 'busy';
  /** Закреплённый оператор анкеты (менеджер или сотрудник) — не только про Telegram, см. ТЗ «Логика ТГ». */
  operatorUserId?: string | null;
  /** Конкретный доп. TG-слот оператора (см. user_telegram_accounts) — null = его основной Telegram. */
  operatorTelegramAccountId?: string | null;
  /** Логин аккаунта модели (обогащение списка для admin/moderator). */
  userLogin?: string | null;
  /** Конец текущего активного оплаченного окна показа (ISO), если анкета сейчас в эфире. */
  activeSlotEndsAt?: string | null;
  /** Начало ближайшего оплаченного слота в будущем (ISO), если сейчас не в эфире. */
  nextSlotStartsAt?: string | null;
  activeBoostTier?: 'home' | 'catalog' | null;
  isFeaturedTop?: boolean;
  featuredTopAt?: string | null;
  isFeaturedNew?: boolean;
  featuredNewAt?: string | null;
  permanentPlacement?: boolean;
  activeBoostEndsAt?: string | null;
  /** Средний рейтинг одобренных отзывов (публичные выдачи каталога). */
  ratingAvg?: number | null;
  /** Число одобренных отзывов. */
  ratingCount?: number | null;
  createdAt: string;
  updatedAt: string;
}

interface CreateProfilePayload {
  displayName: string;
  slug?: string;
  biography?: string;
  physicalAttributes?: PhysicalAttributes;
  languages?: string[];
  psychotypeTags?: string[];
  rateHourly?: number;
  rateOvernight?: number;
}

interface ModelProgramSection {
  title: string;
  durationMinutes?: number;
  items: string[];
}

interface ModelProgram {
  id: string;
  slug: string;
  kind: 'program' | 'addon';
  category: 'hourly' | '90_minutes' | '120_minutes' | 'vip' | 'consumption' | 'all_inclusive' | 'additional' | 'travel';
  ownerModelId?: string | null;
  sourceProgramId?: string | null;
  name: string;
  russianName: string | null;
  description: string | null;
  price: string | null;
  priceFrom: boolean;
  priceLabel: string | null;
  durationMinutes: number | null;
  mastersCount: number | null;
  sections: ModelProgramSection[] | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ModelProfile {
  id: string;
  userId: string | null;
  managerId: string | null;
  managerCommissionRate: string | null;
  platformCommissionRate: string | null;
  displayName: string;
  slug: string | null;
  biography: string | null;
  verificationStatus: 'pending' | 'video_required' | 'document_required' | 'verified' | 'rejected';
  verificationRejectionReason?: string | null;
  eliteStatus: boolean;
  isPublished: boolean;
  mainPhotoUrl: string | null;
  rateHourly: string | null;
  rateOvernight: string | null;
  availabilityStatus: 'offline' | 'online' | 'in_shift' | 'busy';
  operatorUserId?: string | null;
  operatorTelegramAccountId?: string | null;
  physicalAttributes: {
    age?: number;
    height?: number;
    weight?: number;
    bustSize?: number;
    bustType?: 'natural' | 'silicone';
    bodyType?: 'slim' | 'normal' | 'curvy' | 'bbw' | 'pear' | 'fit';
    temperament?: 'gentle' | 'active' | 'adaptable';
    sexuality?: 'active' | 'passive' | 'universal';
    hairColor?: string;
    eyeColor?: string;
    city?: string;
    country?: string;
    district?: string;
    metro?: string;
  } | null;
  languages: string[] | null;
  psychotypeTags: string[] | null;
  /** Заполняется в GET /models/me и публичном GET /models/:slug. */
  programs?: ModelProgram[];
  ratingReliability: string;
  totalMeetings: number;
  totalCancellations: number;
  contactTelegram: string | null;
  contactPhone: string | null;
  contactWhatsapp: string | null;
  contactMax: string | null;
  contactEmail: string | null;
  /** Анкета на сайте, но без контактов (скрыта администрацией до ручного открытия). */
  contactsHidden?: boolean;
  videoWalkthroughUrl: string | null;
  nextAvailableAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ModelStats {
  views: {
    total: number;
    last7Days: number;
    last30Days: number;
    daily: { date: string; count: number }[];
  };
  favorites: {
    current: number;
    added7Days: number;
    added30Days: number;
  };
  contacts: {
    total7Days: number;
    total30Days: number;
    byChannel: Record<ModelContactChannel, number>;
  };
}

interface ManagerModelStat {
  id: string;
  displayName: string;
  slug: string | null;
  mainPhotoUrl: string | null;
  views: { total: number; last7Days: number; last30Days: number };
  favorites: { current: number; added7Days: number; added30Days: number };
  contacts: { total7Days: number; total30Days: number };
}

interface ManagerStats {
  modelsCount: number;
  totals: {
    views: { total: number; last7Days: number; last30Days: number };
    favorites: { current: number; added7Days: number; added30Days: number };
    contacts: { total7Days: number; total30Days: number; byChannel: Record<ModelContactChannel, number> };
  };
  models: ManagerModelStat[];
}

interface AdminOverview {
  generatedAt: string;
  balances: {
    cashTotalKopecks: number;
    bonusTotalKopecks: number;
    depositedTotalKopecks: number;
    spentTotalKopecks: number;
    hourBankTotal: number;
  };
  revenue: {
    todayKopecks: number;
    last7dKopecks: number;
    last30dKopecks: number;
    placementKopecks: number;
    hourPackagesKopecks: number;
    boostsKopecks: number;
  };
  topups: { succeededCount: number; pendingCount: number };
  models: {
    total: number;
    verified: number;
    pendingVerification: number;
    published: number;
    liveNow: number;
    paidAhead: number;
    expiredPublished: number;
    homeBoosts: number;
    catalogBoosts: number;
  };
  pendingMedia: number;
  supportUnreadThreads: number;
  recentTransactions: Array<{
    id: string;
    type: string;
    amountKopecks: number;
    hourDelta: number;
    balanceAfterKopecks: number;
    description: string;
    createdAt: string;
    login: string | null;
    displayName: string | null;
  }>;
  attention: Array<{
    id: string;
    displayName: string;
    slug: string | null;
    verificationStatus: string;
    isPublished: boolean;
    mainPhotoUrl: string | null;
    reason: 'verification' | 'expired';
  }>;
}

export type {
  CatalogPreviewRow,
  Profile,
  CreateProfilePayload,
  ModelProfile,
  ModelProgram,
  ModelProgramSection,
  PhysicalAttributes,
  ModelStats,
  ManagerModelStat,
  ManagerStats,
  AdminOverview,
};
