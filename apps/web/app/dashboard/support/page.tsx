'use client';

import { ProtectedRoute } from '@/components/ProtectedRoute';
import { DashboardSupportInbox } from '@/components/DashboardSupportInbox';

export default function DashboardSupportPage() {
  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator', 'manager']} redirectOnRoleMismatch="/dashboard">
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Поддержка</h1>
          <p className="mt-1 font-body text-sm text-white/40">
            Обращения посетителей, моделей и клиентов из чата на сайте.
          </p>
        </div>
        <DashboardSupportInbox />
      </div>
    </ProtectedRoute>
  );
}
