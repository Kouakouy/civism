import {
  BadRequestException, Body, Controller, Get, Headers, Module, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { isUUID } from 'class-validator';
import { AuthModule } from '../auth/auth.module';
import { JwtGuard } from '../auth/jwt.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { AssignDto, CreateReportDto, ListDto, MapDto, ReplyDto, TransitionDto, PeriodDto, PlanDto, InterventionStatusDto, EditDto, FlagDto } from './dto';
import { AdminController } from './admin';
import { PhotosService } from './photos.service';
import { Actor, ReportsService, scope } from './reports.service';

type Req_ = { user: Actor };

@Controller('public')
@UseGuards(ThrottlerGuard)
class PublicController {
  constructor(private readonly reports: ReportsService) {}

  @Get('reports')
  map(@Query('bbox') bbox = '') {
    return this.reports.publicMap(String(bbox));
  }
}

@ApiBearerAuth()
@Controller('reports')
@UseGuards(JwtGuard)
class CitizenReportsController {
  constructor(private readonly reports: ReportsService, private readonly photos: PhotosService) {}

  @Post(':id/confirmations')
  confirm(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.confirm(id, req.user.id);
  }

  @Post(':id/edit')
  async edit(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditDto) {
    return { data: await this.reports.edit(id, req.user.id, dto.description) };
  }

  @Post(':id/withdraw')
  withdraw(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.withdraw(id, req.user.id);
  }

  @Post(':id/flags')
  flag(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FlagDto) {
    return this.reports.flag(id, req.user.id, dto.reason);
  }

  @Post(':id/reply')
  async reply(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyDto) {
    return { data: await this.reports.reply(id, req.user.id, dto.message) };
  }

  @Post(':id/photos')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5_000_000, files: 1 } }))
  async addPhoto(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    return { data: await this.photos.add(req.user.id, id, file) };
  }

  @Get('photos/:photoId')
  photo(@Req() req: Req_, @Param('photoId', ParseUUIDPipe) id: string) {
    return this.photos.read(id, req.user.id);
  }

  @Post()
  @UseGuards(ThrottlerGuard)
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'UUID généré par le client' })
  async create(
    @Req() req: Req_,
    @Headers('idempotency-key') key: string,
    @Body() dto: CreateReportDto,
  ) {
    if (!isUUID(key)) throw new BadRequestException('En-tête Idempotency-Key (UUID) obligatoire.');
    return { data: await this.reports.create(req.user.id, key, dto) };
  }

  @Get('mine')
  mine(@Req() req: Req_, @Query() dto: ListDto) {
    return this.reports.list(dto, req.user.id);
  }

  @Get('notifications')
  notifications(@Req() req: Req_) {
    return this.reports.notifications(req.user.id);
  }

  @Get(':id')
  async detail(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.reports.detail(id, false, req.user.id) };
  }
}

@ApiBearerAuth()
@Controller('staff')
@UseGuards(JwtGuard, RolesGuard)
@Roles('AGENT', 'SUPERVISOR', 'ADMIN')
class StaffReportsController {
  constructor(private readonly reports: ReportsService, private readonly photos: PhotosService) {}

  @Get('photos/:photoId')
  photo(@Req() req: Req_, @Param('photoId', ParseUUIDPipe) id: string) {
    return this.photos.read(id, undefined, scope(req.user));
  }

  @Get('reports')
  list(@Req() req: Req_, @Query() dto: ListDto) {
    return this.reports.list(dto, undefined, req.user);
  }

  @Get('map/reports')
  map(@Req() req: Req_, @Query() dto: MapDto) {
    return this.reports.map(dto, req.user);
  }

  @Get('reports/:id')
  async detail(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.reports.detail(id, true, undefined, req.user) };
  }

  @Post('reports/:id/transitions')
  async transition(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TransitionDto) {
    return { data: await this.reports.transition(id, req.user, dto) };
  }

  @Post('reports/:id/assignments')
  @Roles('SUPERVISOR', 'ADMIN')
  async assign(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return { data: await this.reports.assign(id, req.user, dto) };
  }

  @Get('analytics')
  analytics(@Req() req: Req_, @Query() dto: PeriodDto) {
    return this.reports.analytics(dto.days, req.user);
  }

  @Post('reports/:id/interventions')
  @Roles('SUPERVISOR', 'ADMIN')
  async plan(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PlanDto) {
    return { data: await this.reports.plan(id, req.user, dto.team, dto.plannedAt) };
  }

  @Post('interventions/:id/status')
  async interventionStatus(@Req() req: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: InterventionStatusDto) {
    return { data: await this.reports.interventionStatus(id, req.user, dto.status) };
  }

  @Get('agents')
  @Roles('SUPERVISOR', 'ADMIN')
  agents(@Req() req: Req_) {
    return this.reports.agents(req.user);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [AdminController, PublicController, CitizenReportsController, StaffReportsController],
  providers: [ReportsService, PhotosService],
})
export class ReportsModule {}
