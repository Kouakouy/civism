import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const [type, token] = (req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();
    let sub: string;
    let mfa: boolean | undefined;
    try {
      ({ sub, mfa } = await this.jwt.verifyAsync<{ sub: string; mfa?: boolean }>(token));
    } catch {
      throw new UnauthorizedException();
    }
    const user = await this.prisma.user.findUnique({ where: { id: sub } });
    if (!user || user.isSuspended) throw new UnauthorizedException();
    req.user = { id: user.id, phone: user.phone, name: user.name, role: user.role, territoryId: user.territoryId, mfa: !!mfa };
    return true;
  }
}
