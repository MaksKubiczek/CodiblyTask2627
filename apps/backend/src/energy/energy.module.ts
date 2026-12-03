import { Module } from '@nestjs/common';
import { CarbonIntensityClient } from './carbon-intensity.client.js';
import { EnergyController } from './energy.controller.js';
import { EnergyService } from './energy.service.js';

@Module({
  controllers: [EnergyController],
  providers: [EnergyService, CarbonIntensityClient],
  exports: [EnergyService],
})
export class EnergyModule {}
