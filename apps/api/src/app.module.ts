/**
 * Корневой модуль NestJS: подключает конфиг, БД, доменные модули и ограничение частоты запросов.
 *
 * Порядок загрузки: ConfigModule (читает .env из корня репозитория) → DatabaseModule (провайдер DRIZZLE)
 * → модули с контроллерами (HTTP-маршруты вешаются на приложение в main.ts).
 *
 * Поток запроса: HTTP → Controller → Service → @Inject('DRIZZLE') → PostgreSQL;
 * файлы профилей: Profiles/Media → presigned URL → клиент грузит в MinIO → confirm → снова API/БД.
 *
 * Карта проекта: docs/CODEBASE_GUIDE.md
 */

import { existsSync } from 'fs';
import { resolve } from 'path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { ModelsModule } from './models/models.module';
import { ModelStatsModule } from './model-stats/model-stats.module';
import { ClientsModule } from './clients/clients.module';
import { BlacklistModule } from './blacklist/blacklist.module';
import { MediaModule } from './media/media.module';
import { ProfilesModule } from './profiles/profiles.module';
import { SettingsModule } from './settings/settings.module';
import { ContactModule } from './contact/contact.module';
import { BotModule } from './bot/bot.module';
import { CmsModule } from './cms/cms.module';
import { ManagersModule } from './managers/managers.module';
import { MessagesModule } from './messages/messages.module';
import { MassageModule } from './massage/massage.module';
import { EmployeesModule } from './employees/employees.module';
import { SupportChatModule } from './support-chat/support-chat.module';
import { WalletModule } from './wallet/wallet.module';
import { PlacementModule } from './placement/placement.module';
import { BoostsModule } from './boosts/boosts.module';
import { ReviewsModule } from './reviews/reviews.module';
import { ArticlesModule } from './articles/articles.module';

// Security modules
import { AuthGuardsModule } from './auth/guards/auth-guards.module';
import { RateLimitModule } from './security/rate-limit.config';

/** Как loadRepositoryEnvFile в main.ts: первый найденный .env при подъёме от cwd (PM2: корень репозитория). */
function resolveEnvFilePath(): string {
  const cwd = process.cwd();
  for (let depth = 0; depth < 8; depth++) {
    const base = depth === 0 ? cwd : resolve(cwd, ...Array(depth).fill('..'));
    const envPath = resolve(base, '.env');
    if (existsSync(envPath)) return envPath;
  }
  return resolve(cwd, '.env');
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolveEnvFilePath(),
    }),
    DatabaseModule,
    HealthModule,
    UsersModule,
    AuthModule,
    AuthGuardsModule,
    RateLimitModule,
    ModelsModule,
    ModelStatsModule,
    ClientsModule,
    BlacklistModule,
    MediaModule,
    ProfilesModule,
    SettingsModule,
    ContactModule,
    BotModule,
    CmsModule,
    ManagersModule,
    MessagesModule,
    MassageModule,
    EmployeesModule,
    SupportChatModule,
    WalletModule,
    PlacementModule,
    BoostsModule,
    ReviewsModule,
    ArticlesModule,
  ],
})
export class AppModule {}
