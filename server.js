const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// Load puzzles
const puzzles = JSON.parse(fs.readFileSync(path.join(__dirname, 'puzzles.json'), 'utf8'));

// Wheel wedges configuration
const WHEEL_WEDGES = [
  { label: '$500', value: 500, color: '#FF6B6B', textColor: '#fff' },
  { label: '$600', value: 600, color: '#FFD93D', textColor: '#1a2a3a' },
  { label: '$700', value: 700, color: '#00C9A7', textColor: '#fff' },
  { label: 'BANKRUPT', value: 'BANKRUPT', color: '#1a2a3a', textColor: '#fff' },
  { label: '$800', value: 800, color: '#FF9F1C', textColor: '#fff' },
  { label: '$550', value: 550, color: '#4ECDC4', textColor: '#1a2a3a' },
  { label: '$900', value: 900, color: '#E84393', textColor: '#fff' },
  { label: 'LOSE A TURN', value: 'LOSE_TURN', color: '#FFFFFF', textColor: '#1a2a3a' },
  { label: '$650', value: 650, color: '#00B4D8', textColor: '#fff' },
  { label: '$1000', value: 1000, color: '#9B5DE5', textColor: '#fff' },
  { label: '$500', value: 500, color: '#F15BB5', textColor: '#fff' },
  { label: '$2500', value: 2500, color: '#FFD166', textColor: '#1a2a3a' },
  { label: '$750', value: 750, color: '#06D6A0', textColor: '#1a2a3a' },
  { label: 'BANKRUPT', value: 'BANKRUPT', color: '#1a2a3a', textColor: '#fff' },
  { label: '$850', value: 850, color: '#FF7B54', textColor: '#fff' },
  { label: '$600', value: 600, color: '#38B6FF', textColor: '#fff' }
];

const VOWELS = ['A', 'E', 'I', 'O', 'U'];
const VOWEL_COST = 250;

// Game State
const ALLOWED_NAMES = ['Jarrett', 'Quinn', 'Brad'];
let gameState = {
  players: [], // { id, name, roundScore, totalScore, connected }
  activePlayerIndex: 0,
  phase: 'LOBBY', // LOBBY, SPIN_OR_ACTION, GUESS_CONSONANT, BUY_VOWEL, SOLVE, ROUND_OVER
  puzzle: null,
  revealedLetters: [],
  guessedLetters: [],
  currentSpinValue: null,
  lastSpinAngle: 0,
  usedPuzzleIndices: [],
  message: 'Waiting for Jarrett, Quinn, or Brad to join...',
  roundNumber: 0,
  wedges: WHEEL_WEDGES
};

function pickNewPuzzle() {
  if (gameState.usedPuzzleIndices.length >= puzzles.length) {
    gameState.usedPuzzleIndices = [];
  }
  let idx;
  do {
    idx = Math.floor(Math.random() * puzzles.length);
  } while (gameState.usedPuzzleIndices.includes(idx));
  gameState.usedPuzzleIndices.push(idx);
  return puzzles[idx];
}

function getActivePlayer() {
  return gameState.players[gameState.activePlayerIndex] || null;
}

function nextTurn() {
  if (gameState.players.length === 0) return;
  gameState.activePlayerIndex = (gameState.activePlayerIndex + 1) % gameState.players.length;
  gameState.phase = 'SPIN_OR_ACTION';
  gameState.currentSpinValue = null;
  const p = getActivePlayer();
  gameState.message = `It's ${p.name}'s turn! Spin the wheel, buy a vowel, or solve.`;
}

function broadcastState() {
  io.emit('stateUpdate', gameState);
}

