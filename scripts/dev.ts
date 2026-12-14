import { startDevelopmentServer } from '../server/development.ts';

const server = await startDevelopmentServer(process.env);
process.once('SIGINT', () => { void server.close(); });
process.once('SIGTERM', () => { void server.close(); });
console.log(`Rubber Duckie: ${server.origin}`);
