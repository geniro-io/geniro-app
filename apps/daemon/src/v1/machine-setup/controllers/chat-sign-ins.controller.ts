import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  BeginChatSignInDto,
  CancelChatSignInDto,
  ChatSignInCodeDto,
} from '../dto/machine-setup.dto';
import { ChatSignIns } from '../services/chat-sign-ins.service';

/**
 * Signs in an agent of a chat on the machine the chat runs on, from any device
 * of the user's: all of a machine's setup a paired device may press.
 */
@Controller('v1/chats/:runId/sign-ins')
@ApiTags('machineSetup')
@ApiBearerAuth()
export class ChatSignInsController {
  constructor(private readonly signIns: ChatSignIns) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({ operationId: 'beginChatSignIn' })
  begin(
    @Param('runId') runId: string,
    @Body() body: BeginChatSignInDto,
  ): Promise<void> {
    return this.signIns.begin(runId, body);
  }

  @Post('code')
  @HttpCode(204)
  @ApiOperation({ operationId: 'giveChatSignInCode' })
  giveCode(
    @Param('runId') runId: string,
    @Body() body: ChatSignInCodeDto,
  ): Promise<void> {
    return this.signIns.giveCode(runId, body);
  }

  @Post('cancel')
  @HttpCode(204)
  @ApiOperation({ operationId: 'cancelChatSignIn' })
  cancel(
    @Param('runId') runId: string,
    @Body() body: CancelChatSignInDto,
  ): Promise<void> {
    return this.signIns.cancel(runId, body);
  }
}
