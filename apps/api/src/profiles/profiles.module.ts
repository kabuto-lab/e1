/**
 * Profiles Module
 * Manages model profiles and media files
 */

import { Module } from '@nestjs/common';
import { AuthGuardsModule } from '../auth/guards/auth-guards.module';
import { EmployeesModule } from '../employees/employees.module';
import { ModelsModule } from '../models/models.module';
import { ProfilesController } from './profiles.controller';
import { ProfilesService } from './profiles.service';
import { MinioService } from './minio.service';

@Module({
  imports: [AuthGuardsModule, EmployeesModule, ModelsModule],
  controllers: [ProfilesController],
  providers: [ProfilesService, MinioService],
  exports: [ProfilesService, MinioService],
})
export class ProfilesModule {}
