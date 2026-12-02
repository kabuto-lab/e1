import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { SupportChatService } from './support-chat.service';

/** Dedicated support bearer only. Service and Store retain their own boundary checks. */
@Injectable()
export class SupportOperatorGuard implements CanActivate {
  constructor(private readonly service: SupportChatService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await this.service.requireOperator(context.switchToHttp().getRequest().headers.authorization);
    return true;
  }
}
