/* =====================================================================
   Jenihas Gamming Hub – game.js
   Modules: Wallet | Router | Crash Game | Stack Tower | Payments
   ===================================================================== */

'use strict';

/* ═══════════════════════════════════════════════════
   1. AUTH & USER MODULE
   ═══════════════════════════════════════════════════ */
const Auth = {
    get currentUser() {
        return JSON.parse(localStorage.getItem('jhg_user') || 'null');
    },
    set currentUser(user) {
        localStorage.setItem('jhg_user', JSON.stringify(user));
    },
    register(username, phone, password) {
        const user = { username, phone, password, balance: 0, savedMethods: {} };
        this.currentUser = user;
        this.login(phone, password);
    },
    login(phone, password) {
        const user = this.currentUser;
        if (user && user.phone === phone && user.password === password) {
            showScreen('lobby');
            Wallet.refresh();
            showToast(`Welcome back, ${user.username}!`);
            return true;
        }
        return false;
    },
    logout() {
        localStorage.removeItem('jhg_user');
        showScreen('register-screen');
    }
};

/* ═══════════════════════════════════════════════════
   2. WALLET & PAYMENTS
   ═══════════════════════════════════════════════════ */
const Wallet = {
    get balance() {
        const user = Auth.currentUser;
        return user ? parseFloat(user.balance || 0) : 0;
    },
    set balance(v) {
        const user = Auth.currentUser;
        if (user) {
            user.balance = Math.max(0, v);
            Auth.currentUser = user;
            Wallet.refresh();
        }
    },
    get savedMethods() {
        const user = Auth.currentUser;
        return user ? (user.savedMethods || {}) : {};
    },
    saveMethod(type, phone) {
        const user = Auth.currentUser;
        if (user) {
            user.savedMethods[type] = phone;
            Auth.currentUser = user;
        }
    },
    deposit(amount) {
        this.balance = this.balance + amount;
        addHistoryBadge(null, false, 'deposit');
    },
    withdraw(amount) {
        this.balance = this.balance - amount;
    },
    refresh() {
        const user = Auth.currentUser;
        if (!user) return;
        const b = this.balance.toFixed(2) + ' ETB';
        document.getElementById('lobbyBalance').textContent = b;
        document.getElementById('crashBalance').textContent = b;
        document.getElementById('stackBalance').textContent = b;
        // Update user bar
        const nameEl = document.getElementById('userName');
        const avatarEl = document.getElementById('userAvatar');
        if (nameEl) nameEl.textContent = user.username || 'Player';
        if (avatarEl) avatarEl.textContent = (user.username || 'P').charAt(0).toUpperCase();
    }
};

/* ═══════════════════════════════════════════════════
   2. TOAST
   ═══════════════════════════════════════════════════ */
