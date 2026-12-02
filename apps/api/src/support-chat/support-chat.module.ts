import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthGuardsModule } from '../auth/guards/auth-guards.module';
import { SupportChatController } from './support-chat.controller';
import { SupportChatService } from './support-chat.service';
import { SupportChatStore } from './support-chat.store';

@Module({
  imports: [ConfigModule, AuthGuardsModule],
  controllers: [SupportChatController],
  providers: [SupportChatStore, SupportChatService],
  exports: [SupportChatService],
})
export class SupportChatModule {}
