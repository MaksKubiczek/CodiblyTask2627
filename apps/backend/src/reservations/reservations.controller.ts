import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ClientId } from '../common/client-id.js';
import { uuidParam } from '../common/uuid-param.js';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import { ReservationsService } from './reservations.service.js';
import type { ReservationDto } from './reservations.types.js';

/** Reservations of the calling client, identified by the X-Client-Id header. */
@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get()
  list(@ClientId() clientId: string): Promise<ReservationDto[]> {
    return this.reservations.listForOwner(clientId);
  }

  @Post()
  create(@ClientId() clientId: string, @Body() dto: CreateReservationDto): Promise<ReservationDto> {
    return this.reservations.create(clientId, dto);
  }

  /** Cancels (soft-deletes) the reservation; it stays in the list as CANCELLED. */
  @Delete(':id')
  cancel(@ClientId() clientId: string, @Param('id', uuidParam('id')) id: string): Promise<ReservationDto> {
    return this.reservations.cancel(clientId, id);
  }
}
