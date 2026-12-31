import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const key = () => createHash('sha256').update(`totp:${process.env.OTP_SECRET}`).digest();
const base32 = (b: Buffer) =>
  [...b].map((x) => x.toString(2).padStart(8, '0')).join('').match(/.{5}/g)!.map((c) => ALPHABET[parseInt(c, 2)]).join('');

// RFC 6238 : SHA-1, 30 secondes, 6 chiffres.
export function totp(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', secret).update(counter).digest();
  return ((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

@Injectable()
export class TotpService {
  constructor(private readonly prisma: PrismaService) {}

  async setup(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.totpEnabled) throw new ConflictException('Second facteur déjà activé.');
    const secret = randomBytes(20);
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key(), iv);
    const data = Buffer.concat([c.update(secret), c.final()]);
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecret: Buffer.concat([iv, c.getAuthTag(), data]).toString('base64') },
    });
    const text = base32(secret);
    return { secret: text, url: `otpauth://totp/Civism:${user.phone}?secret=${text}&issuer=Civism` };
  }

  async verify(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpSecret) throw new BadRequestException('Second facteur non configuré.');
    if (user.totpLockedUntil && user.totpLockedUntil > new Date()) {
      throw new HttpException('Compte bloqué 15 minutes après trop d’essais.', 429);
    }
    const raw = Buffer.from(user.totpSecret, 'base64');
    const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const secret = Buffer.concat([d.update(raw.subarray(28)), d.final()]);
    const now = Math.floor(Date.now() / 30_000);
    const step = [now - 1, now, now + 1].find((s) => s > user.totpStep && totp(secret, s) === code);
    if (!step) {
      const { totpFailures } = await this.prisma.user.update({
        where: { id: userId }, data: { totpFailures: { increment: 1 } },
      });
      if (totpFailures >= 5) {
        await this.prisma.user.update({
          where: { id: userId }, data: { totpFailures: 0, totpLockedUntil: new Date(Date.now() + 900_000) },
        });
      }
      throw new BadRequestException('Code invalide.');
    }
    // Condition sur le pas : un code ne sert qu'une fois.
    const used = await this.prisma.user.updateMany({
      where: { id: userId, totpStep: { lt: step } },
      data: { totpStep: step, totpEnabled: true, totpFailures: 0 },
    });
    if (!used.count) throw new BadRequestException('Code déjà utilisé.');
  }
}
