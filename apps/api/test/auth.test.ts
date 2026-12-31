import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';
import { setupApp } from '../src/setup';

test('OTP via Wassoya, puis jetons', async () => {
  const sent: { to: string; content: string; auth?: string; url?: string }[] = [];
  const fake = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      sent.push({ ...JSON.parse(raw), auth: req.headers.authorization, url: req.url });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data: {} }));
    });
  });
  await new Promise<void>((resolve) => fake.listen(0, resolve));
  const app = await NestFactory.create(AppModule, { logger: false });
  setupApp(app);
  await app.listen(0);
  Object.assign(process.env, {
    SMS_DRIVER: 'wassoya',
    WASSOYA_BASE_URL: `http://localhost:${(fake.address() as { port: number }).port}`,
    WASSOYA_API_KEY: 'sk_test',
    WASSOYA_SENDER: 'Civism',
  });
  const base = `${(await app.getUrl()).replace('[::1]', 'localhost')}/api/v1`;
  const post = (path: string, body: object) =>
    fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const prisma = app.get(PrismaService);
  const phone = '2250700000000';
  try {
    await prisma.otpCode.deleteMany({ where: { phone: "2250700000000" } });
    await prisma.user.deleteMany({ where: { phone: "2250700000000" } });

    assert.equal((await post('/auth/otp/request', { phone: '33600000000' })).status, 400);
    assert.equal((await post('/auth/otp/request', { phone })).status, 200);
    assert.equal(sent[0].url, '/sms/messages');
    assert.equal(sent[0].auth, 'Bearer sk_test');
    assert.equal((await post('/auth/otp/request', { phone })).status, 429);

    const code = sent[0].content.match(/\d{6}/)![0];
    const wrong = code === '000000' ? '111111' : '000000';
    assert.equal((await post('/auth/otp/verify', { phone, code: wrong })).status, 400);
    const ok = await post('/auth/otp/verify', { phone, code });
    assert.equal(ok.status, 200);
    const { data } = (await ok.json()) as { data: { accessToken: string; refreshToken: string } };
    assert.equal((await post('/auth/otp/verify', { phone, code })).status, 400);

    const me = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${data.accessToken}` } });
    assert.equal(me.status, 200);
    assert.equal((await fetch(`${base}/me`)).status, 401);

    const rotated = await post('/auth/refresh', { refreshToken: data.refreshToken });
    assert.equal(rotated.status, 200);
    const next = (await rotated.json()) as { data: { refreshToken: string } };
    assert.equal((await post('/auth/refresh', { refreshToken: data.refreshToken })).status, 401);
    assert.equal((await post('/auth/refresh', { refreshToken: next.data.refreshToken })).status, 401);
  } finally {
    await app.close();
    fake.close();
  }
});
