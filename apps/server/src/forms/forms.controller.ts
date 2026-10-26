import { Controller, Get, Post, Put, Delete, Body, Param } from '@nestjs/common';
import { FormsService } from './forms.service';
import { ApiBody } from '@nestjs/swagger'; // 1. 引入 ApiBody

@Controller('api/forms')
export class FormsController {
  constructor(private readonly formsService: FormsService) {}

  @Post()
  @ApiBody({ // 2. 加上这个装饰器告诉 Swagger 参数长什么样
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: '设备借用申请' },
        dslJson: { type: 'object', example: { fields: [] } },
      },
    },
  })
  create(@Body() body: { name: string; dslJson: any }) {
    return this.formsService.create(body);
  }

  @Get()
  findAll() {
    return this.formsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.formsService.findOne(+id);
  }

  @Put(':id')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: '更新后的名字' },
        dslJson: { type: 'object', example: { fields: [] } },
      },
    },
  })
  update(@Param('id') id: string, @Body() body: { name?: string; dslJson?: any }) {
    return this.formsService.update(+id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.formsService.remove(+id);
  }
}