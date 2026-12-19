import { Body, Controller, Post, Res } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import type { Response } from 'express';

import { CodegenService } from './codegen.service';

interface CodegenBody {
  versionId?: number;
  appKey?: string;
  formId?: number;
  flowId?: number;
  formDsl?: { fields?: Array<Record<string, unknown>> };
  flowDsl?: { nodes?: Array<Record<string, unknown>> };
}

@Controller('api/codegen')
export class CodegenController {
  constructor(private readonly codegenService: CodegenService) {}

  @Post('export')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        versionId: {
          type: 'number',
          example: 1,
          description: '已发布版本 id，优先使用',
        },
        appKey: {
          type: 'string',
          example: 'flow:1',
          description: '应用当前发布指针',
        },
        formId: { type: 'number', example: 1 },
        flowId: { type: 'number', example: 1 },
        formDsl: { type: 'object', example: { fields: [] } },
        flowDsl: { type: 'object', example: { nodes: [], edges: [] } },
      },
    },
  })
  async exportCode(
    @Body() body: CodegenBody,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.codegenService.generateProject(body);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="lowcode-export.zip"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    );
    res.setHeader('x-export-checksum', result.checksum);
    res.setHeader('x-export-zip-sha256', result.zipSha256);
    res.setHeader('x-export-version-id', String(result.versionId ?? ''));
    res.setHeader('x-export-form-version', String(result.formVersion ?? ''));
    res.setHeader('x-export-flow-version', String(result.flowVersion ?? ''));
    res.send(result.buffer);
  }
}