io.on('connection', (socket) => {
  socket.emit('stateUpdate', gameState);

  socket.on('joinGame', (name) => {
    if (!ALLOWED_NAMES.includes(name)) return;

    let existing = gameState.players.find(p => p.name === name);
    if (existing) {
      existing.id = socket.id;
      existing.connected = true;
    } else {
      gameState.players.push({
        id: socket.id,
        name: name,
        roundScore: 0,
        totalScore: 0,
        connected: true
      });
    }

    socket.playerName = name;
    gameState.message = `${name} joined the game!`;
    broadcastState();
  });

  socket.on('startGame', () => {
    if (gameState.players.length < 2) {
      socket.emit('toast', 'Need at least 2 players (Jarrett, Quinn, or Brad) to start!');
      return;
    }
    gameState.roundNumber = 1;
    gameState.players.forEach(p => { p.roundScore = 0; p.totalScore = 0; });
    startNewRound(0);
  });

  socket.on('nextRound', () => {
    if (gameState.players.length < 2) return;
    gameState.roundNumber += 1;
    const nextStarter = (gameState.activePlayerIndex + 1) % gameState.players.length;
    startNewRound(nextStarter);
  });

  function startNewRound(starterIndex) {
    gameState.puzzle = pickNewPuzzle();
    gameState.revealedLetters = [];
    gameState.guessedLetters = [];
    gameState.currentSpinValue = null;
    gameState.activePlayerIndex = starterIndex;
    gameState.phase = 'SPIN_OR_ACTION';
    gameState.players.forEach(p => { p.roundScore = 0; });
    const p = getActivePlayer();
    gameState.message = `Round ${gameState.roundNumber}! ${p.name}, spin the wheel to start!`;
    broadcastState();
  }

  socket.on('spinWheel', () => {
    const active = getActivePlayer();
    if (!active || active.id !== socket.id || gameState.phase !== 'SPIN_OR_ACTION') return;

    const wedgeIndex = Math.floor(Math.random() * WHEEL_WEDGES.length);
    const wedge = WHEEL_WEDGES[wedgeIndex];
    const wedgeAngle = 360 / WHEEL_WEDGES.length;
    // Spin at least 5 full rotations + land in the middle of the chosen wedge
    const targetRotation = gameState.lastSpinAngle + (360 * 5) + (360 - (wedgeIndex * wedgeAngle + wedgeAngle / 2) - (gameState.lastSpinAngle % 360));
    gameState.lastSpinAngle = targetRotation;
    gameState.phase = 'SPINNING';
    gameState.message = `${active.name} is spinning the wheel...`;
    broadcastState();

    setTimeout(() => {
      if (wedge.value === 'BANKRUPT') {
        active.roundScore = 0;
        gameState.message = `OH NO! ${active.name} hit BANKRUPT!`;
        io.emit('sound', 'bankrupt');
        broadcastState();
        setTimeout(() => { nextTurn(); broadcastState(); }, 1800);
      } else if (wedge.value === 'LOSE_TURN') {
        gameState.message = `${active.name} landed on LOSE A TURN!`;
        io.emit('sound', 'buzzer');
        broadcastState();
        setTimeout(() => { nextTurn(); broadcastState(); }, 1800);
      } else {
        gameState.currentSpinValue = wedge.value;
        gameState.phase = 'GUESS_CONSONANT';
        gameState.message = `${active.name} spun ${wedge.label}! Pick a consonant on the keyboard.`;
        broadcastState();
      }
    }, 3200);
  });

  socket.on('guessLetter', (letter) => {
    const active = getActivePlayer();
    if (!active || active.id !== socket.id) return;
    letter = letter.toUpperCase();
    if (gameState.guessedLetters.includes(letter)) return;

    const isVowel = VOWELS.includes(letter);

    if (gameState.phase === 'GUESS_CONSONANT' && isVowel) return;
    if (gameState.phase === 'BUY_VOWEL' && !isVowel) return;
    if (gameState.phase !== 'GUESS_CONSONANT' && gameState.phase !== 'BUY_VOWEL') return;

    if (gameState.phase === 'BUY_VOWEL') {
      if (active.roundScore < VOWEL_COST) return;
      active.roundScore -= VOWEL_COST;
    }

    gameState.guessedLetters.push(letter);
    const matches = gameState.puzzle.phrase.split('').filter(ch => ch === letter).length;

    if (matches > 0) {
      gameState.revealedLetters.push(letter);
      if (!isVowel) {
        active.roundScore += matches * gameState.currentSpinValue;
      }
      io.emit('sound', 'ding');
      gameState.message = `YES! There ${matches === 1 ? 'is 1' : 'are ' + matches} '${letter}'${matches === 1 ? '' : 's'}! ${active.name}'s turn continues.`;

      // Check if all letters are revealed
      const remaining = gameState.puzzle.phrase.replace(/[^A-Z]/g, '').split('').some(ch => !gameState.revealedLetters.includes(ch));
      if (!remaining) {
        active.totalScore += active.roundScore;
        gameState.phase = 'ROUND_OVER';
        gameState.message = `${active.name} completed the puzzle and wins $${active.roundScore}!`;
        io.emit('sound', 'win');
      } else {
        gameState.phase = 'SPIN_OR_ACTION';
      }
    } else {
      io.emit('sound', 'buzzer');
      gameState.message = `Sorry, no '${letter}'!`;
      broadcastState();
      setTimeout(() => { nextTurn(); broadcastState(); }, 1200);
      return;
    }
    broadcastState();
  });

  socket.on('enterBuyVowel', () => {
    const active = getActivePlayer();
    if (!active || active.id !== socket.id || gameState.phase !== 'SPIN_OR_ACTION') return;
    if (active.roundScore < VOWEL_COST) {
      socket.emit('toast', `You need at least $${VOWEL_COST} to buy a vowel.`);
      return;
    }
    gameState.phase = 'BUY_VOWEL';
    gameState.message = `${active.name}, pick a vowel ($250).`;
    broadcastState();
  });

  socket.on('cancelAction', () => {
    const active = getActivePlayer();
    if (!active || active.id !== socket.id) return;
    if (gameState.phase === 'BUY_VOWEL' || gameState.phase === 'SOLVE') {
      gameState.phase = 'SPIN_OR_ACTION';
      gameState.message = `It's ${active.name}'s turn! Spin the wheel, buy a vowel, or solve.`;
      broadcastState();
    }
  });

  socket.on('enterSolve', () => {
    const active = getActivePlayer();
    if (!active || active.id !== socket.id || gameState.phase !== 'SPIN_OR_ACTION') return;
    gameState.phase = 'SOLVE';
    gameState.message = `${active.name}, use the onscreen keyboard to solve the puzzle!`;
    broadcastState();
  });

  socket.on('submitSolve', (guess) => {
    const active = getActivePlayer();
    if (!active || active.id !== socket.id || gameState.phase !== 'SOLVE') return;
    const normalizedGuess = guess.replace(/[^A-Z]/gi, '').toUpperCase();
    const normalizedAnswer = gameState.puzzle.phrase.replace(/[^A-Z]/gi, '').toUpperCase();

    if (normalizedGuess === normalizedAnswer) {
      // Reveal all letters
      gameState.revealedLetters = [...new Set(gameState.puzzle.phrase.replace(/[^A-Z]/g, '').split(''))];
      active.totalScore += Math.max(active.roundScore, 1000);
      gameState.phase = 'ROUND_OVER';
      gameState.message = `BOOM! ${active.name} solved it: "${gameState.puzzle.phrase}"!`;
      io.emit('sound', 'win');
    } else {
      io.emit('sound', 'buzzer');
      gameState.message = `Not quite, ${active.name}!`;
      broadcastState();
      setTimeout(() => { nextTurn(); broadcastState(); }, 1500);
      return;
    }
    broadcastState();
  });

  socket.on('resetGame', () => {
    gameState.phase = 'LOBBY';
    gameState.players = gameState.players.filter(p => p.connected);
    gameState.players.forEach(p => { p.roundScore = 0; p.totalScore = 0; });
    gameState.puzzle = null;
    gameState.revealedLetters = [];
    gameState.guessedLetters = [];
    gameState.roundNumber = 0;
    gameState.message = 'Game reset. Waiting for players to start!';
    broadcastState();
  });

  socket.on('disconnect', () => {
    const p = gameState.players.find(pl => pl.id === socket.id);
    if (p) {
      p.connected = false;
      broadcastState();
    }
  });
});

server.listen(PORT, () => {
  console.log(`Florida Keys Wheel of Fortune running on port ${PORT}`);
});
