import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import {
  ProfileIdentityDto,
  type ProfileIdentityWire,
} from '../dto/profile-identity.dto';
import { ProfileIdentityService } from '../services/profile-identity.service';

/** Which Geniro this is: a Mac that opens a server's window checks it before sending anything. */
@Controller('v1/profile-identity')
@ApiTags('agents')
@ApiBearerAuth()
export class ProfileIdentityController {
  constructor(private readonly identity: ProfileIdentityService) {}

  @Get()
  @ApiOperation({ operationId: 'getProfileIdentity' })
  @ZodResponse({ status: 200, type: ProfileIdentityDto })
  async read(): Promise<ProfileIdentityWire> {
    return { id: await this.identity.ownId() };
  }
}
