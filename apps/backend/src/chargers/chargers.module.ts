import { Module } from '@nestjs/common';
import { ChargersController } from './chargers.controller.js';
import { ChargersService } from './chargers.service.js';
import { StationsController } from './stations.controller.js';

@Module({
  controllers: [ChargersController, StationsController],
  providers: [ChargersService],
  exports: [ChargersService],
})
export class ChargersModule {}
