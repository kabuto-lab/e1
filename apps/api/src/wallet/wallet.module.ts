import { Module } from '@nestjs/common';
import { AuthGuardsModule } from '../auth/guards/auth-guards.module';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { AdminOverviewController } from './admin-overview.controller';
import { AdminOverviewService } from './admin-overview.service';

@Module({
  imports: [AuthGuardsModule],
  controllers: [WalletController, AdminOverviewController],
  providers: [WalletService, AdminOverviewService],
  exports: [WalletService],
})
export class WalletModule {}
