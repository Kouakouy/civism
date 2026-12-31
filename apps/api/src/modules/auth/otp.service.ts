import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { SmsService } from '../sms/sms.module';

export const OTP_TTL_SECONDS = 300;
const COOLDOWN_SECONDS = 60;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

@Injectable()
export class OtpService {
  constructor(private readonly prisma: PrismaService, private readonly sms: SmsService) {}

  private hash(phone: string, code: string) {
    return createHmac('sha256', process.env.OTP_SECRET!).update(`${phone}:${code}`).digest('hex');
  }

  async request(phone: string) {
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const id = randomUUID();

    await this.prisma.$transaction(async (tx) => {
      // Verrou : deux demandes simultanées ne contournent pas les limites.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('otp'))`;
      const now = Date.now();
      const recent = await tx.otpCode.findMany({
        where: { phone, createdAt: { gt: new Date(now - 3_600_000) } },
        orderBy: { createdAt: 'desc' },
      });
      if (recent[0] && now - recent[0].createdAt.getTime() < COOLDOWN_SECONDS * 1000) {
        throw new HttpException('Patientez une minute avant de redemander un code.', 429);
      }
      if (recent.length >= MAX_PER_HOUR) {
        throw new HttpException('Trop de codes demandés. Réessayez plus tard.', 429);
      }
      // Plafond quotidien global : borne la facture SMS en cas d'abus.
      const today = await tx.otpCode.count({ where: { createdAt: { gt: new Date(now - 86_400_000) } } });
      if (today >= Number(process.env.OTP_DAILY_CAP || 500)) {
        throw new HttpException('Service momentanément indisponible.', 429);
      }
      await tx.otpCode.create({
        data: { id, phone, codeHash: this.hash(phone, code), expiresAt: new Date(now + OTP_TTL_SECONDS * 1000) },
      });
    });

    await this.sms.send(phone, `Civism : votre code est ${code}. Il expire dans 5 minutes.`, id);
  }

  async verify(phone: string, code: string) {
    const invalid = () => new BadRequestException('Code invalide ou expiré.');
    const otp = await this.prisma.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
    if (!otp) throw invalid();

    // Mise à jour conditionnelle : l'essai est compté avant la comparaison.
    const counted = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (!counted.count || !timingSafeEqual(Buffer.from(otp.codeHash), Buffer.from(this.hash(phone, code)))) {
      throw invalid();
    }
    const used = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (!used.count) throw invalid();
  }
}
