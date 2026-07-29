import http from 'http';
import express from 'express';
import cors from 'cors';
import { Server } from 'colyseus';

const PORT = Number(process.env.PORT) || 2567;

const app = express();
app.use(cors());
app.use(express.json());

// Health check
app.get('/', (_req, res) => {
  res.json({
    name: '@zombie-survivor/server',
    status: 'ok',
    uptime: process.uptime(),
  });
});

const httpServer = http.createServer(app);
const gameServer = new Server({
  server: httpServer,
});

gameServer.listen(PORT);
console.log(`[server] listening on ws://localhost:${PORT}`);
