import { Global, Module } from '@nestjs/common';
import { CLOCK, systemClock } from './clock.js';

/** Cross-cutting providers available to every module. */
@Global()
@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }],
  exports: [CLOCK],
})
export class CommonModule {}
