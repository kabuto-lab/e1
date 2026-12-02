import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsString, IsUUID, Length } from 'class-validator';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Role, Roles, RolesGuard } from '../auth/guards/roles.guard';
import { Throttle } from '../security/rate-limit.config';
import { SUPPORT_SESSION_SECONDS, SupportChatService } from './support-chat.service';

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

export function assertSupportOrigin(origin: string | undefined, production: boolean, localOrigin?: string): void {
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
  }
  if (!origin || !allowed.has(origin)) throw new ForbiddenException('Откройте чат на сайте MyMuse и повторите запрос.');
}

export class SendSupportMessageDto {
  @IsUUID()
  clientMessageId: string;

  @IsString()
  @Length(1, 2000)
  text: string;
}

@Controller('support-chat')
export class SupportChatController {
  constructor(private readonly service: SupportChatService, private readonly config: ConfigService) {}

  private production() { return this.config.get<string>('NODE_ENV') === 'production'; }
  private cookie(req: Request) { return readSupportCookie(req.headers.cookie, supportCookieName(this.production())); }
  private origin(req: Request) { assertSupportOrigin(req.headers.origin, this.production(), this.config.get<string>('FRONTEND_URL')); }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  status() { return this.service.getPublicStatus(); }

  @Post('session')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  async session(@Req() req: Request, @Res({ passthrough: true }) response: Response) {
    this.origin(req);
    const { token, ...result } = await this.service.openSession(this.cookie(req));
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
