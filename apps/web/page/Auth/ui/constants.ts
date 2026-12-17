import { Mail, MessageCircle, Phone, Send } from 'lucide-react';
import type { ComponentType } from 'react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';

const CONTACT_METHOD_LABELS: Record<string, string> = {
    phone: 'Телефон',
    telegram: 'Telegram',
    email: 'E-mail',
    whatsapp: 'WhatsApp',
    max: 'MAX',
};

const CONTACT_METHOD_PLACEHOLDERS: Record<string, string> = {
    phone: '+79001234567',
    telegram: '@username',
    email: 'your@email.com',
    whatsapp: '+79001234567',
    max: 'https://max.ru/… или @username',
};

const CONTACT_METHOD_ICONS: Record<string, ComponentType<{ className?: string; strokeWidth?: number }>> = {
    phone: Phone,
    telegram: Send,
    email: Mail,
    whatsapp: WhatsAppIcon,
    max: MessageCircle,
};

export { CONTACT_METHOD_LABELS, CONTACT_METHOD_PLACEHOLDERS, CONTACT_METHOD_ICONS };
