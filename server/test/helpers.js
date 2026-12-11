import http from 'node:http';
import supertest from 'supertest';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { closeRealtime, initRealtime } from '../src/realtime/index.js';
import { DEMO_PASSWORD, seedDemoData } from '../src/scripts/demoData.js';

export const TEST_DB = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/disaster_relief_test';

export async function startTestServer() {
  if (!/test/i.test(TEST_DB)) throw new Error('Refusing to run tests against a database without "test" in its name');
  await connectDb(TEST_DB);
  await seedDemoData();
  const app = createApp();
  const server = http.createServer(app);
  initRealtime(server);
  await new Promise((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    server,
    url,
    request: () => supertest(app),
    async login(email) {
      const agent = supertest.agent(app);
      const res = await agent.post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
      if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
      agent.cookie = res.headers['set-cookie'][0].split(';')[0];
      agent.user = res.body.data.user;
      return agent;
    },
    async reseed() {
      await seedDemoData();
    },
    async stop() {
      await closeRealtime();
      await new Promise((r) => server.close(r));
      await disconnectDb();
    },
  };
}

export const sampleReport = (over = {}) => ({
  category: 'WATER',
  title: 'Drinking water needed near community hall',
  description: 'Several households report no clean drinking water.',
  urgency: 'HIGH',
  location: { type: 'Point', coordinates: [75.12, 27.67] },
  locationLabel: 'Community hall area',
  contactName: 'Test person',
  contactPhone: '+91 99999 00000',
  contactVisibility: 'COORDINATORS_ONLY',
  ...over,
});
