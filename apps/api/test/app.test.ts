import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/setup';

test('santé et catégories', async () => {
  const app = await NestFactory.create(AppModule, { logger: false });
  setupApp(app);
  await app.listen(0);
  try {
    const url = (await app.getUrl()).replace('[::1]', 'localhost');
    assert.equal((await fetch(`${url}/api/v1/health`)).status, 200);
    const body = await (await fetch(`${url}/api/v1/categories`)).json() as { data: unknown[] };
    assert.equal(body.data.length, 6);
  } finally {
    await app.close();
  }
});
