import { Controller, Get, Param, Query } from '@nestjs/common';
import { uuidParam } from '../common/uuid-param.js';
import { ChargersService } from './chargers.service.js';
import type { AvailabilityResponse, ChargerDto, OccupancyResponse } from './chargers.types.js';
import { AvailabilityQuery } from './dto/availability.query.js';
import { OccupancyQuery } from './dto/occupancy.query.js';

@Controller('chargers')
export class ChargersController {
  constructor(private readonly chargers: ChargersService) {}

  @Get()
  list(): Promise<ChargerDto[]> {
    return this.chargers.list();
  }

  /** Which chargers are free for a time slot. Declared before ':id' so "availability" is not read as an id. */
  @Get('availability')
  availability(@Query() query: AvailabilityQuery): Promise<AvailabilityResponse> {
    return this.chargers.availability(query.startsAt, query.hours);
  }

  @Get(':id')
  get(@Param('id', uuidParam('id')) id: string): Promise<ChargerDto> {
    return this.chargers.get(id);
  }

  /** Reserved slots of the charger in [from, to) (default: the next 7 days). */
  @Get(':id/occupancy')
  occupancy(@Param('id', uuidParam('id')) id: string, @Query() query: OccupancyQuery): Promise<OccupancyResponse> {
    return this.chargers.occupancy(id, query.from, query.to);
  }
}
