import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  findActive() {
    return this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, slug: true, name: true, description: true },
    });
  }
}

@Controller('categories')
class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  async list() {
    return { data: await this.categories.findActive() };
  }
}

@Module({ controllers: [CategoriesController], providers: [CategoriesService] })
export class CategoriesModule {}
