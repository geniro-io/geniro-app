import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  CodeAccountsSchema,
  CodeActionResultSchema,
  CodeSignInSessionSchema,
  CodeSignOutSchema,
  CodeTokenSignInSchema,
  CodeToolNameSchema,
  CodeToolSchema,
  StartCodeSignInSchema,
} from '../code-accounts.types';

export class CodeAccountsDto extends createZodDto(CodeAccountsSchema) {}

export class StartCodeSignInDto extends createZodDto(
  z.object({ target: StartCodeSignInSchema }),
) {}

export class CodeSignInSessionDto extends createZodDto(
  CodeSignInSessionSchema,
) {}

export class CodeTokenSignInDto extends createZodDto(CodeTokenSignInSchema) {}

export class CodeSignOutDto extends createZodDto(
  z.object({ target: CodeSignOutSchema }),
) {}

export class CodeActionResultDto extends createZodDto(CodeActionResultSchema) {}

export class CodeToolParamsDto extends createZodDto(
  z.object({ tool: CodeToolNameSchema }),
) {}

export class CodeToolInstallDto extends createZodDto(
  z.object({ tool: CodeToolSchema }),
) {}
