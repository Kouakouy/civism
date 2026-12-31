import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { JwtGuard } from '../auth/jwt.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

class UsersQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @IsIn(['CITIZEN', 'AGENT', 'SUPERVISOR', 'ADMIN']) role?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days = 30;
}
class UpdateUser {
  @IsOptional() @IsIn(['CITIZEN', 'AGENT', 'SUPERVISOR', 'ADMIN']) role?: string;
  @ValidateIf((_, v) => v !== null && v !== undefined) @IsUUID() territoryId?: string | null;
  @IsOptional() @IsBoolean() isSuspended?: boolean;
}

const mask = (phone: string) => `${phone.slice(0, 5)}••••${phone.slice(-2)}`;

@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtGuard, RolesGuard)
@Roles('ADMIN')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  async overview(@Query() { days }: UsersQuery) {
    const since = new Date(Date.now() - days * 86_400_000);
    const p = this.prisma;
    const [roles, newUsers, active, sms, interventions, load] = await Promise.all([
      p.user.groupBy({ by: ['role'], _count: { _all: true } }),
      p.user.count({ where: { createdAt: { gte: since } } }),
      p.report.groupBy({ by: ['userId'], where: { createdAt: { gte: since } } }),
      p.otpCode.count({ where: { createdAt: { gte: since } } }),
      p.intervention.groupBy({ by: ['status'], _count: { _all: true } }),
      p.$queryRaw`SELECT u.id, coalesce(u.name, 'Agent ' || right(u.phone, 2)) AS name,
        count(*) FILTER (WHERE r.status NOT IN ('RESOLVED','CLOSED','REJECTED'))::int AS open,
        count(*) FILTER (WHERE r.status IN ('RESOLVED','CLOSED'))::int AS done
        FROM reports r JOIN users u ON u.id = r.assignee_id GROUP BY u.id ORDER BY open DESC LIMIT 20`,
    ]);
    return {
      data: {
        roles: roles.map((r) => ({ role: r.role, n: r._count._all })),
        interventions: interventions.map((i) => ({ status: i.status, n: i._count._all })),
        newUsers, activeCitizens: active.length, otpCodes: sms, load,
      },
    };
  }

  @Get('users')
  async users(@Query() { page, role }: UsersQuery) {
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where: { role }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * 20, take: 20,
        select: { id: true, name: true, phone: true, role: true, territoryId: true, isSuspended: true, createdAt: true },
      }),
      this.prisma.user.count({ where: { role } }),
    ]);
    return { data: rows.map((u) => ({ ...u, phone: mask(u.phone) })), meta: { total, page } };
  }

  @Get('territories')
  async territories() {
    return { data: await this.prisma.$queryRaw`SELECT id, name FROM territories ORDER BY name` };
  }

  @Post('users/:id')
  async update(@Req() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUser) {
    if (id === req.user.id) throw new BadRequestException('Impossible de modifier votre propre compte.');
    const found = await this.prisma.user.findUnique({ where: { id } });
    if (!found) throw new NotFoundException();
    // Tout changement de droits ferme les sessions ouvertes.
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: dto }),
      this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return { data: { id } };
  }
}
