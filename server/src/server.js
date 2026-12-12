import http from 'node:http';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initRealtime } from './realtime/index.js';
import { seedDemoIfEmpty } from './scripts/demoData.js';

await connectDb();

// Hosted demos: fill a brand-new database with the demo accounts and sample data. A database that
// already has users or reports is never touched.
if (env.seedDemoIfEmpty) {
  const summary = await seedDemoIfEmpty();
  console.log(
    summary
      ? `SEED_DEMO_IF_EMPTY: empty database seeded (${summary.reports} reports, ${summary.accounts.length} demo accounts)`
      : 'SEED_DEMO_IF_EMPTY: database already has data, not seeding',
  );
}

const app = createApp();
const server = http.createServer(app);
initRealtime(server);

server.listen(env.port, () => {
  console.log(`API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
