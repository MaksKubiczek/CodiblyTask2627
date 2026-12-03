import { Module } from '@nestjs/common';
import { ChargersController } from './chargers.controller.js';
import { ChargersService } from './chargers.service.js';

@Module({
  controllers: [ChargersController],
  providers: [ChargersService],
  exports: [ChargersService],
})
export class ChargersModule {}