const toast = document.getElementById('toast');
let toastTimer;
function showToast(msg, type = 'success') {
    toast.textContent = msg;
    toast.className = `toast show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3000);
}


/* ═══════════════════════════════════════════════════
   4. CRASH GAME
   ═══════════════════════════════════════════════════ */
const crashCanvas = document.getElementById('crashCanvas');
const crashCtx = crashCanvas.getContext('2d');
const multDisplay = document.getElementById('crashMultiplierDisplay');
const statusLabel = document.getElementById('crashStatusLabel');
const betBtn = document.getElementById('crashBetBtn');
const cashoutBtn = document.getElementById('crashCashoutBtn');
const betInput = document.getElementById('crashBetInput');
const betHint = document.getElementById('crashBetHint');
const roundHistEl = document.getElementById('crashRoundHistory');
const chipBtns = document.querySelectorAll('.chip-btn');

const PHASES = { WAIT: 'WAIT', RUNNING: 'RUNNING', CRASHED: 'CRASHED' };
let crashPhase = PHASES.WAIT;
let crashMult = 1.00;
let crashTarget = 1.00;
let crashElapsed = 0;
let lastCrashTs = 0;
let playerBet = 0;
let betPlaced = false;
let cashedOut = false;
let graphPoints = [];  // [{x,y}] in pixel coords
let countdown = 5;
let countdownInterval;
let crashAnimFrame;
let cW = 0, cH = 0;
const CRASH_RESULTS = [];

// chip shortcuts
chipBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        betInput.value = btn.dataset.val;
        betHint.textContent = '';
    });
});

function generateCrashTarget() {
    // house edge ~5%, min 1.00
    const r = Math.random();
    if (r < 0.01) return 1.00;                 // 1% instant bust
    return Math.max(1.01, 0.99 / (1 - r));     // exponential dist
}

function initCrashScreen() {
    resizeCrash();
    if (crashPhase === PHASES.WAIT) startCountdown();
}

function resizeCrash() {
    const wrap = document.querySelector('.crash-graph-wrap');
    cW = wrap.clientWidth;
    cH = wrap.clientHeight;
    crashCanvas.width = cW * (window.devicePixelRatio || 1);
    crashCanvas.height = cH * (window.devicePixelRatio || 1);
    crashCtx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
}

function startCountdown() {
    crashPhase = PHASES.WAIT;
    countdown = 5;
    betBtn.disabled = false;
    betBtn.classList.remove('hidden');
    cashoutBtn.classList.add('hidden');
    multDisplay.className = 'crash-mult-display';
    multDisplay.textContent = '1.00×';
    statusLabel.textContent = `Next round in ${countdown}s`;
    drawCrashGraph();

    countdownInterval = setInterval(() => {
        countdown--;
        statusLabel.textContent = countdown > 0
            ? `Next round in ${countdown}s`
            : 'Starting…';
        if (countdown <= 0) {
            clearInterval(countdownInterval);
            startCrashRound();
        }
    }, 1000);
}

function startCrashRound() {
    crashTarget = generateCrashTarget();
    crashMult = 1.00;
    crashElapsed = 0;
    graphPoints = [];
    cashedOut = false;

    // Deduct bet if placed
    if (betPlaced) {
        // already deducted at bet-placement time
    }

    crashPhase = PHASES.RUNNING;
    statusLabel.textContent = betPlaced ? `Bet: ${playerBet.toFixed(2)} ETB` : 'No bet placed';
    betBtn.disabled = true;

    lastCrashTs = performance.now();
    cancelAnimationFrame(crashAnimFrame);
    crashLoop(performance.now());
}

betBtn.addEventListener('click', () => {
    const amt = parseFloat(betInput.value);
    if (!amt || amt < 5) { betHint.textContent = 'Min bet is 5 ETB'; return; }
    if (amt > 50000) { betHint.textContent = 'Max bet is 50,000 ETB'; return; }
    if (amt > Wallet.balance) { betHint.textContent = 'Insufficient balance'; return; }
    betHint.textContent = '';
    playerBet = amt;
    betPlaced = true;
    Wallet.withdraw(amt);
    betBtn.classList.add('hidden');
    cashoutBtn.classList.remove('hidden');
    statusLabel.textContent = `Bet placed: ${playerBet.toFixed(2)} ETB – Cash out!`;
});

cashoutBtn.addEventListener('click', () => {
    if (crashPhase !== PHASES.RUNNING || cashedOut || !betPlaced) return;
    cashedOut = true;
    const winnings = playerBet * crashMult;
    Wallet.deposit(winnings);
    cashoutBtn.classList.add('hidden');
    multDisplay.className = 'crash-mult-display cashed';
    statusLabel.textContent = `Cashed out! Won ${winnings.toFixed(2)} ETB 🎉`;
    showToast(`✅ Cashed out at ${crashMult.toFixed(2)}× — +${winnings.toFixed(2)} ETB`, 'success');
    addCrashResult(crashMult, true);
    betPlaced = false;
});

function crashLoop(ts) {
    const dt = ts - lastCrashTs;
    lastCrashTs = ts;
    crashElapsed += dt;

    // multiplier growth: e^(elapsed * k)
    crashMult = parseFloat(Math.pow(Math.E, crashElapsed * 0.00008).toFixed(2));

    if (crashMult >= crashTarget && !cashedOut) {
        // BUST
        crashPhase = PHASES.CRASHED;
        crashMult = parseFloat(crashTarget.toFixed(2));
        multDisplay.textContent = crashMult.toFixed(2) + '×';
        multDisplay.className = 'crash-mult-display busted';
        statusLabel.textContent = '💥 BUSTED!';

        if (betPlaced && !cashedOut) {
            showToast(`💥 Busted at ${crashMult.toFixed(2)}× — Lost ${playerBet.toFixed(2)} ETB`, 'error');
            addCrashResult(crashMult, false);
            betPlaced = false;
        }
        cashoutBtn.classList.add('hidden');

        drawCrashGraph(true);
        setTimeout(startCountdown, 3000);
        return;
    }

    multDisplay.textContent = crashMult.toFixed(2) + '×';
    drawCrashGraph(false);
    crashAnimFrame = requestAnimationFrame(crashLoop);
}

function drawCrashGraph(isBusted = false) {
    crashCtx.clearRect(0, 0, cW, cH);

    // Background
    crashCtx.fillStyle = '#050e07';
    crashCtx.fillRect(0, 0, cW, cH);

    // Grid
    drawGrid();

    // Axes
    const padL = 44, padB = 28, padR = 10, padT = 18;
    const graphW = cW - padL - padR;
    const graphH = cH - padB - padT;

    // Build curve points based on elapsed time
    const MAX_DURATION = 30000; // 30s before graph fills
    const maxMult = Math.max(crashMult * 1.3, 2);

    function multToY(m) {
        return padT + graphH - (Math.log(m) / Math.log(maxMult)) * graphH;
    }
    function timeToX(t) {
        return padL + (t / MAX_DURATION) * graphW;
    }

    // Draw axis labels
    crashCtx.fillStyle = '#3a5c40';
    crashCtx.font = '10px Exo 2, sans-serif';
    crashCtx.textAlign = 'right';
    [1, 2, 5, 10, 20].forEach(m => {
        if (m <= maxMult) {
            const y = multToY(m);
            crashCtx.fillText(m + '×', padL - 5, y + 4);
            crashCtx.beginPath();
            crashCtx.strokeStyle = 'rgba(0,200,83,0.08)';
            crashCtx.lineWidth = 1;
            crashCtx.moveTo(padL, y);
            crashCtx.lineTo(cW - padR, y);
            crashCtx.stroke();
        }
    });

    if (crashPhase === PHASES.WAIT) return;

    // Draw the curve
    const color = isBusted ? '#ff3d3d' : '#00c853';
    const pts = [];
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
        const t = (crashElapsed / steps) * i;
        const m = Math.pow(Math.E, t * 0.00008);
        if (m > maxMult) break;
        pts.push({ x: timeToX(t), y: multToY(m) });
    }

    if (pts.length < 2) return;

    // Gradient fill under curve
    const grad = crashCtx.createLinearGradient(0, padT, 0, padT + graphH);
    if (isBusted) {
        grad.addColorStop(0, 'rgba(255,61,61,0.35)');
        grad.addColorStop(1, 'rgba(255,61,61,0)');
    } else {
        grad.addColorStop(0, 'rgba(0,200,83,0.3)');
        grad.addColorStop(1, 'rgba(0,200,83,0)');
    }

    crashCtx.beginPath();
    crashCtx.moveTo(pts[0].x, padT + graphH);
    pts.forEach(p => crashCtx.lineTo(p.x, p.y));
    const last = pts[pts.length - 1];
    crashCtx.lineTo(last.x, padT + graphH);
    crashCtx.closePath();
    crashCtx.fillStyle = grad;
    crashCtx.fill();

    // Curve stroke
    crashCtx.beginPath();
    pts.forEach((p, i) => i === 0 ? crashCtx.moveTo(p.x, p.y) : crashCtx.lineTo(p.x, p.y));
    crashCtx.strokeStyle = color;
    crashCtx.lineWidth = 3;
    crashCtx.shadowColor = color;
    crashCtx.shadowBlur = 12;
    crashCtx.stroke();
    crashCtx.shadowBlur = 0;

    // Leading Icon (Rocket)
    if (!isBusted && last) {
        crashCtx.font = '24px serif';
        crashCtx.textAlign = 'center';
        crashCtx.textBaseline = 'middle';

        // Rotate rocket based on slope
        const angle = Math.atan2(pts[pts.length - 1].y - pts[pts.length - 2].y, pts[pts.length - 1].x - pts[pts.length - 2].x);
        crashCtx.save();
        crashCtx.translate(last.x, last.y);
        crashCtx.rotate(angle + Math.PI / 4); // Rotate emoji to face the direction
        crashCtx.fillText('🚀', 0, 0);
        crashCtx.restore();

        // Glow
        crashCtx.shadowColor = color;
        crashCtx.shadowBlur = 20;
    }
}

function drawGrid() {
    crashCtx.strokeStyle = 'rgba(0,200,83,0.06)';
    crashCtx.lineWidth = 1;
    const cols = 8, rows = 6;
    for (let i = 0; i <= cols; i++) {
        const x = (cW / cols) * i;
        crashCtx.beginPath();
        crashCtx.moveTo(x, 0); crashCtx.lineTo(x, cH);
        crashCtx.stroke();
    }
    for (let j = 0; j <= rows; j++) {
        const y = (cH / rows) * j;
        crashCtx.beginPath();
        crashCtx.moveTo(0, y); crashCtx.lineTo(cW, y);
        crashCtx.stroke();
    }
}

// Preview canvas on lobby card
function drawPreviewCurve() {
    const pc = document.getElementById('previewCanvas');
    if (!pc) return;
    const ctx = pc.getContext('2d');
    const w = pc.offsetWidth; const h = 70;
    pc.width = w; pc.height = h;
    ctx.fillStyle = '#050e07';
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(0, h);
    // Draw a fake rising curve
    for (let x = 0; x <= w; x++) {
        const t = x / w;
        const y = h - Math.pow(t, 1.8) * h * 0.9;
        ctx.lineTo(x, y);
    }
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#00c853'); g.addColorStop(0.7, '#00c853'); g.addColorStop(1, '#ff3d3d');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#00c853'; ctx.shadowBlur = 8;
    ctx.stroke();
}

function addCrashResult(mult, won) {
    CRASH_RESULTS.unshift(mult);
    if (CRASH_RESULTS.length > 8) CRASH_RESULTS.pop();
    renderCrashHistory();
    addHistoryBadge(mult, won, 'crash');
}

function renderCrashHistory() {
    roundHistEl.innerHTML = '';
    CRASH_RESULTS.forEach(m => {
        const b = document.createElement('span');
        b.className = `r-badge ${m >= 5 ? 'high' : m >= 2 ? 'mid' : 'low'}`;
        b.textContent = m.toFixed(2) + '×';
        roundHistEl.appendChild(b);
    });
}

function addHistoryBadge(mult, won, type) {
    const container = document.getElementById('historyBadges');
    const b = document.createElement('span');
    if (type === 'deposit') {
        b.className = 'h-badge win'; b.textContent = 'DEPOSIT';
    } else {
        b.className = `h-badge ${won ? 'win' : 'bust'}`;
        b.textContent = mult ? mult.toFixed(2) + '×' : '?';
    }
    container.prepend(b);
    if (container.children.length > 8) container.lastChild.remove();
}

/* ═══════════════════════════════════════════════════
   5. STACK TOWER GAME
   ═══════════════════════════════════════════════════ */
const stackCanvas = document.getElementById('gameCanvas');
const stackCtx = stackCanvas.getContext('2d');

let stackGameActive = false;
let GAME_WIDTH = 0;
let GAME_HEIGHT = 0;
const DPR = window.devicePixelRatio || 1;

const BLOCK_H = 42;
let blockWidth = 200;
let blocks = [];
let activeBlock = null;
let cameraY = 0;
let swingAngle = 0;
let swingSpeed = 0.03;
let dropSpd = 20;
let totalInstability = 0;
let particles = [];
let gameTime = 0;
let stackScore = 0;
let stackHigh = parseInt(localStorage.getItem('qb_stack_high') || '0');
let stackBetAmt = 0;
let stackCombo = 0;
let stackState;
const SSTATE = { MENU: 0, PLAYING: 1, PAUSED: 2, GAMEOVER: 3, DROPPING: 4 };

const BLOCK_COLORS = ['#00c853', '#00e676', '#ffd600', '#f9a800', '#00acc1', '#69f0ae', '#ffca28', '#43a047'];

// DOM refs
const stackHud = document.getElementById('hud');
const stackMainMenu = document.getElementById('mainMenu');
const stackHowTo = document.getElementById('howToModal');
const stackGameOver = document.getElementById('gameOverScreen');
const scorePopups = document.getElementById('scorePopups');
const currentScoreEl = document.getElementById('currentScore');
const finalScoreEl = document.getElementById('finalScore');
const menuHighEl = document.getElementById('menuHighScore');
const hudBestEl = document.getElementById('hudBestScore');
const newBestBadge = document.getElementById('newBestBadge');
const earnedEtbEl = document.getElementById('earnedEtb');

function initStackScreen() {
    document.getElementById('stackBetBar').classList.remove('hidden');
    document.getElementById('stackGameWrap').classList.add('hidden');
    stackGameActive = false;
}

document.getElementById('stackPlayBtn').addEventListener('click', () => {
    const amt = parseFloat(document.getElementById('stackBetInput').value);
    const hint = document.getElementById('stackBetHint');
    if (!amt || amt < 5) { hint.textContent = 'Min bet is 5 ETB'; return; }
    if (amt > 50000) { hint.textContent = 'Max bet is 50,000 ETB'; return; }
    if (amt > Wallet.balance) { hint.textContent = 'Insufficient balance'; return; }
    hint.textContent = '';
    stackBetAmt = amt;
    Wallet.withdraw(amt);
    document.getElementById('stackBetBar').classList.add('hidden');
    document.getElementById('stackGameWrap').classList.remove('hidden');
    stackGameActive = true;
    resizeStack();
    startStackGame();
    if (!stackLoopRunning) { stackLoopRunning = true; requestAnimationFrame(stackLoop); }
});

function resizeStack() {
    const wrap = document.getElementById('stackGameWrap');
    GAME_WIDTH = wrap.clientWidth;
    GAME_HEIGHT = wrap.clientHeight;
    stackCanvas.width = GAME_WIDTH * DPR;
    stackCanvas.height = GAME_HEIGHT * DPR;
    stackCtx.scale(DPR, DPR);
}

function startStackGame() {
    stackState = SSTATE.PLAYING;
    stackScore = 0; stackCombo = 0;
    blocks = []; particles = [];
    cameraY = 0; totalInstability = 0;
    blockWidth = Math.min(200, GAME_WIDTH * 0.45);

    blocks.push(new SBlock(GAME_WIDTH / 2, GAME_HEIGHT - 80, blockWidth + 50, '#1b3a24'));
    spawnStackBlock();

    stackHud.classList.remove('hidden');
    stackMainMenu.classList.add('hidden');
    stackGameOver.classList.add('hidden');
    newBestBadge.classList.add('hidden');

    menuHighEl.textContent = stackHigh;
    hudBestEl.textContent = stackHigh;
    currentScoreEl.textContent = 0;
}

function spawnStackBlock() {
    swingAngle = 0;
    const targetY = blocks[blocks.length - 1].y - BLOCK_H;
    const screenY = targetY + cameraY;
    if (screenY < GAME_HEIGHT * 0.5) {
        cameraY += (GAME_HEIGHT * 0.5 - screenY) + BLOCK_H;
    }
    const color = BLOCK_COLORS[blocks.length % BLOCK_COLORS.length];
    let wm = Math.max(0.55, 1 - blocks.length * 0.02);
    swingSpeed = Math.min(0.065, 0.02 + blocks.length * 0.001);
    activeBlock = new SBlock(
        GAME_WIDTH / 2,
        cameraY > 200 ? -cameraY : 50 - cameraY,
        blockWidth * wm, color
    );
    stackState = SSTATE.PLAYING;
}

class SBlock {
    constructor(x, y, w, color) { this.x = x; this.y = y; this.width = w; this.color = color; }
    draw(ctx, offY, wobble) {
        ctx.save();
        const baseY = GAME_HEIGHT - 80;
        ctx.translate(GAME_WIDTH / 2, baseY + offY);
        ctx.rotate(wobble);
        ctx.translate(-GAME_WIDTH / 2, -(baseY + offY));

        ctx.shadowColor = this.color; ctx.shadowBlur = 14;
        ctx.fillStyle = this.color;
        rRect(ctx, this.x - this.width / 2, this.y + offY, this.width, BLOCK_H, 8);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        rRect(ctx, this.x - this.width / 2, this.y + offY, this.width, BLOCK_H * 0.4, [8, 8, 0, 0]);
        ctx.fill();
        ctx.restore();
    }
}

function rRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') { ctx.roundRect(x, y, w, h, r); return; }
    const rv = Array.isArray(r) ? r[0] : r;
    ctx.moveTo(x + rv, y); ctx.lineTo(x + w - rv, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rv);
    ctx.lineTo(x + w, y + h - rv); ctx.quadraticCurveTo(x + w, y + h, x + w - rv, y + h);
    ctx.lineTo(x + rv, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rv);
    ctx.lineTo(x, y + rv); ctx.quadraticCurveTo(x, y, x + rv, y); ctx.closePath();
}

class SParticle {
    constructor(x, y, color) {
        this.x = x; this.y = y;
        this.vx = (Math.random() - 0.5) * 12; this.vy = (Math.random() - 0.5) * 12 - 6;
        this.life = 1; this.color = color; this.size = Math.random() * 5 + 2;
    }
    update() { this.x += this.vx; this.y += this.vy; this.vy += 0.25; this.life -= 0.025; }
    draw(ctx, offY, wobble) {
        ctx.save();
        const baseY = GAME_HEIGHT - 80;
        ctx.translate(GAME_WIDTH / 2, baseY + offY); ctx.rotate(wobble);
        ctx.translate(-GAME_WIDTH / 2, -(baseY + offY));
        ctx.globalAlpha = Math.max(0, this.life);
        ctx.shadowColor = this.color; ctx.shadowBlur = 8;
        ctx.fillStyle = this.color;
        ctx.beginPath(); ctx.arc(this.x, this.y + offY, this.size, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }
}

function drawStackBg() {
    stackCtx.fillStyle = '#070d0a';
    stackCtx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    const g = stackCtx.createRadialGradient(GAME_WIDTH / 2, 0, 10, GAME_WIDTH / 2, 0, GAME_HEIGHT * 0.6);
    g.addColorStop(0, 'rgba(0,200,83,0.10)'); g.addColorStop(1, 'rgba(0,200,83,0)');
    stackCtx.fillStyle = g; stackCtx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    stackCtx.strokeStyle = 'rgba(0,200,83,0.05)'; stackCtx.lineWidth = 1;
    for (let x = 0; x < GAME_WIDTH; x += 40) { stackCtx.beginPath(); stackCtx.moveTo(x, 0); stackCtx.lineTo(x, GAME_HEIGHT); stackCtx.stroke(); }
    for (let y = (cameraY % 40); y < GAME_HEIGHT; y += 40) { stackCtx.beginPath(); stackCtx.moveTo(0, y); stackCtx.lineTo(GAME_WIDTH, y); stackCtx.stroke(); }
}

function stackDropUpdate(dt) {
    activeBlock.y += dropSpd * (dt / 16);
    const top = blocks[blocks.length - 1];
    if (activeBlock.y + BLOCK_H >= top.y) {
        activeBlock.y = top.y - BLOCK_H;
        const diff = activeBlock.x - top.x;
        const abs = Math.abs(diff);
        if (abs > activeBlock.width / 2 + top.width / 2) {
            activeBlock.y += BLOCK_H * 2;
            triggerStackGameOver(0); return;
        }
        let pts = 0, popup = '', pClass = 'okay';
        if (abs <= 10) {
            activeBlock.x = top.x; stackCombo++;
            pts = stackCombo >= 3 ? 200 : 100;
            popup = stackCombo >= 3 ? `🔥 PERFECT! ×${stackCombo}` : '✨ PERFECT!';
            pClass = 'perfect';
            for (let i = 0; i < 35; i++) particles.push(new SParticle(activeBlock.x, activeBlock.y + BLOCK_H, activeBlock.color));
            totalInstability *= 0.5;
        } else if (abs <= activeBlock.width * 0.25) {
            pts = 50; stackCombo = 0; popup = '✅ GOOD'; pClass = 'good'; totalInstability += diff * 0.15;
        } else {
            pts = 10; stackCombo = 0; popup = 'OKAY'; pClass = 'okay'; totalInstability += diff * 0.3;
        }
        stackScore += pts;
        currentScoreEl.textContent = stackScore;
        showStackPopup(popup, pClass, activeBlock.y + cameraY);
        blocks.push(activeBlock);
        if (Math.abs(totalInstability) > blockWidth * 0.9) { triggerStackGameOver(Math.sign(totalInstability)); return; }
        spawnStackBlock();
    }
}

function showStackPopup(text, type, y) {
    const p = document.createElement('div');
    p.className = `popup-text popup-${type}`;
    p.textContent = text; p.style.top = `${y}px`;
    scorePopups.appendChild(p);
    setTimeout(() => { if (p.parentNode) p.parentNode.removeChild(p); }, 1000);
}

function triggerStackGameOver(dir) {
    stackState = SSTATE.GAMEOVER;
    stackHud.classList.add('hidden');
    if (dir) totalInstability = dir * 500;

    // Calculate ETB earned: every 10 pts = 1 ETB, capped at 5× bet
    const earned = Math.min(stackScore / 10, stackBetAmt * 5);
    Wallet.deposit(earned);

    setTimeout(() => {
        stackGameOver.classList.remove('hidden');
        finalScoreEl.textContent = stackScore;
        earnedEtbEl.textContent = `+${earned.toFixed(2)} ETB earned!`;
        if (stackScore > stackHigh) {
            stackHigh = stackScore;
            localStorage.setItem('qb_stack_high', stackHigh);
            newBestBadge.classList.remove('hidden');
        }
    }, 1500);
}

// Stack game button handlers (inside the game container)
document.getElementById('playBtn').addEventListener('click', startStackGame);
document.getElementById('howToPlayBtn').addEventListener('click', () => stackHowTo.classList.remove('hidden'));
document.getElementById('closeHowToBtn').addEventListener('click', () => stackHowTo.classList.add('hidden'));
document.getElementById('playAgainBtn').addEventListener('click', () => {
    if (stackBetAmt <= 0 || stackBetAmt > Wallet.balance) {
        // No valid bet – go to bet input
        stackGameOver.classList.add('hidden');
        stackHud.classList.add('hidden');
        document.getElementById('stackBetBar').classList.remove('hidden');
        document.getElementById('stackGameWrap').classList.add('hidden');
        return;
    }
    // Deduct bet again
    Wallet.withdraw(stackBetAmt);
    startStackGame();
});
document.getElementById('homeBtn').addEventListener('click', () => {
    stackGameActive = false;
    showScreen('lobby');
});
document.getElementById('pauseBtn').addEventListener('click', () => {
    const b = document.getElementById('pauseBtn');
    if (stackState === SSTATE.PLAYING || stackState === SSTATE.DROPPING) {
        stackState = SSTATE.PAUSED; b.textContent = '▶';
    } else if (stackState === SSTATE.PAUSED) {
        stackState = SSTATE.PLAYING; b.textContent = '⏸';
    }
});

stackCanvas.addEventListener('mousedown', () => { if (stackState === SSTATE.PLAYING) stackState = SSTATE.DROPPING; });
stackCanvas.addEventListener('touchstart', (e) => {
    if (e.target.id === 'pauseBtn') return;
    e.preventDefault();
    if (stackState === SSTATE.PLAYING) stackState = SSTATE.DROPPING;
}, { passive: false });

let stackLastTs = 0, stackLoopRunning = false;
function stackLoop(ts) {
    requestAnimationFrame(stackLoop);
    if (!stackGameActive) return;
    const dt = Math.min(ts - stackLastTs, 100);
    stackLastTs = ts;
    gameTime += dt;

    stackCtx.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    drawStackBg();

    if (stackState === SSTATE.PLAYING) {
        swingAngle += swingSpeed * (dt / 16);
        const amp = (GAME_WIDTH / 2) - (activeBlock.width / 2) - 20;
        activeBlock.x = GAME_WIDTH / 2 + Math.sin(swingAngle) * amp;
    } else if (stackState === SSTATE.DROPPING) {
        stackDropUpdate(dt);
    } else if (stackState === SSTATE.GAMEOVER && totalInstability !== 0) {
        totalInstability *= 1.05; cameraY -= 10;
    }

    if ([SSTATE.PLAYING, SSTATE.DROPPING, SSTATE.GAMEOVER].includes(stackState)) {
        let wobble = 0;
        if (totalInstability !== 0) {
            wobble = Math.sin(gameTime * 0.003) * (totalInstability * 0.002);
            if (stackState === SSTATE.GAMEOVER) wobble = totalInstability * 0.002;
        }
        blocks.forEach(b => b.draw(stackCtx, cameraY, wobble));
        if (activeBlock && stackState !== SSTATE.GAMEOVER) activeBlock.draw(stackCtx, cameraY, 0);
        for (let i = particles.length - 1; i >= 0; i--) {
            particles[i].update(dt); particles[i].draw(stackCtx, cameraY, wobble);
            if (particles[i].life <= 0) particles.splice(i, 1);
        }
    }

    if (stackState === SSTATE.PAUSED) {
        blocks.forEach(b => b.draw(stackCtx, cameraY, 0));
        if (activeBlock) activeBlock.draw(stackCtx, cameraY, 0);
        stackCtx.fillStyle = 'rgba(4,10,6,0.72)'; stackCtx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
        stackCtx.font = '900 2rem Orbitron,sans-serif'; stackCtx.fillStyle = '#00c853';
        stackCtx.textAlign = 'center'; stackCtx.shadowColor = 'rgba(0,200,83,0.6)'; stackCtx.shadowBlur = 20;
        stackCtx.fillText('PAUSED', GAME_WIDTH / 2, GAME_HEIGHT / 2); stackCtx.shadowBlur = 0;
    }
}

/* ═══════════════════════════════════════════════════
   6. PAYMENT MODALS
   ═══════════════════════════════════════════════════ */
function setupPaymentModal(modalId, methodsId, errorId, confirmId, closeId, type) {
    const modal = document.getElementById(modalId);
    const errorEl = document.getElementById(errorId);
    const cards = document.querySelectorAll(`#${methodsId} .pay-card`);
    const phoneInput = document.getElementById(type === 'deposit' ? 'depositPhone' : 'withdrawPhone');
    const linkCheck = document.getElementById(type === 'deposit' ? 'linkDeposit' : 'linkWithdraw');
    let selected = null;

    // Show
    document.getElementById(type === 'deposit' ? 'openDepositBtn' : 'openWithdrawBtn')
        .addEventListener('click', () => {
            modal.classList.remove('hidden');
            selected = null;
            cards.forEach(c => c.classList.remove('selected'));
            document.getElementById(type === 'deposit' ? 'depositAmount' : 'withdrawAmount').value = '';
            phoneInput.value = '';
            linkCheck.checked = false;
            errorEl.classList.add('hidden');
        });

    // Close
    document.getElementById(closeId).addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });

    // Select method
    cards.forEach(card => {
        card.addEventListener('click', () => {
            cards.forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');
            selected = card.dataset.method;

            // Auto-fill phone if linked
            const saved = Wallet.savedMethods[selected];
            if (saved) {
                phoneInput.value = saved;
                linkCheck.checked = true;
            } else {
                phoneInput.value = '';
                linkCheck.checked = false;
            }
        });
    });

    // Confirm
    document.getElementById(confirmId).addEventListener('click', () => {
        const amtEl = document.getElementById(type === 'deposit' ? 'depositAmount' : 'withdrawAmount');
        const amt = parseFloat(amtEl.value);

        errorEl.classList.remove('hidden');

        if (!selected) { errorEl.textContent = 'Please select a payment method.'; return; }
        if (!phoneInput.value) { errorEl.textContent = 'Please enter your phone/account number.'; return; }

        // Save method if checked
        if (linkCheck.checked) {
            Wallet.saveMethod(selected, phoneInput.value);
        }

        if (type === 'deposit') {
            if (!amt || amt < 5) { errorEl.textContent = 'Minimum deposit is 5 ETB.'; return; }
            if (amt > 50000) { errorEl.textContent = 'Maximum deposit is 50,000 ETB.'; return; }
            Wallet.deposit(amt);
            modal.classList.add('hidden');
            showToast(`✅ Deposited ${amt.toFixed(2)} ETB via ${selected.toUpperCase()}`, 'success');
        } else {
            if (!amt || amt < 10) { errorEl.textContent = 'Minimum withdrawal is 10 ETB.'; return; }
            if (amt > 50000) { errorEl.textContent = 'Maximum withdrawal is 50,000 ETB.'; return; }
            if (amt > Wallet.balance) { errorEl.textContent = `Insufficient balance (${Wallet.balance.toFixed(2)} ETB).`; return; }
            Wallet.withdraw(amt);
            modal.classList.add('hidden');
            showToast(`✅ Withdrew ${amt.toFixed(2)} ETB to ${selected.toUpperCase()}`, 'success');
        }
    });
}

