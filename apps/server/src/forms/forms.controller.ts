import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
} from '@nestjs/common';
import { FormsService } from './forms.service';
import { ApiBody } from '@nestjs/swagger';

interface FormBody {
  name?: string;
  dslJson?: Record<string, unknown>;
}

@Controller('api/forms')
export class FormsController {
  constructor(private readonly formsService: FormsService) {}

  @Post()
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: '设备借用申请' },
        dslJson: { type: 'object', example: { fields: [] } },
      },
    },
  })
  create(@Body() body: FormBody) {
    const pureBody = JSON.parse(JSON.stringify(body));
    return this.formsService.create(pureBody);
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
  update(@Param('id') id: string, @Body() body: FormBody) {
    const pureBody = JSON.parse(JSON.stringify(body));
    return this.formsService.update(+id, pureBody);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.formsService.remove(+id);
  }
}
