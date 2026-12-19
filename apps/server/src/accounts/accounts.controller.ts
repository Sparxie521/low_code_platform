import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import { IdPipe } from '../common/id.pipe';
import { AccountsService, type UserInput } from './accounts.service';

@Controller('api')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Get('auth/me')
  me(
    @Headers('x-user-id') headerUserId?: string,
    @Query('userId') queryUserId?: string,
  ) {
    return this.accountsService.getMe(headerUserId || queryUserId);
  }

  @Get('users')
  listUsers() {
    return this.accountsService.listUsers();
  }

  @Post('users')
  createUser(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: UserInput,
  ) {
    return this.accountsService.createUser(actor, body);
  }

  @Put('users/:id')
  updateUser(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: UserInput,
  ) {
    return this.accountsService.updateUser(actor, id, body);
  }

  @Delete('users/:id')
  disableUser(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.accountsService.disableUser(actor, id);
  }

  @Get('departments')
  listDepartments() {
    return this.accountsService.listDepartments();
  }

  @Post('departments')
  createDepartment(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: { name?: string; code?: string },
  ) {
    return this.accountsService.createDepartment(actor, body);
  }

  @Put('departments/:id')
  updateDepartment(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: { name?: string; code?: string },
  ) {
    return this.accountsService.updateDepartment(actor, id, body);
  }

  @Delete('departments/:id')
  deleteDepartment(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.accountsService.deleteDepartment(actor, id);
  }
}
