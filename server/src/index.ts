import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import colyseus from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GameRoom } from './rooms/GameRoom';

const { Server } = colyseus;

const PORT = Number(process.env.PORT) || 2567;

const app = express();
app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (_req, res) => {
  res.json({
    name: '@zombie-survivor/server',
    status: 'ok',
    uptime: process.uptime(),
  });
});

// Serve the built client from the same origin, so a single tunnel/URL hosts both
// the game and its websocket server (no CORS, no separate static host needed).
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../client/dist');
if (fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.use(express.static(clientDist));
  // SPA fallback for invite links (?room=...), but never swallow Colyseus routes
  app.get(/^\/(?!matchmake|game)/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  console.log(`[server] serving client from ${clientDist}`);
} else {
  console.log('[server] no client build found; run: npm run build --workspace=client');
}

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
    pingInterval: 5000,
    pingMaxRetries: 3,
  }),
});

// Register game room
gameServer.define('game', GameRoom);

gameServer.listen(PORT);
console.log(`[server] listening on http://localhost:${PORT}`);
