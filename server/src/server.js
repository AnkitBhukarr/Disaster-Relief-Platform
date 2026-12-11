import http from 'node:http';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initRealtime } from './realtime/index.js';

await connectDb();
const app = createApp();
const server = http.createServer(app);
initRealtime(server);

server.listen(env.port, () => {
  console.log(`API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
