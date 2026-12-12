/**
 * Relations Index - объединяет все relations
 *
 * Примечание: Drizzle требует чтобы relations были определены
 * после всех таблиц, поэтому этот файл импортирует всё
 */

import { usersRelations } from './users';
import { clientProfilesRelations } from './client-profiles';
import { modelProfilesRelations } from './model-profiles';
import { mediaFilesRelations } from './media';
import { sessionsRelations } from './sessions';
import { telegramLinkTokensRelations } from './telegram-link-tokens';

export {
  usersRelations,
  clientProfilesRelations,
  modelProfilesRelations,
  mediaFilesRelations,
  sessionsRelations,
  telegramLinkTokensRelations,
};
