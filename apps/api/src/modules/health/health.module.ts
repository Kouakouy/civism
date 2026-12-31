import { Controller, Get, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT PostGIS_Version()`;
    return { data: { status: 'ok' } };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
