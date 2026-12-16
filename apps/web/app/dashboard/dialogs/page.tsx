'use client';

import { Suspense } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { DashboardDialogsPanel } from '@/components/dashboard/DashboardDialogsPanel';

export default function DashboardDialogsPage() {
  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator', 'manager', 'employee']} redirectOnRoleMismatch="/dashboard">
      <Suspense fallback={<div className="p-6 text-sm text-[#78716c]">Загрузка диалогов…</div>}>
        <DashboardDialogsPanel />
      </Suspense>
    </ProtectedRoute>
  );
}
