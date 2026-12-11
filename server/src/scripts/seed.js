import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { seedDemoData } from './demoData.js';

if (env.isProd && process.env.ALLOW_PROD_SEED !== 'true') {
  console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=true if you really mean it.');
  process.exit(1);
}

await connectDb();
const summary = await seedDemoData();
console.log('Seeded demo data (this wipes existing data in the target database).');
console.table(summary.accounts);
console.log(`Password for all demo accounts (local dev only): ${summary.password}`);
console.log(`Reports: ${summary.reports}  Tasks: ${summary.tasks}  Resources: ${summary.resources}`);
console.log(`Unverified sample reference code: ${summary.unverifiedReference}`);
await disconnectDb();
