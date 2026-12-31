import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type { Role } from '../auth/roles.guard';
import { AssignDto, CreateReportDto, ListDto, MapDto, TransitionDto } from './dto';
import { ASSIGNABLE, NEEDS_MESSAGE, Status, canTransition, roleAllows } from './workflow';

export type Actor = { id: string; role: Role; territoryId?: string | null };
const NOWHERE = '00000000-0000-0000-0000-000000000000';
// Refus par défaut : sans territoire, un agent ne voit rien. L'administrateur voit tout.
export const scope = (a?: Actor) => (!a || a.role === 'ADMIN' ? undefined : (a.territoryId ?? NOWHERE));
const DAILY_LIMIT = 20;
const MAP_LIMIT = 500;

// Sélection explicite : ni le numéro ni l'identité du déclarant ne sortent.
const SUMMARY = {
  id: true, reference: true, description: true, status: true, latitude: true, longitude: true,
  accuracyMeters: true, createdAt: true, updatedAt: true,
  category: { select: { id: true, name: true } },
  photos: { select: { id: true } },
} satisfies Prisma.ReportSelect;

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, key: string, dto: CreateReportDto) {
    const where = { userId_idempotencyKey: { userId, idempotencyKey: key } };
    const existing = await this.prisma.report.findUnique({ where, select: SUMMARY });
    if (existing) return existing;

    const since = new Date(Date.now() - 86_400_000);
    if ((await this.prisma.report.count({ where: { userId, createdAt: { gt: since } } })) >= DAILY_LIMIT) {
      throw new HttpException('Limite quotidienne de signalements atteinte.', 429);
    }
    const category = await this.prisma.category.findFirst({ where: { id: dto.categoryId, isActive: true } });
    if (!category) throw new BadRequestException('Catégorie inconnue.');

    try {
      return await this.prisma.report.create({
        data: {
          ...dto,
          userId,
          idempotencyKey: key,
          reference: `CIV-${new Date().getUTCFullYear()}-${randomBytes(5).toString('hex').toUpperCase()}`,
          history: { create: { actorId: userId, toStatus: 'SUBMITTED' } },
        },
        select: SUMMARY,
      });
    } catch (error) {
      // Deux envois simultanés avec la même clé : on renvoie le premier.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const first = await this.prisma.report.findUnique({ where, select: SUMMARY });
        if (first) return first;
      }
      throw error;
    }
  }

  list(dto: ListDto, userId?: string, staff?: Actor) {
    const { page, pageSize, status, categoryId } = dto;
    const where = { userId, status, categoryId, territoryId: scope(staff) };
    return this.prisma.$transaction([
      this.prisma.report.findMany({
        where, select: SUMMARY, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize, take: pageSize,
      }),
      this.prisma.report.count({ where }),
    ]).then(([data, total]) => ({ data, meta: { page, pageSize, total } }));
  }

  async detail(id: string, staff: boolean, userId?: string, actor?: Actor) {
    const report = await this.prisma.report.findFirst({
      where: { id, userId, territoryId: scope(actor) },
      select: {
        ...SUMMARY,
        flags: staff ? { select: { id: true, reason: true } } : false,
        interventions: staff ? { select: { id: true, team: true, plannedAt: true, status: true }, orderBy: { plannedAt: 'asc' as const } } : false,
        assignee: staff ? { select: { id: true, name: true } } : false,
        history: {
          orderBy: { createdAt: 'asc' },
          select: {
            fromStatus: true, toStatus: true, publicMessage: true, createdAt: true,
            internalNote: staff, actorId: staff,
          },
        },
      },
    });
    if (!report) throw new NotFoundException();
    return report;
  }

  async notifications(userId: string) {
    return {
      data: await this.prisma.reportHistory.findMany({
        where: { report: { userId }, actorId: { not: userId } },
        orderBy: { createdAt: 'desc' }, take: 30,
        select: { id: true, reportId: true, toStatus: true, publicMessage: true, createdAt: true },
      }),
    };
  }

  async reply(id: string, userId: string, message: string) {
    const report = await this.prisma.report.findFirst({ where: { id, userId } });
    if (!report) throw new NotFoundException();
    if (report.status !== 'NEEDS_INFORMATION') throw new ConflictException('Aucune précision demandée.');
    await this.change(id, userId, 'NEEDS_INFORMATION', 'UNDER_REVIEW', { publicMessage: message }, {});
    return this.detail(id, false, userId);
  }

  async transition(id: string, actor: Actor, dto: TransitionDto) {
    const report = await this.prisma.report.findFirst({ where: { id, territoryId: scope(actor) } });
    if (!report) throw new NotFoundException();
    const from = report.status as Status;
    if (!canTransition(from, dto.to)) throw new ConflictException(`Transition impossible : ${from} vers ${dto.to}.`);
    if (!roleAllows(actor.role, dto.to)) throw new ForbiddenException('Réservé aux superviseurs.');
    // Un agent ne fait avancer l'intervention que sur ses dossiers.
    if (actor.role === 'AGENT' && ['ASSIGNED', 'IN_PROGRESS'].includes(from) && report.assigneeId !== actor.id) {
      throw new ForbiddenException('Ce dossier est affecté à un autre agent.');
    }
    if (NEEDS_MESSAGE.includes(dto.to) && !dto.publicMessage) {
      throw new BadRequestException('Un message pour le citoyen est obligatoire.');
    }
    await this.change(id, actor.id, from, dto.to, dto, dto.to === 'REOPENED' ? { assigneeId: null } : {});
    return this.detail(id, true);
  }

  async assign(id: string, actor: Actor, dto: AssignDto) {
    const report = await this.prisma.report.findFirst({ where: { id, territoryId: scope(actor) } });
    if (!report) throw new NotFoundException();
    const from = report.status as Status;
    if (!ASSIGNABLE.includes(from)) throw new ConflictException(`Affectation impossible au statut ${from}.`);
    const agent = await this.prisma.user.findFirst({
      where: { id: dto.assigneeId, role: { in: ['AGENT', 'SUPERVISOR'] }, isSuspended: false, territoryId: report.territoryId },
    });
    if (!agent) throw new BadRequestException('Agent inconnu.');
    const to = from === 'ACCEPTED' ? 'ASSIGNED' : from;
    await this.change(id, actor.id, from, to, dto, { assigneeId: agent.id });
    return this.detail(id, true);
  }

  private change(
    id: string, actorId: string, from: Status, to: Status,
    notes: { publicMessage?: string; internalNote?: string },
    extra: { assigneeId?: string | null },
  ) {
    return this.prisma.$transaction(async (tx) => {
      // La condition sur l'ancien statut évite que deux agents s'écrasent.
      const updated = await tx.report.updateMany({ where: { id, status: from }, data: { status: to, ...extra } });
      if (!updated.count) throw new ConflictException('Le dossier a changé entre-temps. Rechargez-le.');
      await tx.reportHistory.create({
        data: {
          reportId: id, actorId, fromStatus: from, toStatus: to,
          publicMessage: notes.publicMessage, internalNote: notes.internalNote,
        },
      });
    });
  }

  async map({ bbox, status, categoryId }: MapDto, actor: Actor) {
    const territory = scope(actor);
    const box = bbox.split(',').map(Number);
    const [minLon, minLat, maxLon, maxLat] = box;
    if (
      box.length !== 4 || !box.every(Number.isFinite) || minLon >= maxLon || minLat >= maxLat ||
      minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90
    ) {
      throw new BadRequestException('bbox attendu : minLon,minLat,maxLon,maxLat');
    }
    const rows = await this.prisma.$queryRaw<unknown[]>(Prisma.sql`
      SELECT id, reference, status, latitude, longitude, category_id AS "categoryId"
      FROM reports
      WHERE location::geometry && ST_MakeEnvelope(${minLon}, ${minLat}, ${maxLon}, ${maxLat}, 4326)
      ${status ? Prisma.sql`AND status = ${status}` : Prisma.empty}
      ${categoryId ? Prisma.sql`AND category_id = ${categoryId}::uuid` : Prisma.empty}
      ${territory ? Prisma.sql`AND territory_id = ${territory}::uuid` : Prisma.empty}
      ORDER BY created_at DESC
      LIMIT ${MAP_LIMIT + 1}`);
    return { data: rows.slice(0, MAP_LIMIT), meta: { truncated: rows.length > MAP_LIMIT } };
  }

  async analytics(days: number, actor: Actor) {
    const t = scope(actor);
    const since = new Date(Date.now() - days * 86_400_000);
    const where = Prisma.sql`r.created_at >= ${since} ${t ? Prisma.sql`AND r.territory_id = ${t}::uuid` : Prisma.empty}`;
    const rows = <T>(q: Prisma.Sql) => this.prisma.$queryRaw<T[]>(q);
    const [byStatus, byCategory, byTerritory, daily, [delay]] = await Promise.all([
      rows(Prisma.sql`SELECT r.status AS id, count(*)::int AS n FROM reports r WHERE ${where} GROUP BY 1 ORDER BY 2 DESC`),
      rows(Prisma.sql`SELECT c.id, c.name, count(*)::int AS n FROM reports r JOIN categories c ON c.id = r.category_id WHERE ${where} GROUP BY 1,2 ORDER BY n DESC`),
      rows(Prisma.sql`SELECT coalesce(z.name, 'Hors zone') AS name, count(*)::int AS n FROM reports r LEFT JOIN territories z ON z.id = r.territory_id WHERE ${where} GROUP BY 1 ORDER BY n DESC LIMIT 15`),
      rows(Prisma.sql`SELECT to_char(r.created_at, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM reports r WHERE ${where} GROUP BY 1 ORDER BY 1`),
      rows<{ hours: number | null }>(Prisma.sql`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM h.created_at - r.created_at) / 3600)::float AS hours FROM reports r JOIN report_history h ON h.report_id = r.id AND h.to_status = 'RESOLVED' WHERE ${where}`),
    ]);
    const [{ n: overdue }] = await rows<{ n: number }>(Prisma.sql`SELECT count(*)::int AS n FROM reports r JOIN categories c ON c.id = r.category_id WHERE ${where} AND r.status NOT IN ('RESOLVED','REJECTED','CLOSED') AND r.created_at + make_interval(hours => c.sla_hours) < now()`);
    return { data: { overdue, byStatus, byCategory, byTerritory, daily, medianHours: delay.hours } };
  }

  async plan(reportId: string, actor: Actor, team: string, plannedAt: string) {
    const report = await this.prisma.report.findFirst({ where: { id: reportId, territoryId: scope(actor) } });
    if (!report) throw new NotFoundException();
    if (!ASSIGNABLE.includes(report.status as Status)) throw new ConflictException('Le dossier doit être accepté et non résolu.');
    await this.prisma.intervention.create({ data: { reportId, team, plannedAt: new Date(plannedAt) } });
    return this.detail(reportId, true);
  }

  async interventionStatus(id: string, actor: Actor, status: string) {
    const item = await this.prisma.intervention.findFirst({ where: { id, report: { territoryId: scope(actor) } } });
    if (!item) throw new NotFoundException();
    await this.prisma.intervention.update({ where: { id }, data: { status } });
    return this.detail(item.reportId, true);
  }

  // Public : uniquement les signalements vérifiés, sans texte, photo ni déclarant.
  async publicMap(bbox: string) {
    const [w, s, e, n] = bbox.split(',').map(Number);
    if (![w, s, e, n].every(Number.isFinite) || w >= e || s >= n) throw new BadRequestException('bbox invalide');
    return {
      data: await this.prisma.report.findMany({
        where: {
          status: { in: ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLUTION_PROPOSED', 'RESOLVED'] },
          longitude: { gte: w, lte: e }, latitude: { gte: s, lte: n },
        },
        select: { id: true, reference: true, status: true, latitude: true, longitude: true, category: { select: { name: true } } },
        orderBy: { createdAt: 'desc' }, take: 500,
      }),
    };
  }

  async edit(id: string, userId: string, description: string) {
    const { count } = await this.prisma.report.updateMany({ where: { id, userId, status: 'SUBMITTED' }, data: { description } });
    if (!count) throw new ConflictException('Modification impossible : le dossier est déjà pris en charge.');
    return this.detail(id, false, userId);
  }

  async withdraw(id: string, userId: string) {
    if (!(await this.prisma.report.findFirst({ where: { id, userId } }))) throw new NotFoundException();
    await this.change(id, userId, 'SUBMITTED', 'CLOSED', { publicMessage: 'Retiré par le citoyen' }, {});
  }

  async flag(reportId: string, userId: string, reason: string) {
    const found = await this.prisma.report.findFirst({ where: { id: reportId, status: { not: 'SUBMITTED' } } });
    if (!found) throw new NotFoundException();
    await this.prisma.reportFlag.createMany({ data: [{ reportId, userId, reason }], skipDuplicates: true });
  }

  async confirm(reportId: string, userId: string) {
    const report = await this.prisma.report.findFirst({
      where: { id: reportId, userId: { not: userId }, status: { in: ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS'] } },
    });
    if (!report) throw new NotFoundException();
    await this.prisma.$executeRaw`INSERT INTO report_confirmations (report_id, user_id) VALUES (${reportId}::uuid, ${userId}::uuid) ON CONFLICT DO NOTHING`;
    const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM report_confirmations WHERE report_id = ${reportId}::uuid`;
    return { data: { confirmations: n } };
  }

  async agents(actor: Actor) {
    return {
      data: await this.prisma.user.findMany({
        where: { role: { in: ['AGENT', 'SUPERVISOR'] }, isSuspended: false, territoryId: scope(actor) },
        select: { id: true, name: true, phone: true, role: true },
      }),
    };
  }
}
