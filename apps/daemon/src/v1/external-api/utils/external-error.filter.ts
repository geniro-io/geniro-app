import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  Logger,
} from '@nestjs/common';
import { BaseException, ValidationException } from '@packages/common';
import type { FastifyReply } from 'fastify';

/** Every refusal of the external API in its one shape, `{error: {code, message}}`, whoever raised it. */
@Catch()
export class ExternalErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ExternalErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const { status, code, message } = this.errorOf(exception);
    if (reply.raw.headersSent) {
      reply.raw.destroy();
      return;
    }
    void reply.status(status).send({ error: { code, message } });
  }

  private errorOf(exception: unknown): {
    status: number;
    code: string;
    message: string;
  } {
    if (exception instanceof ValidationException) {
      const { fields } = BaseException.getExceptionData(exception);
      return {
        status: 400,
        code: 'INVALID_REQUEST',
        message: fields
          .map(({ path, message }) =>
            path === '' ? message : `${path}: ${message}`,
          )
          .join('; '),
      };
    }
    const { statusCode, code, message } = BaseException.getExceptionData(
      exception instanceof Error ? exception : new Error(String(exception)),
    );
    if (statusCode >= 500) {
      this.logger.error(exception);
      return {
        status: statusCode,
        code: 'INTERNAL_ERROR',
        message: 'Geniro could not do this. Its log says why',
      };
    }
    return { status: statusCode, code, message };
  }
}
