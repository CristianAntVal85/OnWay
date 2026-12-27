import { Global, Module, type DynamicModule } from '@nestjs/common';
import { DEMO_MODE } from './config.js';

/** Provides `DEMO_MODE` to every module; `main.ts` and the worker read it from the environment. */
@Global()
@Module({})
export class DemoModule {
  static register(demoMode = false): DynamicModule {
    return { module: DemoModule, providers: [{ provide: DEMO_MODE, useValue: demoMode }], exports: [DEMO_MODE] };
  }
}
