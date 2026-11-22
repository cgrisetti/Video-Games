import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { Server } from 'socket.io';
import { GameRoom } from './GameRoom.js';
import {
  AbilityTriggerPayload,
  BuyUpgradePayload,
  CastDeckVotePayload,
  LobbyUpdatePayload,
  PickTalentPayload,
  PlaceTilePayload,
  PlayCardPayload,
  PlayerInputState,
  RotateDraftPayload,
  SelectDraftOptionPayload,
} from '../../shared/protocol.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3001;

const app = express();
app.use(cors());
app.use(express.json());
const distPath = path.resolve(__dirname, '../../client/dist');
app.use(express.static(distPath));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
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

app.get('/api/health', (_req, res) => {
  const defaultRoom = getOrCreateRoom('ABYS');
  res.json({
    status: 'ok',
    roomsCount: rooms.size,
    snapshot: defaultRoom.getSnapshot(),
  });
});

app.get('/room/:code', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

io.on('connection', (socket) => {
  const requestedCode =
    (socket.handshake.query.room as string) ||
    (socket.handshake.auth?.room as string) ||
    'ABYS';
  let currentRoom = getOrCreateRoom(requestedCode);

  const player = currentRoom.addPlayer(socket);
  if (!player) {
    socket.emit('room_full', { message: 'This 4-player room is currently full.' });
    socket.disconnect(true);
    return;
  }

  socket.emit('welcome', {
    playerId: socket.id,
    roomCode: currentRoom.roomCode,
    snapshot: currentRoom.getSnapshot(),
  });

  socket.on('join_room', (payload: { roomCode: string }) => {
    if (!payload || !payload.roomCode) return;
    const nextCode = payload.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (!nextCode || nextCode === currentRoom.roomCode) return;

    currentRoom.removePlayer(socket.id);
    socket.leave(currentRoom.roomCode);

    currentRoom = getOrCreateRoom(nextCode);
    currentRoom.addPlayer(socket);
    socket.emit('welcome', {
      playerId: socket.id,
      roomCode: currentRoom.roomCode,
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

  socket.on('reset_lobby', () => {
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

  socket.on('pick_talent', (payload: PickTalentPayload) => {
    currentRoom.handlePickTalent(socket.id, payload);
  });

  socket.on('play_card', (payload: PlayCardPayload) => {
    currentRoom.handlePlayCard(socket.id, payload);
  });

  socket.on('buy_upgrade', (payload: BuyUpgradePayload) => {
    currentRoom.handleBuyUpgrade(socket.id, payload);
  });

  socket.on('director_trigger', (payload: { kind: 'miniboss' | 'zeppelin' }) => {
    if (payload && (payload.kind === 'miniboss' || payload.kind === 'zeppelin')) {
      currentRoom.triggerDirectorEvent(payload.kind);
    }
  });

  socket.on('disconnect', () => {
    currentRoom.removePlayer(socket.id);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Procedura MOBA Extraction Server] Listening on http://localhost:${PORT}`);
});
