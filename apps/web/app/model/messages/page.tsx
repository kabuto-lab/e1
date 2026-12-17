'use client';

import { useAuth } from '@/components/AuthProvider';
import ChatPanel from '@/components/ChatPanel';

export default function ModelMessagesPage() {
  const { user } = useAuth();

  if (!user) return null;

  return (
    <ChatPanel currentUserId={user.id} mc adminOnly />
  );
}
