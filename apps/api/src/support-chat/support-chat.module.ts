import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import { AuthGuardsModule } from '../auth/guards/auth-guards.module';
import { SupportChatController } from './support-chat.controller';
import { SupportChatService } from './support-chat.service';
import { SupportChatStore } from './support-chat.store';
import { SupportOperatorGuard } from './support-operator.guard';

@Module({
  imports: [ConfigModule, AuthGuardsModule],
  controllers: [SupportChatController],
  providers: [SupportChatStore, SupportChatService, SupportOperatorGuard],
  exports: [SupportChatService],
})
export class SupportChatModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Apply before validation/guards so denied or throttled requests also cannot be cached.
    consumer.apply((_request: Request, response: Response, next: NextFunction) => {
      response.setHeader('Cache-Control', 'no-store');
      next();
    }).forRoutes(SupportChatController);
  }
}
