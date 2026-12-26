const socket = io();
let myName = null;
let currentState = null;
let solveBuffer = '';

socket.on('connect', () => {
  if (myName) {
    socket.emit('rejoinGame', myName);
  }
});

const VOWELS = ['A', 'E', 'I', 'O', 'U'];
const KB_ROWS = [
  ['Q','W','E','R','T','Y','U','I','O','P'],
  ['A','S','D','F','G','H','J','K','L'],
  ['Z','X','C','V','B','N','M']
];

// Simple Web Audio sound effects
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playTone(freq, duration, type = 'sine') {
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

socket.on('sound', (type) => {
  if (type === 'ding') { playTone(880, 0.25); setTimeout(() => playTone(1174, 0.3), 120); }
  if (type === 'buzzer') { playTone(160, 0.45, 'sawtooth'); }
  if (type === 'bankrupt') { playTone(220, 0.25, 'sawtooth'); setTimeout(() => playTone(150, 0.45, 'sawtooth'), 200); }
  if (type === 'win') {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.28), i * 140));
  }
});

socket.on('toast', (msg) => {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
});

function buildKeyboard() {
  KB_ROWS.forEach((row, idx) => {
    const container = document.getElementById(`kb-row-${idx + 1}`);
    container.innerHTML = '';
    row.forEach(letter => {
      const btn = document.createElement('button');
      btn.className = 'key-btn' + (VOWELS.includes(letter) ? ' vowel' : '');
      btn.id = `key-${letter}`;
      btn.textContent = letter;
      btn.onclick = () => onKeyClick(letter);
      container.appendChild(btn);
    });
  });
}

function drawWheel(wedges) {
  const canvas = document.getElementById('wheel-canvas');
  const ctx = canvas.getContext('2d');
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const radius = cx - 4;
  const arc = (2 * Math.PI) / wedges.length;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  wedges.forEach((w, i) => {
    const angle = i * arc - Math.PI / 2;
    ctx.beginPath();
    ctx.fillStyle = w.color;
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, angle, angle + arc);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle + arc / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = w.textColor;
    ctx.font = 'bold 14px Montserrat';
    ctx.fillText(w.label, radius - 12, 5);
    ctx.restore();
  });

  // Center hub
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, 2 * Math.PI);
  ctx.fillStyle = '#0b2545';
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 4;
  ctx.stroke();
}

function joinAs(name) {
  myName = name;
  socket.emit('joinGame', name);
  const badge = document.getElementById('whoami-badge');
  badge.textContent = `Playing as: ${name}`;
  badge.classList.remove('hidden');
}

function startGame() { socket.emit('startGame'); }
function nextRound() { socket.emit('nextRound'); }
function spinWheel() { socket.emit('spinWheel'); }
function enterBuyVowel() { socket.emit('enterBuyVowel'); }
function enterSolve() { solveBuffer = ''; document.getElementById('solve-display').textContent = ''; socket.emit('enterSolve'); }
function cancelAction() { solveBuffer = ''; socket.emit('cancelAction'); }
function resetGame() { if (confirm('Reset the whole game back to the lobby?')) socket.emit('resetGame'); }

function onKeyClick(letter) {
  if (!currentState) return;
  if (currentState.phase === 'SOLVE') {
    solveBuffer += letter;
    document.getElementById('solve-display').textContent = solveBuffer;
    return;
  }
  socket.emit('guessLetter', letter);
}

function solveBackspace() {
  solveBuffer = solveBuffer.slice(0, -1);
  document.getElementById('solve-display').textContent = solveBuffer;
}
function solveSpace() {
  solveBuffer += ' ';
  document.getElementById('solve-display').textContent = solveBuffer;
}
function submitSolve() {
  if (!solveBuffer.trim()) return;
  socket.emit('submitSolve', solveBuffer);
  solveBuffer = '';
}

