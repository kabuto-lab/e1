/**
 * Profiles Controller
 * HTTP endpoints for model profile management
 */

import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { ProfilesService } from './profiles.service';
import { ModelsService } from '../models/models.service';
import { toPublicModelProfile } from '../models/public-model.serializer';
import { CreateProfileDto, UpdateProfileDto, PublishProfileDto } from './dto/create-profile.dto';
import {
  GeneratePresignedUrlDto,
  ConfirmUploadDto,
  ModerateMediaDto,
  AssignMediaToModelDto,
} from './dto/media.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';

@ApiTags('Profiles')
@ApiBearerAuth()
@Controller('profiles')
export class ProfilesController {
  constructor(
    private readonly profilesService: ProfilesService,
    private readonly modelsService: ModelsService,
  ) {}

  // ============================================
  // PROFILE CRUD
  // ============================================

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Create new model profile' })
  @ApiResponse({ status: 201, description: 'Profile created successfully' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 409, description: 'Profile already exists' })
  async createProfile(
    @Request() req: any,
    @Body() createProfileDto: CreateProfileDto,
  ) {
    const userId = req.user?.userId;
    return this.profilesService.createProfile(userId, createProfileDto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get my profile' })
  async getMyProfile(@Request() req: any) {
    const userId = req.user?.userId;
    const profile = await this.profilesService.findByUserId(userId);

    if (!profile) {
      return { message: 'Profile not found', profile: null };
    }

    return profile;
  }

  /** До @Get(':id'), иначе часть стеков матчит «models» как :id и ломает медиа-лист. Только владелец или staff (включая верификационные файлы). */
  @Get('models/:modelId/media')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get profile media files (owner or staff)' })
  async getProfileMedia(@Param('modelId', ParseUUIDPipe) modelId: string, @Request() req: any) {
    const role = req.user?.role;
    if (role !== Role.ADMIN && role !== Role.MODERATOR) {
      await this.profilesService.verifyOwnership(modelId, req.user?.userId, role);
    }
    return this.profilesService.getProfileMedia(modelId);
  }

  @Get('slug/:slug')
  @ApiOperation({ summary: 'Get public profile by slug (verified, published, active placement)' })
  async getProfileBySlug(@Param('slug') slug: string) {
    const profile = await this.modelsService.findBySlugPublic(slug);
    if (!profile) {
      throw new NotFoundException('Model profile not found');
    }
    return toPublicModelProfile(profile);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get profile by ID (owner or staff)' })
  async getProfile(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    const role = req.user?.role;
    if (role !== Role.ADMIN && role !== Role.MODERATOR) {
      await this.profilesService.verifyOwnership(id, req.user?.userId, role);
    }
    const profile = await this.profilesService.findById(id);
    if (!profile) {
      throw new NotFoundException('Profile not found');
    }
    return profile;
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get catalog (admin - includes unpublished)' })
  async getCatalog(
    @Query('availabilityStatus') availabilityStatus?: string,
    @Query('eliteStatus') eliteStatus?: boolean,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
    @Query('orderBy') orderBy?: 'rating' | 'createdAt' | 'displayName',
    @Query('order') order?: 'asc' | 'desc',
    @Query('includeUnpublished') includeUnpublished?: string,
  ) {
    return this.profilesService.getCatalog({
      availabilityStatus,
      eliteStatus,
      limit: limit || 50,
      offset: offset || 0,
      orderBy,
      order,
      includeUnpublished: includeUnpublished === 'true',
    });
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update profile' })
  async updateProfile(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateProfileDto: UpdateProfileDto,
  ) {
    await this.profilesService.verifyOwnership(id, req.user?.userId, req.user?.role);
    return this.profilesService.updateProfile(id, updateProfileDto);
  }

  @Put(':id/publish')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Publish/unpublish profile' })
  async togglePublication(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() publishDto: PublishProfileDto,
  ) {
    await this.profilesService.verifyOwnership(id, req.user?.userId, req.user?.role);
    return this.profilesService.togglePublication(id, publishDto.isPublished);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete profile' })
  async deleteProfile(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.profilesService.verifyOwnership(id, req.user?.userId, req.user?.role);
    await this.profilesService.deleteProfile(id);
  }

  // ============================================
  // MEDIA MANAGEMENT
  // ============================================

  @Get('media/my')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get all media for current user' })
  async getMyMedia(@Request() req: any) {
    return this.profilesService.getMediaByOwner(req.user?.userId, req.user?.role);
  }

  @Post('media/presigned')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN, Role.MODERATOR, Role.EMPLOYEE)
  @ApiOperation({ summary: 'Generate presigned URL for upload' })
  @ApiResponse({ status: 201, description: 'Presigned URL generated' })
  async generatePresignedUrl(
    @Request() req: any,
    @Body() generatePresignedUrlDto: GeneratePresignedUrlDto,
  ) {
    const userId = req.user?.userId;

    return this.profilesService.generatePresignedUrl(
      userId,
      generatePresignedUrlDto.fileName,
      generatePresignedUrlDto.mimeType,
      generatePresignedUrlDto.fileSize,
      generatePresignedUrlDto.modelId,
      req.user?.role,
    );
  }

  @Post('media/:id/confirm')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN, Role.MODERATOR, Role.EMPLOYEE)
  @ApiOperation({ summary: 'Confirm media upload' })
  async confirmUpload(
    @Request() req: any,
    @Param('id') mediaId: string,
    @Body() confirmUploadDto: ConfirmUploadDto,
  ) {
    return this.profilesService.confirmUpload(mediaId, confirmUploadDto, req.user?.userId, req.user?.role);
  }

  @Put('media/:id/set-main')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN, Role.MODERATOR, Role.EMPLOYEE)
  @ApiOperation({ summary: 'Set main photo for profile' })
  async setMainPhoto(
    @Request() req: any,
    @Param('id') mediaId: string,
    @Query('modelId', ParseUUIDPipe) modelId: string,
  ) {
    return this.profilesService.setMainPhoto(modelId, mediaId, req.user?.userId, req.user?.role);
  }

  @Put('media/:id/assign-to-model')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN, Role.MODERATOR, Role.EMPLOYEE)
  @ApiOperation({ summary: 'Attach existing media to model profile (media library)' })
  async assignMediaToModel(
    @Request() req: any,
    @Param('id') mediaId: string,
    @Body() body: AssignMediaToModelDto,
  ) {
    return this.profilesService.assignMediaToModel(
      mediaId,
      body.modelId,
      body.sortOrder,
      req.user?.userId,
      req.user?.role,
    );
  }

  @Put('media/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Approve media (moderation)' })
  async approveMedia(@Request() req: any, @Param('id') mediaId: string) {
    const moderatedBy = req.user?.userId;
    return this.profilesService.approveMedia(mediaId, moderatedBy, req.user?.role);
  }

  @Put('media/:id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Reject media (moderation)' })
  async rejectMedia(
    @Request() req: any,
    @Param('id') mediaId: string,
    @Body() moderateMediaDto: ModerateMediaDto,
  ) {
    const moderatedBy = req.user?.userId;
    return this.profilesService.rejectMedia(
      mediaId,
      moderateMediaDto.moderationReason || 'Content violates guidelines',
      moderatedBy,
      req.user?.role,
    );
  }

  @Delete('media/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN, Role.MODERATOR, Role.EMPLOYEE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete media file' })
  async deleteMedia(@Request() req: any, @Param('id') mediaId: string) {
    await this.profilesService.deleteMedia(mediaId, req.user?.userId, req.user?.role);
    return { message: 'Media deleted successfully' };
  }

  // ============================================
  // STATS
  // ============================================

  @Get('stats/overview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiOperation({ summary: 'Get profiles statistics' })
  async getStats() {
    return this.profilesService.getStats();
  }
}
