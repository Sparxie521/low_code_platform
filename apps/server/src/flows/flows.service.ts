import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import Ajv from 'ajv';

// 简单写个流程 DSL 的 Schema 用于测试
const flowSchema = {
  type: 'object',
  required: ['nodes', 'edges'],
  properties: {
    nodes: { type: 'array' },
    edges: { type: 'array' }
  }
};
const ajv = new Ajv();
const validate = ajv.compile(flowSchema);

@Injectable()
export class FlowsService {
  constructor(private prisma: PrismaService) {}

  async create(data: { name: string; formRef: number; dslJson: any }) {
    if (!validate(data.dslJson)) {
      throw new BadRequestException(validate.errors);
    }
    return this.prisma.flowDefinition.create({ data });
  }

  findAll() {
    return this.prisma.flowDefinition.findMany();
  }

  findOne(id: number) {
    return this.prisma.flowDefinition.findUnique({ where: { id } });
  }

  update(id: number, data: { name?: string; formRef?: number; dslJson?: any }) {
    if (data.dslJson && !validate(data.dslJson)) {
      throw new BadRequestException(validate.errors);
    }
    return this.prisma.flowDefinition.update({ where: { id }, data });
  }

  remove(id: number) {
    return this.prisma.flowDefinition.delete({ where: { id } });
  }
}