import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';

const REFRESH_DAYS = 30;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class TokenService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async issue(userId: string, familyId: string = randomUUID(), mfa = false) {
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        mfa,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000),
      },
    });
    return { accessToken: await this.jwt.signAsync({ sub: userId, mfa }), refreshToken };
  }

  async rotate(refreshToken: string) {
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: true },
    });
    if (!token || token.expiresAt < new Date() || token.user.isSuspended) throw new UnauthorizedException();

    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: token.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!revoked.count) {
      // Jeton rejoué : toute la session est révoquée.
      await this.revokeFamily(token.familyId);
      throw new UnauthorizedException();
    }
    return this.issue(token.userId, token.familyId, token.mfa);
  }

  async logout(refreshToken: string) {
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (token) await this.revokeFamily(token.familyId);
  }

  private revokeFamily(familyId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
