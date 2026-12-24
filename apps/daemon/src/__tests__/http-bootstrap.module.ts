import { Global, Logger, Module } from '@nestjs/common';
import {
  AppBootstrapperConfigService,
  DefaultLogger,
  Logger as AppLogger,
} from '@packages/common';

/** What `HttpServerModule` takes from the app's bootstrapper, for a spec that serves one controller over HTTP. */
@Global()
@Module({
  providers: [
    { provide: DefaultLogger, useValue: new Logger() },
    { provide: AppLogger, useValue: new Logger() },
    { provide: AppBootstrapperConfigService, useValue: {} },
  ],
  exports: [DefaultLogger, AppLogger, AppBootstrapperConfigService],
})
export class HttpBootstrapModule {}
