import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from '../common/clock.js';
import { CarbonIntensityClient } from './carbon-intensity.client.js';
import { EnergyController } from './energy.controller.js';
import { EnergyService } from './energy.service.js';

@Module({
  controllers: [EnergyController],
  providers: [EnergyService, CarbonIntensityClient, { provide: CLOCK, useValue: systemClock }],
  exports: [EnergyService],
})
export class EnergyModule {}