/* ═══════════════════════════════════════════════════
   7. NAVIGATION & AUTH WIRING
   ═══════════════════════════════════════════════════ */
const screens = {
    lobby: document.getElementById('lobby'),
    crash: document.getElementById('crash-screen'),
    stack: document.getElementById('stack-screen'),
    'register-screen': document.getElementById('register-screen'),
    'login-screen': document.getElementById('login-screen'),
};

function showScreen(name) {
    const isAuth = name === 'lobby' || name === 'crash' || name === 'stack';
    const nav = document.getElementById('mainNav');

    // Toggle Nav visibility
    if (isAuth && nav) {
        nav.classList.remove('hidden');
    } else if (nav) {
        nav.classList.add('hidden');
    }

    // Update Nav Active State
    if (nav) {
        const items = nav.querySelectorAll('.nav-item');
        items.forEach(item => {
            item.classList.toggle('active', item.dataset.screen === name);
        });
    }

    Object.entries(screens).forEach(([key, el]) => {
        if (key === name) {
            el.classList.remove('slide-left');
            el.classList.add('active');
        } else {
            el.classList.remove('active');
            el.classList.add('slide-left');
            setTimeout(() => el.classList.remove('slide-left'), 400);
        }
    });

    if (name === 'crash') initCrashScreen();
    if (name === 'stack') initStackScreen();
}

