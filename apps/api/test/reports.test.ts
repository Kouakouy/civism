import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';
import sharp from 'sharp';
import { totp } from '../src/modules/auth/totp.service';
import { setupApp } from '../src/setup';

test('signalement, cloisonnement, workflow et carte', async () => {
  const app = await NestFactory.create(AppModule, { logger: false });
  setupApp(app);
  await app.listen(0);
  const base = `${(await app.getUrl()).replace('[::1]', 'localhost')}/api/v1`;
  const prisma = app.get(PrismaService);
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  const user = async (role: string) => {
    const u = await prisma.user.create({ data: { phone: `test-${randomUUID()}`, role } });
    return { id: u.id, token: jwt.sign({ sub: u.id, mfa: role !== 'CITIZEN' }) };
  };
  const call = (who: { token: string }, path: string, body?: object, key?: string) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body && JSON.stringify(body),
    });
  try {
    const [citizen, other, agent, boss] = [
      await user('CITIZEN'), await user('CITIZEN'), await user('AGENT'), await user('SUPERVISOR'),
    ];
    const name = `test-${randomUUID()}`;
    // Carré fictif autour du point de test.
    await prisma.$executeRaw`INSERT INTO territories (name, boundary) VALUES (${name}, ST_Multi(ST_MakeEnvelope(-4.03, 5.41, -4.01, 5.43, 4326)))`;
    const [{ id: territoryId }] = await prisma.$queryRaw<{ id: string }[]>`SELECT id::text FROM territories WHERE name = ${name}`;
    await prisma.user.updateMany({ where: { id: { in: [agent.id, boss.id] } }, data: { territoryId } });
    const outsider = await user('AGENT');
    const category = await prisma.category.findFirstOrThrow();
    const body = { categoryId: category.id, description: 'Caniveau bouché devant le marché', latitude: 5.42, longitude: -4.02 };
    const key = randomUUID();
    const first = await call(citizen, '/reports', body, key);
    assert.equal(first.status, 201);
    const { data } = (await first.json()) as any;
    const again = (await (await call(citizen, '/reports', body, key)).json()) as any;
    assert.equal(again.data.id, data.id);
    assert.equal((await call(other, `/reports/${data.id}`)).status, 404);
    assert.equal((await call(citizen, '/staff/reports')).status, 403);

    assert.equal((await call(outsider, `/staff/reports/${data.id}`)).status, 404);
    const form = new FormData();
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } }).png().toBuffer();
    form.set('photo', new Blob([new Uint8Array(png)]), 'a.png');
    const up = await fetch(`${base}/reports/${data.id}/photos`, { method: 'POST', headers: { Authorization: `Bearer ${citizen.token}` }, body: form });
    assert.equal(up.status, 201);
    const photo = ((await up.json()) as any).data.id;
    assert.equal((await call(agent, `/staff/photos/${photo}`)).status, 200);
    assert.equal((await call(other, `/reports/photos/${photo}`)).status, 404);

    const move = (who: typeof agent, to: string, extra = {}) =>
      call(who, `/staff/reports/${data.id}/transitions`, { to, ...extra });
    assert.equal((await move(agent, 'RESOLVED')).status, 409);
    assert.equal((await move(agent, 'UNDER_REVIEW')).status, 201);
    assert.equal((await move(agent, 'REJECTED')).status, 400);
    assert.equal((await move(agent, 'NEEDS_INFORMATION', { publicMessage: 'Quel côté ?' })).status, 201);
    assert.equal((await call(citizen, `/reports/${data.id}/reply`, { message: 'Côté nord' })).status, 201);
    assert.equal((await move(agent, 'ACCEPTED', { internalNote: 'secret' })).status, 201);
    assert.equal((await call(agent, `/staff/reports/${data.id}/assignments`, { assigneeId: agent.id })).status, 403);
    assert.equal((await call(boss, `/staff/reports/${data.id}/assignments`, { assigneeId: agent.id })).status, 201);
    assert.equal((await move(agent, 'IN_PROGRESS')).status, 201);
    assert.equal((await move(agent, 'RESOLUTION_PROPOSED')).status, 201);
    assert.equal((await move(agent, 'RESOLVED')).status, 403);
    assert.equal((await move(boss, 'RESOLVED')).status, 201);

    const notes = (await (await call(citizen, '/reports/notifications')).json()) as any;
    assert.ok(notes.data.length > 0);
    // Sans second facteur, un agent est refusé ; après activation, accepté.
    const fresh = await user('AGENT');
    const weak = { token: jwt.sign({ sub: fresh.id }) };
    assert.equal((await call(weak, '/staff/reports')).status, 403);
    const setup = (await (await call(weak, '/auth/totp/setup', {})).json()) as any;
    const bits = [...setup.data.secret].map((c: string) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
    const secret = Buffer.from(bits.match(/.{8}/g)!.map((x) => parseInt(x, 2)));
    const code = totp(secret, Math.floor(Date.now() / 30_000));
    const done = await call(weak, '/auth/totp/verify', { code });
    assert.equal(done.status, 200);
    const strong = { token: ((await done.json()) as any).data.accessToken };
    assert.equal((await call(strong, '/staff/reports')).status, 200);
    assert.equal((await call(weak, '/auth/totp/verify', { code })).status, 400);
    // Vecteur de la RFC 6238.
    assert.equal(totp(Buffer.from('12345678901234567890'), 1), '287082');

    const stats = (await (await call(boss, '/staff/analytics?days=7')).json()) as any;
    assert.ok(stats.data.byStatus.length && stats.data.medianHours !== null);

    const open = await (await fetch(`${base}/public/reports?bbox=-4.1,5.3,-3.9,5.5`)).text();
    assert.ok(open.includes(data.reference) && !open.includes('Caniveau bouché devant'));
    assert.equal(typeof stats.data.overdue, 'number');
    // Dossier résolu : plus d'intervention possible.
    assert.equal((await call(boss, `/staff/reports/${data.id}/interventions`, { team: 'Voirie', plannedAt: '2027-01-05T08:00:00Z' })).status, 409);

    const admin = await user('ADMIN');
    assert.equal((await call(boss, '/admin/users')).status, 403);
    assert.equal((await call(admin, '/admin/overview')).status, 200);
    assert.equal((await call(admin, '/admin/territories')).status, 200);
    assert.ok((await (await call(admin, '/admin/users')).text()).includes('••••'));
    assert.equal((await call(admin, `/admin/users/${other.id}`, { isSuspended: true })).status, 201);
    assert.equal((await call(other, '/reports/mine')).status, 401);

    const leaver = await user('CITIZEN');
    assert.equal((await call(leaver, '/me', { name: 'Awa' })).status, 200);
    assert.equal((await call(leaver, '/me/delete', {})).status, 204);
    assert.equal((await call(leaver, '/me')).status, 401);

    const mine = (await (await call(citizen, '/reports', body, randomUUID())).json()) as any;
    assert.equal((await call(other, `/reports/${mine.data.id}/withdraw`, {})).status, 401);
    assert.equal((await call(citizen, `/reports/${mine.data.id}/edit`, { description: 'Description corrigée ici' })).status, 201);
    assert.equal((await call(citizen, `/reports/${mine.data.id}/withdraw`, {})).status, 201);
    assert.equal((await call(citizen, `/reports/${mine.data.id}/edit`, { description: 'Description trop tardive' })).status, 409);
    assert.equal((await call(citizen, `/reports/${data.id}/flags`, { reason: 'Doublon' })).status, 201);

    const seen = await (await call(citizen, `/reports/${data.id}`)).text();
    assert.ok(!seen.includes('secret') && !seen.includes('actorId'));
    const map = (await (await call(agent, '/staff/map/reports?bbox=-4.1,5.3,-3.9,5.5')).json()) as any;
    assert.ok(map.data.some((r: any) => r.id === data.id));
    const far = (await (await call(agent, '/staff/map/reports?bbox=0,0,1,1')).json()) as any;
    assert.equal(far.data.length, 0);
  } finally {
    // Le carré de test ne doit pas capter les vrais signalements.
    await prisma.$executeRaw`DELETE FROM territories WHERE name LIKE 'test-%'`;
    await app.close();
  }
});
