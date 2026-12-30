import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  CodeAccessSchema,
  CodeAccountsSchema,
  CodeActionResultSchema,
  CodeSignInSessionSchema,
  CodeSignOutSchema,
  CodeTokenSignInSchema,
  CodeToolNameSchema,
  CodeToolSchema,
  GITHUB_REPOSITORY_PATTERN,
  GithubLoginSchema,
  ResolveCodeAccountsSchema,
  ResolvedCodeAccountsSchema,
  StartCodeSignInSchema,
} from '../code-accounts.types';

export class CodeAccountsDto extends createZodDto(CodeAccountsSchema) {}

export class CodeDefaultAccountDto extends createZodDto(
  z.object({ github: GithubLoginSchema.nullable() }),
) {}

export class CodeAccessQueryDto extends createZodDto(
  z.object({
    repository: z.string().max(200).regex(GITHUB_REPOSITORY_PATTERN),
  }),
) {}

export class CodeAccessDto extends createZodDto(CodeAccessSchema) {}

export class ResolveCodeAccountsDto extends createZodDto(
  z.object({ target: ResolveCodeAccountsSchema }),
) {}

export class ResolvedCodeAccountsDto extends createZodDto(
  ResolvedCodeAccountsSchema,
) {}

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
