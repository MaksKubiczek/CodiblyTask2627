import { Body, Controller, Delete, Get, HttpStatus, Param, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ClientId } from '../common/client-id.js';
import { IdempotencyKey, IDEMPOTENT_REPLAYED_HEADER } from '../common/http/idempotency-key.js';
import { uuidParam } from '../common/uuid-param.js';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import { RescheduleReservationDto } from './dto/reschedule-reservation.dto.js';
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

  /**
   * 201 with the new reservation; 200 with `Idempotent-Replayed: true` when the
   * same Idempotency-Key already created it (e.g. a double click).
   */
  @Post()
  async create(
    @ClientId() clientId: string,
    @IdempotencyKey() idempotencyKey: string | undefined,
    @Body() dto: CreateReservationDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReservationDto> {
    const { reservation, replayed } = await this.reservations.create(clientId, dto, idempotencyKey);
    if (replayed) {
      response.status(HttpStatus.OK).setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return reservation;
  }

  /** Moves an upcoming reservation to another time and/or charger, atomically. */
  @Patch(':id')
  reschedule(
    @ClientId() clientId: string,
    @Param('id', uuidParam('id')) id: string,
    @Body() dto: RescheduleReservationDto,
  ): Promise<ReservationDto> {
    return this.reservations.reschedule(clientId, id, dto);
  }

  /** Cancels (soft-deletes) the reservation; it stays in the list as CANCELLED. */
  @Delete(':id')
  cancel(@ClientId() clientId: string, @Param('id', uuidParam('id')) id: string): Promise<ReservationDto> {
    return this.reservations.cancel(clientId, id);
  }
}
