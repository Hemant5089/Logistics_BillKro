import { Module } from '@nestjs/common';
import { WeightDisputesController } from './weight-disputes.controller';
import { WeightDisputesService } from './weight-disputes.service';

@Module({
  controllers: [WeightDisputesController],
  providers: [WeightDisputesService],
})
export class WeightDisputesModule {}
