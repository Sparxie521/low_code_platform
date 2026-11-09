import { Controller, Post, Body, Res } from '@nestjs/common';
import { CodegenService } from './codegen.service';
import type { Response } from 'express';
import { ApiBody } from '@nestjs/swagger';

interface CodegenBody {
  formDsl: { fields?: Array<Record<string, unknown>> };
  flowDsl: { nodes?: Array<Record<string, unknown>> };
}

@Controller('api/codegen')
export class CodegenController {
  constructor(private readonly codegenService: CodegenService) {}

  @Post('export')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        formDsl: {
          type: 'object',
          example: {
            fields: [
              {
                name: 'deviceName',
                label: '设备名称',
                type: 'input',
                required: true,
              },
              {
                name: 'price',
                label: '设备价值',
                type: 'number',
                required: true,
              },
            ],
          },
        },
        flowDsl: {
          type: 'object',
          example: { nodes: [{ id: 'start', type: 'start' }] },
        },
      },
    },
  })
  async exportCode(
    @Body() body: CodegenBody,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.codegenService.generateProject(body);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="device-borrow-code.zip"',
    );
    res.send(buffer);
  }
}