function render(state) {
  currentState = state;

  // Toggle Lobby vs Game
  const lobbyView = document.getElementById('lobby-view');
  const gameView = document.getElementById('game-view');

  if (state.phase === 'LOBBY') {
    lobbyView.classList.remove('hidden');
    gameView.classList.add('hidden');
    ['Jarrett', 'Quinn', 'Brad'].forEach(n => {
      const btn = document.getElementById(`join-${n}`);
      const joined = state.players.some(p => p.name === n);
      btn.classList.toggle('joined', joined);
    });
    const names = state.players.map(p => p.name).join(', ');
    document.getElementById('lobby-status').textContent =
      state.players.length ? `Joined: ${names}` : 'Waiting for players to click their name...';
    document.getElementById('btn-start-game').classList.toggle('hidden', state.players.length < 2);
    return;
  }

  lobbyView.classList.add('hidden');
  gameView.classList.remove('hidden');

  // Scoreboard
  const sb = document.getElementById('scoreboard');
  sb.innerHTML = '';
  state.players.forEach((p, idx) => {
    const card = document.createElement('div');
    card.className = 'player-card' + (idx === state.activePlayerIndex ? ' active' : '');
    card.innerHTML = `
      <div class="p-name">${p.name} ${idx === state.activePlayerIndex ? '⭐' : ''}</div>
      <div class="p-round">$${p.roundScore.toLocaleString()}</div>
      <div class="p-total">Total Bank: $${p.totalScore.toLocaleString()}</div>
    `;
    sb.appendChild(card);
  });

  // Status banner
  document.getElementById('status-banner').textContent = state.message;

  // Puzzle Board
  if (state.puzzle) {
    document.getElementById('category-pill').textContent = state.puzzle.category;
    const board = document.getElementById('puzzle-board');
    board.innerHTML = '';
    const words = state.puzzle.phrase.split(' ');
    words.forEach(word => {
      const wg = document.createElement('div');
      wg.className = 'word-group';
      word.split('').forEach(ch => {
        const tile = document.createElement('div');
        if (state.revealedLetters.includes(ch)) {
          tile.className = 'tile revealed';
          tile.textContent = ch;
        } else {
          tile.className = 'tile hidden-letter';
          tile.textContent = '';
        }
        wg.appendChild(tile);
      });
      board.appendChild(wg);
    });
  }

  // Wheel rotation
  drawWheel(state.wedges);
  document.getElementById('wheel-canvas').style.transform = `rotate(${state.lastSpinAngle}deg)`;

  // Active player checks
  const activePlayer = state.players[state.activePlayerIndex];
  const isMyTurn = activePlayer && activePlayer.name === myName;

  document.getElementById('btn-spin').disabled = !(isMyTurn && state.phase === 'SPIN_OR_ACTION');
  document.getElementById('btn-buy-vowel').disabled = !(isMyTurn && state.phase === 'SPIN_OR_ACTION' && activePlayer.roundScore >= 250);
  document.getElementById('btn-solve').disabled = !(isMyTurn && state.phase === 'SPIN_OR_ACTION');
  document.getElementById('btn-cancel-vowel').classList.toggle('hidden', !(isMyTurn && state.phase === 'BUY_VOWEL'));
  document.getElementById('btn-next-round').classList.toggle('hidden', state.phase !== 'ROUND_OVER');

  // Solve Box
  document.getElementById('solve-box').classList.toggle('hidden', !(isMyTurn && state.phase === 'SOLVE'));

  // Onscreen Keyboard state
  KB_ROWS.flat().forEach(letter => {
    const btn = document.getElementById(`key-${letter}`);
    if (!btn) return;
    const isVowel = VOWELS.includes(letter);
    const alreadyGuessed = state.guessedLetters.includes(letter);

    if (!isMyTurn) {
      btn.disabled = true;
    } else if (state.phase === 'SOLVE') {
      btn.disabled = false;
    } else if (state.phase === 'GUESS_CONSONANT') {
      btn.disabled = isVowel || alreadyGuessed;
    } else if (state.phase === 'BUY_VOWEL') {
      btn.disabled = !isVowel || alreadyGuessed;
    } else {
      btn.disabled = true;
    }
  });
}

buildKeyboard();
socket.on('stateUpdate', render);