// Bottom Nav Handlers
document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
        const screen = item.dataset.screen;
        if (screen === 'lobby') {
            showScreen('lobby');
        } else if (item.id === 'navWallet') {
            document.getElementById('openDepositBtn').click();
        } else if (item.id === 'navProfile') {
            showToast('Profile section coming soon!');
        } else if (screen === 'games') {
            showScreen('lobby'); // Games is parts of lobby in this simple version
            window.scrollTo({ top: document.querySelector('.games-grid').offsetTop - 20, behavior: 'smooth' });
        }
    });
});

document.getElementById('gotoLogin').addEventListener('click', () => showScreen('login-screen'));
document.getElementById('gotoRegister').addEventListener('click', () => showScreen('register-screen'));
document.getElementById('logoutBtn').addEventListener('click', () => {
    Auth.logout();
    showToast('Logged out successfully', 'success');
});

document.getElementById('registerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('regUser').value;
    const p = document.getElementById('regPhone').value;
    const s = document.getElementById('regPass').value;
    Auth.register(u, p, s);
});

document.getElementById('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = document.getElementById('loginPhone').value;
    const s = document.getElementById('loginPass').value;
    if (!Auth.login(p, s)) {
        showToast('❌ Invalid phone or password', 'error');
    }
});

document.getElementById('gotoCrash').addEventListener('click', () => showScreen('crash'));
document.getElementById('gotoStack').addEventListener('click', () => showScreen('stack'));
document.getElementById('crashBack').addEventListener('click', () => { clearInterval(countdownInterval); cancelAnimationFrame(crashAnimFrame); showScreen('lobby'); });
document.getElementById('stackBack').addEventListener('click', () => { stackGameActive = false; showScreen('lobby'); });

window.addEventListener('resize', () => {
    if (document.getElementById('crash-screen').classList.contains('active')) resizeCrash();
    if (document.getElementById('stack-screen').classList.contains('active')) resizeStack();
});

/* ═══════════════════════════════════════════════════
   8. BOOT
   ═══════════════════════════════════════════════════ */
setupPaymentModal('depositModal', 'depositMethods', 'depositError', 'confirmDeposit', 'closeDeposit', 'deposit');
setupPaymentModal('withdrawModal', 'withdrawMethods', 'withdrawError', 'confirmWithdraw', 'closeWithdraw', 'withdraw');

// Boot check
if (Auth.currentUser) {
    showScreen('lobby');
    Wallet.refresh();
} else {
    showScreen('register-screen');
}

drawPreviewCurve();

// Service Worker
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => { });
    });
}
