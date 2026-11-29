import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import Ajv from 'ajv';

// 关闭严格模式，防止 Ajv 试图修改原对象导致报错
const ajv = new Ajv({ strict: false });

const formSchema = {
  type: 'object',
  required: ['fields'],
  properties: {
    fields: { type: 'array' },
  },
};
const validate = ajv.compile(formSchema);

@Injectable()
export class FormsService {
  constructor(private prisma: PrismaService) {}

  async create(data: { name: string; dslJson: Record<string, unknown> }) {
    // 深拷贝，彻底杜绝 Object.freeze 或不可扩展导致的报错
    const safeDsl = JSON.parse(JSON.stringify(data.dslJson));

    if (!validate(safeDsl)) {
      throw new BadRequestException(validate.errors);
    }

    return this.prisma.formDefinition.create({
      data: {
        name: data.name,
        dslJson: safeDsl as never,
      },
    });
  }

  findAll() {
    return this.prisma.formDefinition.findMany();
  }

  findOne(id: number) {
    return this.prisma.formDefinition.findUnique({ where: { id } });
  }

  async update(
    id: number,
    data: { name?: string; dslJson?: Record<string, unknown> },
  ) {
    const updateData: { name?: string; dslJson?: never } = {};

    if (data.name) {
      updateData.name = data.name;
    }

    if (data.dslJson) {
      // 深拷贝
      const safeDsl = JSON.parse(JSON.stringify(data.dslJson));
      if (!validate(safeDsl)) {
        throw new BadRequestException(validate.errors);
      }
      updateData.dslJson = safeDsl as never;
    }

    return this.prisma.formDefinition.update({
      where: { id },
      data: updateData,
    });
  }

  remove(id: number) {
    return this.prisma.formDefinition.delete({ where: { id } });
  }
}
