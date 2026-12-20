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
import {
  AccountsService,
  type CatalogInput,
  type UserInput,
} from './accounts.service';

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

  /** R18：角色列表（同时挂 /api/roles 与 /api/users/roles，兼容两种调用） */
  @Get('roles')
  listRoles() {
    return this.accountsService.listRoles();
  }

  @Get('users/roles')
  listUserRoles() {
    return this.accountsService.listRoles();
  }

  @Post('roles')
  createRole(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: CatalogInput,
  ) {
    return this.accountsService.createRole(actor, body);
  }

  @Put('roles/:id')
  updateRole(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: CatalogInput,
  ) {
    return this.accountsService.updateRole(actor, id, body);
  }

  @Delete('roles/:id')
  deleteRole(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.accountsService.deleteRole(actor, id);
  }

  @Get('assignee-sources')
  listAssigneeSources() {
    return this.accountsService.listAssigneeSources();
  }

  @Post('assignee-sources')
  createAssigneeSource(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: CatalogInput,
  ) {
    return this.accountsService.createAssigneeSource(actor, body);
  }

  @Put('assignee-sources/:id')
  updateAssigneeSource(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: CatalogInput,
  ) {
    return this.accountsService.updateAssigneeSource(actor, id, body);
  }

  @Delete('assignee-sources/:id')
  deleteAssigneeSource(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.accountsService.deleteAssigneeSource(actor, id);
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
  removeUser(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    // R18/FT-19：无引用 → 物理删除；有历史引用 → 409 拒绝删除（记录与引用保留，可另行停用）
    return this.accountsService.removeUser(actor, id);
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
