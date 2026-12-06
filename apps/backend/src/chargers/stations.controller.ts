import { Controller, Get } from '@nestjs/common';
import { ChargersService } from './chargers.service.js';
import type { StationDto } from './chargers.types.js';

/** Charging stations (sites) with their charging points; a reservation books one point. */
@Controller('stations')
export class StationsController {
  constructor(private readonly chargers: ChargersService) {}

  @Get()
  list(): Promise<StationDto[]> {
    return this.chargers.stations();
  }
}
