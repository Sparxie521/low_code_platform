import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import Ajv from 'ajv';

// 简单写个 Schema 用于测试，以后可以换成张婧怡写的完整版
const formSchema = {
  type: 'object',
  required: ['fields'],
  properties: {
    fields: { type: 'array' }
  }
};
const ajv = new Ajv();
const validate = ajv.compile(formSchema);

@Injectable()
export class FormsService {
  constructor(private prisma: PrismaService) {}

  async create(data: { name: string; dslJson: any }) {
    if (!validate(data.dslJson)) {
      throw new BadRequestException(validate.errors);
    }
    return this.prisma.formDefinition.create({ data });
  }

  findAll() {
    return this.prisma.formDefinition.findMany();
  }

  findOne(id: number) {
    return this.prisma.formDefinition.findUnique({ where: { id } });
  }

  update(id: number, data: { name?: string; dslJson?: any }) {
    if (data.dslJson && !validate(data.dslJson)) {
      throw new BadRequestException(validate.errors);
    }
    return this.prisma.formDefinition.update({ where: { id }, data });
  }

  remove(id: number) {
    return this.prisma.formDefinition.delete({ where: { id } });
  }
}