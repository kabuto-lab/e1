import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import type { Request, Response } from 'express';
import { JwtAuthGuard, type RequestWithUser } from '../auth/guards/jwt-auth.guard';
import { Role, Roles, RolesGuard } from '../auth/guards/roles.guard';
import { Throttle } from '../security/rate-limit.config';
import { SUPPORT_SESSION_SECONDS, SupportChatService } from './support-chat.service';
import { SupportOperatorGuard } from './support-operator.guard';

export function supportCookieName(production: boolean): string {
  return production ? '__Host-mymuse_support' : 'mymuse_support';
}

export function readSupportCookie(header: string | undefined, name: string): string | undefined {
  if (!header || header.length > 16 * 1024) return undefined;
  const found = header.split(';').map((part) => part.trim()).filter((part) => part.startsWith(name + '='));
  // Ambiguous duplicate cookies are rejected, rather than choosing an attacker-set value.
  if (found.length !== 1) return undefined;
  const value = found[0].slice(name.length + 1);
  return /^[a-f0-9]{48}$/.test(value) ? value : undefined;
}

export function assertSupportOrigin(origin: string | undefined, production: boolean, localOrigin?: string, extraOrigins?: string[]): void {
  const allowed = new Set(['https://mymuseclub.com', 'https://www.mymuseclub.com']);
  if (!production) {
    for (const host of ['localhost', '127.0.0.1']) {
      for (const port of ['3000', '3001', '3101']) allowed.add(`http://${host}:${port}`);
    }
    if (localOrigin) {
      try {
        const parsed = new URL(localOrigin);
        if (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)
            && !parsed.username && !parsed.password && !parsed.search && !parsed.hash && parsed.pathname === '/') allowed.add(parsed.origin);
      } catch { /* Invalid development configuration does not widen access. */ }
    }
    // Dev-туннели (например, ngrok): берём только явно перечисленные origin из ALLOWED_ORIGINS.
    for (const value of extraOrigins ?? []) {
      try {
        const parsed = new URL(value.trim());
        if ((parsed.protocol === 'https:' || parsed.protocol === 'http:')
            && !parsed.username && !parsed.password && !parsed.search && !parsed.hash && parsed.pathname === '/') allowed.add(parsed.origin);
      } catch { /* Ignore malformed entries. */ }
    }
  }
  if (!origin || !allowed.has(origin)) throw new ForbiddenException('Откройте чат на сайте MyMuse и повторите запрос.');
}

export class SendSupportMessageDto {
  @IsUUID()
  clientMessageId: unknown;

  @IsString()
  @Length(1, 2000)
  text: unknown;
}

export class SupportSessionDto {
  @IsOptional()
  @IsString()
  name?: unknown;
}

export class SupportOperatorAuthDto {
  @IsString()
  @Length(1, 16384)
  initData: unknown;
}

export class ReadSupportMessagesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  messageIds: string[];
}

@Controller('support-chat')
export class SupportChatController {
  constructor(private readonly service: SupportChatService, private readonly config: ConfigService) {}

  private production() { return this.config.get<string>('NODE_ENV') === 'production'; }
  private cookie(req: Request) { return readSupportCookie(req.headers.cookie, supportCookieName(this.production())); }
  private origin(req: Request) {
    const extra = (this.config.get<string>('ALLOWED_ORIGINS') ?? '').split(',').map((value) => value.trim()).filter(Boolean);
    assertSupportOrigin(req.headers.origin, this.production(), this.config.get<string>('FRONTEND_URL'), extra);
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  status() { return this.service.getPublicStatus(); }

  @Post('session')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  async session(@Req() req: Request, @Res({ passthrough: true }) response: Response, @Body() body?: SupportSessionDto) {
    this.origin(req);
    const { token, ...result } = await this.service.openSession(this.cookie(req), body?.name);
    if (token) response.cookie(supportCookieName(this.production()), token, {
      httpOnly: true, secure: this.production(), sameSite: 'strict', path: '/', maxAge: SUPPORT_SESSION_SECONDS * 1000,
    });
    return result;
  }

  @Get('messages')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 45, ttl: 60000 } })
  messages(@Req() req: Request) { return this.service.getMessages(this.cookie(req)); }

  @Post('messages')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  send(@Req() req: Request, @Body() body: SendSupportMessageDto) {
    this.origin(req);
    // Keep a defensive runtime shape check even when called without global validation.
    if (!body || typeof body.clientMessageId !== 'string' || typeof body.text !== 'string') throw new BadRequestException('Некорректное сообщение.');
    return this.service.sendMessage(this.cookie(req), body.clientMessageId, body.text);
  }

  @Post('operator/auth')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  operatorAuth(@Req() req: Request, @Body() body: SupportOperatorAuthDto) {
    this.origin(req);
    return this.service.authenticateOperator(body?.initData);
  }

  @Get('operator/threads')
  @UseGuards(SupportOperatorGuard)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  operatorThreads(@Req() req: Request, @Query('limit') limit?: string, @Query('cursor') cursor?: string, @Query('q') q?: string) {
    return this.service.operatorThreads(req.headers.authorization, limit, cursor, q);
  }

  @Get('operator/threads/:id/messages')
  @UseGuards(SupportOperatorGuard)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  operatorHistory(@Req() req: Request, @Param('id') id: string, @Query('before') before?: string, @Query('limit') limit?: string) {
    return this.service.operatorHistory(req.headers.authorization, id, before, limit);
  }

  @Post('operator/threads/:id/messages')
  @UseGuards(SupportOperatorGuard)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  operatorSend(@Req() req: Request, @Param('id') id: string, @Body() body: SendSupportMessageDto) {
    this.origin(req);
    return this.service.operatorSend(req.headers.authorization, id, body?.clientMessageId, body?.text);
  }

  @Post('operator/threads/:id/read')
  @UseGuards(SupportOperatorGuard)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  operatorRead(@Req() req: Request, @Param('id') id: string, @Body() body: ReadSupportMessagesDto) {
    this.origin(req);
    return this.service.operatorRead(req.headers.authorization, id, body?.messageIds);
  }

  @Get('staff/threads')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  staffThreads(@Query('limit') limit?: string, @Query('cursor') cursor?: string, @Query('q') q?: string) {
    return this.service.staffThreads(limit, cursor, q);
  }

  @Get('staff/threads/:id/messages')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  staffHistory(@Param('id') id: string, @Query('before') before?: string, @Query('limit') limit?: string) {
    return this.service.staffHistory('', id, before, limit);
  }

  @Post('staff/threads/:id/messages')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  staffSend(@Req() req: RequestWithUser, @Param('id') id: string, @Body() body: SendSupportMessageDto) {
    const user = req.user!;
    return this.service.staffSend(user.userId, user.email || 'Поддержка', id, body?.clientMessageId, body?.text);
  }

  @Post('staff/threads/:id/read')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  staffRead(@Req() req: RequestWithUser, @Param('id') id: string, @Body() body: ReadSupportMessagesDto) {
    const user = req.user!;
    return this.service.staffRead(user.userId, user.email || 'Поддержка', id, body?.messageIds);
  }

  @Get('staff/unread-count')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  staffUnreadCount() {
    return this.service.staffUnreadCount();
  }

  @Post('admin/operator-link')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  operatorLink(@Req() req: Request) {
    this.origin(req);
    return this.service.issueOperatorLink();
  }
}
