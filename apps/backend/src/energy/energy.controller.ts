import { Controller, Get, Query } from '@nestjs/common';
import { ChargingWindowQuery } from './dto/charging-window.query.js';
import { WindowShareQuery } from './dto/window-share.query.js';
import { EnergyService } from './energy.service.js';
import type {
  ChargingWindowResponse,
  EnergyMixResponse,
  ForecastResponse,
  WindowShareResponse,
} from './energy.types.js';

@Controller('energy')
export class EnergyController {
  constructor(private readonly energy: EnergyService) {}

  /** Average generation mix and clean share for today, tomorrow and the day after. */
  @Get('mix')
  getMix(): Promise<EnergyMixResponse> {
    return this.energy.getDailyMix();
  }

  /** Cleanest charging window of `hours` full hours within the next 48 hours, or within one UK day (`date`). */
  @Get('charging-window')
  getChargingWindow(@Query() query: ChargingWindowQuery): Promise<ChargingWindowResponse> {
    return this.energy.getChargingWindow(query.hours, query.date);
  }

  /** Clean-energy share of a chosen window (e.g. the slot being booked), with the cleanest one for comparison. */
  @Get('window-share')
  getWindowShare(@Query() query: WindowShareQuery): Promise<WindowShareResponse> {
    return this.energy.getWindowShare(query.startsAt, query.hours);
  }

  /** Half-hourly clean share forecast (for charts). */
  @Get('forecast')
  getForecast(): Promise<ForecastResponse> {
    return this.energy.getForecastTimeline();
  }
}
