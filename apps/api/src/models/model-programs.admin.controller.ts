/**
 * Админ CRUD общего справочника программ и дополнительных услуг (model_programs).
 * Публичное чтение каталога остаётся на GET /models/program-catalog.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ModelsService } from './models.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';
import type { ModelProgram, ModelProgramCategory, ModelProgramKind } from '@escort/db';

const PROGRAM_KINDS: ModelProgramKind[] = ['program', 'addon'];
const PROGRAM_CATEGORIES: ModelProgramCategory[] = [
  'hourly',
  '90_minutes',
  '120_minutes',
  'vip',
  'consumption',
  'all_inclusive',
  'additional',
  'travel',
];

class ProgramSectionDto {
  @IsString() @Length(1, 255) title: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1440) durationMinutes?: number;
  @IsArray() @IsString({ each: true }) @ArrayMaxSize(50) items: string[];
}

class CreateModelProgramDto {
  @IsString()
  @Length(1, 100)
  @Matches(/^[a-z0-9-]+$/, { message: 'slug: только латиница, цифры и дефисы' })
  slug: string;

  @IsIn(PROGRAM_KINDS) kind: ModelProgramKind;
  @IsIn(PROGRAM_CATEGORIES) category: ModelProgramCategory;

  @IsString() @Length(1, 150) name: string;
  @IsOptional() @IsString() @Length(0, 150) russianName?: string;
  @IsOptional() @IsString() @Length(0, 2000) description?: string;

  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) price?: number;
  @IsOptional() @IsBoolean() priceFrom?: boolean;
  @IsOptional() @IsString() @Length(0, 255) priceLabel?: string;

  @IsOptional() @IsNumber() @Min(0) @Max(1440) durationMinutes?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) mastersCount?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ProgramSectionDto)
  sections?: ProgramSectionDto[];

  @IsOptional() @IsNumber() sortOrder?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class UpdateModelProgramDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  @Matches(/^[a-z0-9-]+$/, { message: 'slug: только латиница, цифры и дефисы' })
  slug?: string;

  @IsOptional() @IsIn(PROGRAM_KINDS) kind?: ModelProgramKind;
  @IsOptional() @IsIn(PROGRAM_CATEGORIES) category?: ModelProgramCategory;

  @IsOptional() @IsString() @Length(1, 150) name?: string;
  @IsOptional() @IsString() @Length(0, 150) russianName?: string | null;
  @IsOptional() @IsString() @Length(0, 2000) description?: string | null;

  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) price?: number | null;
  @IsOptional() @IsBoolean() priceFrom?: boolean;
  @IsOptional() @IsString() @Length(0, 255) priceLabel?: string | null;

  @IsOptional() @IsNumber() @Min(0) @Max(1440) durationMinutes?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) mastersCount?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ProgramSectionDto)
  sections?: ProgramSectionDto[] | null;

  @IsOptional() @IsNumber() sortOrder?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@ApiTags('admin-model-programs')
@Controller('admin/model-programs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MODERATOR)
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class AdminModelProgramsController {
  constructor(private readonly modelsService: ModelsService) {}

  @Get()
  @ApiOperation({ summary: 'Весь справочник программ/допуслуг, включая неактивные' })
  async list(): Promise<ModelProgram[]> {
    return this.modelsService.listProgramsAdmin();
  }

  @Post()
  @ApiOperation({ summary: 'Создать позицию справочника' })
  async create(@Body() body: CreateModelProgramDto): Promise<ModelProgram> {
    return this.modelsService.createProgram(body);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Обновить позицию справочника' })
  async update(@Param('id') id: string, @Body() body: UpdateModelProgramDto): Promise<ModelProgram> {
    return this.modelsService.updateProgram(id, body as Partial<ModelProgram> & { price?: number | null });
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Удалить позицию справочника' })
  async remove(@Param('id') id: string): Promise<void> {
    return this.modelsService.deleteProgram(id);
  }
}
