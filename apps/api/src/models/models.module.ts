/**
 * Models Module - каталог анкет + HTTP-модерация (очередь под /models/moderation/*).
 */

import { Module } from '@nestjs/common';
import { AuthGuardsModule } from '../auth/guards/auth-guards.module';
import { MediaModule } from '../media/media.module';
import { UsersModule } from '../users/users.module';
import { ModelsService } from './models.service';
import { ModelsController } from './models.controller';
import { AdminModelProgramsController } from './model-programs.admin.controller';
import { ModerationService } from '../moderation/moderation.service';
import { ModerationController } from '../moderation/moderation.controller';
import { TelegramRelayModule } from '../telegram-relay/telegram-relay.module';
import { EmployeesModule } from '../employees/employees.module';
import { BoostsModule } from '../boosts/boosts.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { SettingsService } from '../settings/settings.service';

@Module({
  imports: [AuthGuardsModule, MediaModule, UsersModule, TelegramRelayModule, EmployeesModule, BoostsModule, ReviewsModule],
  providers: [ModelsService, ModerationService, SettingsService],
  controllers: [ModelsController, AdminModelProgramsController, ModerationController],
  exports: [ModelsService],
})
export class ModelsModule {}
