/**
 * Пункты мобильного меню публичного сайта (реальные маршруты).
 */

export type MobileNavIcon =
  | 'home'
  | 'about'
  | 'models'
  | 'contacts'
  | 'help'
  | 'dashboard'
  | 'login'
  | 'heart';

export interface PublicMobileNavItem {
  href: string;
  label: string;
  icon: MobileNavIcon;
  /** Открыть виджет чата поддержки вместо перехода по href. */
  action?: 'support';
}

export function buildPublicMobileNavItems(
  user: { email: string; role: string } | null,
  massageMode = false,
  catalogClosed = false,
): PublicMobileNavItem[] {
  const core: PublicMobileNavItem[] = massageMode
    ? [
        { href: '/', label: 'О нас', icon: 'about' },
        { href: '/models', label: 'Мастера', icon: 'models' },
        { href: '#support', label: 'Поддержка', icon: 'contacts', action: 'support' },
      ]
    : [
        { href: '/#catalog', label: 'Каталог', icon: 'models' },
        { href: '/for-models', label: 'Для моделей', icon: 'dashboard' },
        { href: '/help', label: 'FAQ', icon: 'help' },
        { href: '#support', label: 'Поддержка', icon: 'contacts', action: 'support' },
      ];
  if (massageMode) {
    if (catalogClosed) core.push({ href: '#support', label: 'Запросить доступ', icon: 'login', action: 'support' });
    return core;
  }
  if (user) {
    const staff = user.role === 'admin' || user.role === 'manager';
    if (staff) {
      core.push({ href: '/dashboard', label: 'Панель', icon: 'dashboard' });
      core.push({ href: '/cabinet', label: 'Кабинет', icon: 'home' });
    } else {
      core.push({ href: '/cabinet', label: 'Кабинет', icon: 'dashboard' });
    }
  } else {
    core.push({ href: '/login', label: 'Войти', icon: 'login' });
  }
  return core;
}
