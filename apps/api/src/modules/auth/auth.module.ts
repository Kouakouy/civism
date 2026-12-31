import { Body, Controller, ForbiddenException, Get, HttpCode, Module, Post, Req, UseGuards } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from '../../database/prisma.service';
import { SmsModule } from '../sms/sms.module';
import { RefreshDto, RequestOtpDto, VerifyOtpDto, TotpDto, ProfileDto } from './dto';
import { TotpService } from './totp.service';
import { JwtGuard } from './jwt.guard';
import { OTP_TTL_SECONDS, OtpService } from './otp.service';
import { TokenService } from './token.service';

@Controller()
@UseGuards(ThrottlerGuard)
class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
    private readonly totp: TotpService,
  ) {}

  @Post('auth/totp/setup')
  @UseGuards(JwtGuard)
  async totpSetup(@Req() req: { user: { id: string; role: string } }) {
    if (req.user.role === 'CITIZEN') throw new ForbiddenException();
    return { data: await this.totp.setup(req.user.id) };
  }

  @Post('auth/totp/verify')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  async totpVerify(@Req() req: { user: { id: string } }, @Body() dto: TotpDto) {
    await this.totp.verify(req.user.id, dto.code);
    return { data: await this.tokens.issue(req.user.id, undefined, true) };
  }

  @Post('auth/otp/request')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async request(@Body() dto: RequestOtpDto) {
    await this.otp.request(dto.phone);
    return { data: { expiresIn: OTP_TTL_SECONDS } };
  }

  // Inscription et connexion : le compte est créé à la première vérification.
  @Post('auth/otp/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verify(@Body() dto: VerifyOtpDto) {
    await this.otp.verify(dto.phone, dto.code);
    const user = await this.prisma.user.upsert({
      where: { phone: dto.phone },
      update: {},
      create: { phone: dto.phone },
    });
    if (user.isSuspended) throw new ForbiddenException('Compte suspendu.');
    return { data: await this.tokens.issue(user.id) };
  }

  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Body() dto: RefreshDto) {
    return { data: await this.tokens.rotate(dto.refreshToken) };
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Body() dto: RefreshDto) {
    await this.tokens.logout(dto.refreshToken);
  }

  @Post('me')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  async rename(@Req() req: { user: { id: string } }, @Body() dto: ProfileDto) {
    await this.prisma.user.update({ where: { id: req.user.id }, data: { name: dto.name } });
    return { data: { name: dto.name } };
  }

  // Suppression : le compte est anonymisé, les signalements sont conservés.
  @Post('me/delete')
  @HttpCode(204)
  @UseGuards(JwtGuard)
  async remove(@Req() req: { user: { id: string; role: string } }) {
    if (req.user.role !== 'CITIZEN') throw new ForbiddenException('Un compte agent est géré par un administrateur.');
    const { id } = req.user;
    const { phone } = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    await this.prisma.$transaction([
      this.prisma.otpCode.deleteMany({ where: { phone } }),
      this.prisma.refreshToken.deleteMany({ where: { userId: id } }),
      this.prisma.user.update({ where: { id }, data: { phone: `deleted-${id}`, name: null, isSuspended: true } }),
    ]);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtGuard)
  me(@Req() req: { user: unknown }) {
    return { data: req.user };
  }
}

@Module({
  imports: [
    SmsModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }]),
    JwtModule.registerAsync({
      useFactory: () => ({ secret: process.env.JWT_SECRET, signOptions: { expiresIn: '15m' } }),
    }),
  ],
  controllers: [AuthController],
  providers: [TotpService, OtpService, TokenService, JwtGuard],
  exports: [JwtGuard, JwtModule],
})
export class AuthModule {}
