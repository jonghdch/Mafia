import { createServer } from './server.js';

const port = Number(process.env.PORT ?? 2567);
const server = createServer();
await server.listen(port);
console.log(`mafia server listening on http://localhost:${port}`);
