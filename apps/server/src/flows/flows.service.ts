import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import Ajv from 'ajv';

const ajv = new Ajv({ strict: false });

const flowSchema = {
  type: 'object',
  required: ['nodes', 'edges'],
  properties: {
    nodes: { type: 'array' },
    edges: { type: 'array' },
  },
};
const validate = ajv.compile(flowSchema);

@Injectable()
export class FlowsService {
  constructor(private prisma: PrismaService) {}

  async create(data: {
    name: string;
    formRef: number;
    dslJson: Record<string, unknown>;
  }) {
    const safeDsl = JSON.parse(JSON.stringify(data.dslJson));

    if (!validate(safeDsl)) {
      throw new BadRequestException(validate.errors);
    }

    return this.prisma.flowDefinition.create({
      data: {
        name: data.name,
        formRef: data.formRef,
        dslJson: safeDsl as never,
      },
    });
  }

  findAll() {
    return this.prisma.flowDefinition.findMany();
  }

  findOne(id: number) {
    return this.prisma.flowDefinition.findUnique({ where: { id } });
  }

  async update(
    id: number,
    data: {
      name?: string;
      formRef?: number;
      dslJson?: Record<string, unknown>;
    },
  ) {
    const updateData: { name?: string; formRef?: number; dslJson?: never } = {};

    if (data.name) updateData.name = data.name;
    if (data.formRef) updateData.formRef = data.formRef;

    if (data.dslJson) {
      const safeDsl = JSON.parse(JSON.stringify(data.dslJson));
      if (!validate(safeDsl)) {
        throw new BadRequestException(validate.errors);
      }
      updateData.dslJson = safeDsl as never;
    }

    return this.prisma.flowDefinition.update({
      where: { id },
      data: updateData,
    });
  }

  remove(id: number) {
    return this.prisma.flowDefinition.delete({ where: { id } });
  }
}
