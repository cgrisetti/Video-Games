import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { Server } from 'socket.io';
import {
  getSessionFromRequest,
  getSessionFromSocket,
  loadBetaAuthConfig,
  registerBetaAuthRoutes,
  requireBetaAuthMiddleware,
} from './auth.js';
import { GameRoom } from './GameRoom.js';
import { BALANCE_PATCH_ID } from '../../shared/telemetry.js';
import { TelemetryRepository } from './telemetry/MatchTelemetryRecorder.js';
import {
  AbilityTriggerPayload,
  BuyUpgradePayload,
  BuyShopItemPayload,
  CastDeckVotePayload,
  DevFastForwardPayload,
  LobbyUpdatePayload,
  UnlockSkillNodePayload,
  PlaceTilePayload,
  PlayCardPayload,
  PlayerInputState,
  RotateDraftPayload,
  SelectDraftOptionPayload,
} from '../../shared/protocol.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3001;

const authConfig = loadBetaAuthConfig();

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
registerBetaAuthRoutes(app, authConfig);
app.use(requireBetaAuthMiddleware(authConfig));

const isBuiltDist = path.basename(path.resolve(__dirname, '../..')) === 'dist';
const repoRoot = isBuiltDist
  ? path.resolve(__dirname, '../../../..')
  : path.resolve(__dirname, '../..');
const distPath = path.resolve(repoRoot, 'client/dist');
app.use(express.static(distPath));

function isServerDevMode(): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (isBuiltDist && process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
    return false;
  }
  return true;
}

function generateSoloRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Math.floor(100 + Math.random() * 900)}`;
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

io.use((socket, next) => {
  if (!authConfig.enabled) {
    next();
    return;
  }
  const session = getSessionFromSocket(socket, authConfig);
  if (!session) {
    next(new Error('UNAUTHORIZED'));
    return;
  }
  socket.data.betaUser = session.username;
  next();
});

const rooms = new Map<string, GameRoom>();

function getOrCreateRoom(rawCode?: string): GameRoom {
  const cleaned =
    (rawCode || 'ABYS')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4) || 'ABYS';
  let room = rooms.get(cleaned);
  if (!room) {
    room = new GameRoom(io, cleaned);
    rooms.set(cleaned, room);
  }
  return room;
}

getOrCreateRoom('ABYS');

app.get('/api/health', (req, res) => {
  if (authConfig.enabled && !getSessionFromRequest(req, authConfig)) {
    res.json({
      status: 'ok',
      authEnabled: true,
    });
    return;
  }
  const defaultRoom = getOrCreateRoom('ABYS');
  res.json({
    status: 'ok',
    authEnabled: authConfig.enabled,
    roomsCount: rooms.size,
    snapshot: defaultRoom.getSnapshot(),
  });
});

app.get('/api/telemetry/matches', (req, res) => {
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
  const patch = typeof req.query.patch === 'string' && req.query.patch.trim()
    ? req.query.patch.trim()
    : undefined;
  const matches = TelemetryRepository.getInstance().listMatches(limit, patch);
  res.json({
    balancePatchId: patch || BALANCE_PATCH_ID,
    count: matches.length,
    matches,
  });
});

app.get('/api/telemetry/matches/:matchId', (req, res) => {
  const report = TelemetryRepository.getInstance().getMatch(req.params.matchId);
  if (!report) {
    res.status(404).json({ error: 'Match telemetry report not found' });
    return;
  }
  res.json(report);
});

app.get('/api/telemetry/summary', (req, res) => {
  const patch =
    typeof req.query.patch === 'string' && req.query.patch.trim()
      ? req.query.patch.trim()
      : BALANCE_PATCH_ID;
  const summary = TelemetryRepository.getInstance().getAggregateSummary(patch);
  res.json(summary);
});

app.get('/room/:code', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

io.on('connection', (socket) => {
  const requestedCode =
    (socket.handshake.query.room as string) ||
    (socket.handshake.auth?.room as string) ||
    'ABYS';
  const handshakeFastMatch =
    socket.handshake.query.fastMatch === '1' ||
    socket.handshake.auth?.fastMatch === true;
  let currentRoom = getOrCreateRoom(requestedCode);
  if (handshakeFastMatch) {
    currentRoom.setFastMatch(true);
  }

  const player = currentRoom.addPlayer(socket);
  if (!player) {
    socket.emit('room_full', { message: 'This 4-player room is currently full.' });
    socket.disconnect(true);
    return;
  }

  socket.emit('welcome', {
    playerId: socket.id,
    roomCode: currentRoom.roomCode,
    hostPlayerId: currentRoom.getHostPlayerId(),
    snapshot: currentRoom.getSnapshot(),
  });

  socket.on('join_room', (payload: { roomCode: string; fastMatch?: boolean }) => {
    if (!payload || !payload.roomCode) return;
    const nextCode = payload.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (!nextCode) return;
    if (nextCode === currentRoom.roomCode) {
      if (payload.fastMatch) {
        currentRoom.setFastMatch(true);
      }
      return;
    }

    currentRoom.removePlayer(socket.id);
    socket.leave(currentRoom.roomCode);

    currentRoom = getOrCreateRoom(nextCode);
    if (payload.fastMatch) {
      currentRoom.setFastMatch(true);
    }
    const player = currentRoom.addPlayer(socket);
    if (!player) {
      socket.emit('room_full', { message: 'This 4-player room is currently full.' });
      socket.disconnect(true);
      return;
    }
    socket.emit('welcome', {
      playerId: socket.id,
      roomCode: currentRoom.roomCode,
      hostPlayerId: currentRoom.getHostPlayerId(),
      snapshot: currentRoom.getSnapshot(),
    });
  });

  socket.on('lobby_update', (payload: LobbyUpdatePayload) => {
    currentRoom.handleLobbyUpdate(socket.id, payload);
  });

  socket.on('cast_deck_vote', (payload: CastDeckVotePayload) => {
    if (payload && payload.deckId) {
      currentRoom.handleCastDeckVote(socket.id, payload);
    }
  });

  socket.on('lobby_add_bot', () => {
    currentRoom.addBot();
  });

  socket.on('lobby_clear_bots', () => {
    currentRoom.removeBots();
  });

  socket.on('leave_room', () => {
    if (!currentRoom.hasOtherHumanPlayers(socket.id)) {
      currentRoom.resetToLobby();
      return;
    }
    const prevRoom = currentRoom;
    prevRoom.removePlayer(socket.id);
    socket.leave(prevRoom.roomCode);

    const soloCode = generateSoloRoomCode();
    currentRoom = getOrCreateRoom(soloCode);
    const soloPlayer = currentRoom.addPlayer(socket);
    if (!soloPlayer) {
      socket.emit('room_full', { message: 'Could not create a solo lobby room.' });
      return;
    }
    socket.emit('welcome', {
      playerId: socket.id,
      roomCode: currentRoom.roomCode,
      hostPlayerId: currentRoom.getHostPlayerId(),
      snapshot: currentRoom.getSnapshot(),
    });
  });

  socket.on('reset_lobby', () => {
    if (!currentRoom.isHost(socket.id)) {
      socket.emit('lobby_reset_rejected', {
        message: 'Only the room host can reset the match for everyone.',
      });
      return;
    }
    currentRoom.resetToLobby();
  });

  socket.on('player_input', (input: PlayerInputState) => {
    currentRoom.handleInput(socket.id, input);
  });

  socket.on('ability_trigger', (payload: AbilityTriggerPayload) => {
    currentRoom.handleAbilityTrigger(socket.id, payload);
  });

  socket.on('open_chest', () => {
    currentRoom.handleOpenChest(socket.id);
  });

  socket.on('select_draft_option', (payload: SelectDraftOptionPayload) => {
    currentRoom.handleSelectDraftOption(socket.id, payload);
  });

  socket.on('rotate_draft', (payload?: RotateDraftPayload) => {
    currentRoom.handleRotateDraft(socket.id, payload);
  });

  socket.on('place_tile', (payload: PlaceTilePayload) => {
    currentRoom.handlePlaceTile(socket.id, payload);
  });

  socket.on('opening_draft_ai_assist', () => {
    currentRoom.handleOpeningDraftAiAssist(socket.id);
  });

  socket.on('unlock_skill_node', (payload: UnlockSkillNodePayload) => {
    currentRoom.handleUnlockSkillNode(socket.id, payload);
  });

  socket.on('play_card', (payload: PlayCardPayload) => {
    currentRoom.handlePlayCard(socket.id, payload);
  });

  socket.on('buy_upgrade', (payload: BuyUpgradePayload) => {
    currentRoom.handleBuyUpgrade(socket.id, payload);
  });

  socket.on('buy_shop_item', (payload: BuyShopItemPayload) => {
    currentRoom.handleBuyShopItem(socket.id, payload);
  });

  socket.on('director_trigger', (payload: { kind: 'miniboss' | 'zeppelin' }) => {
    if (!isServerDevMode()) {
      socket.emit('director_trigger_rejected', {
        message: 'Director triggers are only available in development mode.',
      });
      return;
    }
    if (payload && (payload.kind === 'miniboss' || payload.kind === 'zeppelin')) {
      currentRoom.triggerDirectorEvent(payload.kind);
    }
  });

  socket.on('dev_fast_forward', (payload: DevFastForwardPayload) => {
    currentRoom.handleDevFastForward(payload || {});
  });

  socket.on('disconnect', () => {
    currentRoom.removePlayer(socket.id);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Procedura MOBA Extraction Server] Listening on http://localhost:${PORT}`);
  if (authConfig.mode === 'whitelist') {
    console.log(
      `[Procedura Auth] Beta whitelist gate ENABLED (${authConfig.whitelist.size} whitelisted player(s)).`
    );
  } else if (authConfig.mode === 'invite_code') {
    console.log('[Procedura Auth] Shared beta invite code gate ENABLED.');
  } else {
    console.log(
      '[Procedura Auth] Beta gate DISABLED (set BETA_WHITELIST or BETA_INVITE_CODE to enable).'
    );
  }
});
