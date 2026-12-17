import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer } from "http";
import { Server as IOServer } from "socket.io";
import { v4 as uuidv4 } from "uuid";

// ===== ゲームロジック (プレーンJavaScript) =====

const BOMB_TIMER_MS = 3000;
const EXPLOSION_LIFE_MS = 500;
const ITEM_LIFE_MS = 10000;
const TIME_LIMIT_SEC = 180;
const BLOCK_DESTROY_LIFE_MS = 400;
const ITEM_CHANCE = 0.25;

const PLAYER_COLORS = ["#ff6b6b", "#4ecdc4", "#45b7d1", "#ffe66d"];

let entityIdCounter = 0;
function nextId() {
  return `entity_${++entityIdCounter}`;
}

class GridMap {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.cells = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => "empty")
    );
    this.items = new Map();
  }

  get(x, y) {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return null;
    return this.cells[y][x];
  }

  set(x, y, type) {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return;
    this.cells[y][x] = type;
  }

  isPassable(x, y) {
    return this.get(x, y) === "empty";
  }

  isDestructible(x, y) {
    return this.get(x, y) === "block";
  }

  destroyBlock(x, y) {
    if (!this.isDestructible(x, y)) return null;
    this.set(x, y, "empty");
    if (Math.random() < ITEM_CHANCE) {
      const types = ["bombup", "rangeup", "speedup"];
      const type = types[Math.floor(Math.random() * types.length)];
      this.items.set(`${x},${y}`, type);
      return type;
    }
    return null;
  }

  generate() {
    const { cols, rows } = this;
    for (let x = 0; x < cols; x++) {
      this.set(x, 0, "wall");
      this.set(x, rows - 1, "wall");
    }
    for (let y = 0; y < rows; y++) {
      this.set(0, y, "wall");
      this.set(cols - 1, y, "wall");
    }
    for (let y = 2; y < rows - 1; y += 2) {
      for (let x = 2; x < cols - 1; x += 2) {
        this.set(x, y, "wall");
      }
    }
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (this.get(x, y) === "empty") {
          this.set(x, y, "block");
        }
      }
    }
    const clearZones = [
      [1, 1], [2, 1], [1, 2],
      [cols - 2, 1], [cols - 3, 1], [cols - 2, 2],
      [1, rows - 2], [2, rows - 2], [1, rows - 3],
      [cols - 2, rows - 2], [cols - 3, rows - 2], [cols - 2, rows - 3],
    ];
    for (const [x, y] of clearZones) {
      this.set(x, y, "empty");
      this.items.delete(`${x},${y}`);
    }
  }
}

class Player {
  constructor({ id, name, team, color, startX, startY, isNPC = false }) {
    this.id = id;
    this.name = name;
    this.team = team || null;
    this.color = color;
    this.gridX = startX;
    this.gridY = startY;
    this.alive = true;
    this.bombLimit = 1;
    this.bombRange = 2;
    this.speed = 1;
    this.placedBombs = 0;
    this.eliminationOrder = null;
    this.isNPC = isNPC;
  }

  kill() { this.alive = false; }
  canPlaceBomb() { return this.placedBombs < this.bombLimit; }
}

class Bomb {
  constructor({ id, ownerId, x, y, range, timerMs }) {
    this.id = id;
    this.ownerId = ownerId;
    this.gridX = x;
    this.gridY = y;
    this.range = range;
    this.timerMs = timerMs ?? BOMB_TIMER_MS;
    this.exploded = false;
  }
}

class Game {
  constructor(cols = 13, rows = 13, cellSize = 40, timeLimitSec = TIME_LIMIT_SEC, gameMode = "individual") {
    this.cols = cols;
    this.rows = rows;
    this.cellSize = cellSize;
    this.map = new GridMap(cols, rows);
    this.map.generate();
    this.timeRemainingSec = timeLimitSec;
    this.players = new Map();
    this.bombs = [];
    this.explosions = [];
    this.items = [];
    this.destroyingBlocks = new Map();
    this.gameOver = false;
    this.winner = null;
    this.winnerType = null; // "player" or "team"
    this.gameMode = gameMode;
    this._timeAccumulator = 0;
    this.timeLimitReached = false;
    this.eliminationCounter = 0; // 死亡順カウンター
  }

  addPlayer(id, name, team, startX, startY, isNPC = false) {
    const color = PLAYER_COLORS[this.players.size % PLAYER_COLORS.length];
    const player = new Player({ id, name, team, color, startX, startY, isNPC });
    this.players.set(id, player);
    return player;
  }

  removePlayer(id) {
    this.players.delete(id);
  }

  placeBomb(playerId) {
    const player = this.players.get(playerId);
    if (!player || !player.alive) return null;
    if (!player.canPlaceBomb()) return null;
    if (this.map.get(player.gridX, player.gridY) !== "empty") return null;
    const hasBomb = this.bombs.some(
      (b) => !b.exploded && b.gridX === player.gridX && b.gridY === player.gridY
    );
    if (hasBomb) return null;
    const bomb = new Bomb({
      id: nextId(),
      ownerId: playerId,
      x: player.gridX,
      y: player.gridY,
      range: player.bombRange,
      timerMs: BOMB_TIMER_MS,
    });
    this.bombs.push(bomb);
    player.placedBombs += 1;
    return bomb;
  }

  movePlayer(playerId, dx, dy) {
    const player = this.players.get(playerId);
    if (!player || !player.alive) return false;
    const nx = player.gridX + dx;
    const ny = player.gridY + dy;
    if (!this.map.isPassable(nx, ny)) return false;
    const occupied = this.bombs.some(
      (b) => !b.exploded && b.gridX === nx && b.gridY === ny
    );
    if (occupied) return false;
    const other = Array.from(this.players.values()).find(
      (p) => p.id !== playerId && p.alive && p.gridX === nx && p.gridY === ny
    );
    if (other) return false;
    player.gridX = nx;
    player.gridY = ny;
    return true;
  }

  explosionCells(cx, cy, range) {
    const cells = [{ x: cx, y: cy }];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      for (let step = 1; step <= range; step++) {
        const x = cx + dx * step;
        const y = cy + dy * step;
        const cell = this.map.get(x, y);
        if (cell === null) break;
        cells.push({ x, y });
        if (cell === "wall" || cell === "block") break;
      }
    }
    return cells;
  }

  explodeBomb(bomb) {
    bomb.exploded = true;
    const owner = this.players.get(bomb.ownerId);
    if (owner) owner.placedBombs = Math.max(0, owner.placedBombs - 1);
    const cells = this.explosionCells(bomb.gridX, bomb.gridY, bomb.range);
    for (const cell of cells) {
      this.explosions.push({ gridX: cell.x, gridY: cell.y, lifeMs: EXPLOSION_LIFE_MS });
      const dropped = this.map.destroyBlock(cell.x, cell.y);
      if (dropped) {
        this.items.push({
          gridX: cell.x,
          gridY: cell.y,
          type: dropped,
          lifeMs: ITEM_LIFE_MS,
        });
      }
      this.destroyingBlocks.set(`${cell.x},${cell.y}`, {
        item: dropped ?? undefined,
        lifeMs: BLOCK_DESTROY_LIFE_MS,
      });
      this.hitPlayers(cell.x, cell.y, bomb.ownerId);
    }
  }

  hitPlayers(x, y, bombOwnerId) {
    const bombOwner = this.players.get(bombOwnerId);
    const ownerTeam = bombOwner ? bombOwner.team : null;
    for (const player of this.players.values()) {
      if (!player.alive) continue;
      if (player.gridX === x && player.gridY === y) {
        // Team mode: don't damage same team
        if (this.gameMode === "team" && ownerTeam !== null && player.team === ownerTeam) {
          continue;
        }
        player.kill();
        // 死亡順位を記録
        player.eliminationOrder = ++this.eliminationCounter;
      }
    }
  }

  collectItems() {
    for (const player of this.players.values()) {
      if (!player.alive) continue;
      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i];
        if (item.gridX === player.gridX && item.gridY === player.gridY) {
          this.applyItem(player, item.type);
          this.items.splice(i, 1);
        }
      }
    }
  }

  applyItem(player, type) {
    if (type === "bombup") player.bombLimit += 1;
    else if (type === "rangeup") player.bombRange += 1;
    else if (type === "speedup") player.speed += 1;
  }

  checkGameOver() {
    if (this.gameOver) return;
    const alive = Array.from(this.players.values()).filter((p) => p.alive);

    // 爆発エフェクトが残っている間は勝敗を確定しない。
    // 爆弾で最後の1人が倒された場合、爆発アニメーションが表示されるまで
    // 勝敗確定を待つことで、プレイヤーが爆発エフェクトを確認できるようにする。
    const hasActiveExplosions = this.explosions.some((e) => e.lifeMs > 0);
    if (hasActiveExplosions) return;

    // タイムアップ後も爆弾が残っている場合は、全爆弾が爆発し終わるまで
    // 勝敗を確定しない。
    if (this.timeLimitReached) {
      const hasActiveBombs = this.bombs.some(
        (b) => !b.exploded && b.timerMs > 0
      );
      if (hasActiveBombs) return;
    }

    if (this.gameMode === "team") {
      // Team mode: count alive teams
      const aliveTeams = new Set(alive.map((p) => p.team).filter((t) => t !== null));
      if (aliveTeams.size <= 1) {
        this.gameOver = true;
        this.winnerType = "team";
        this.winner = aliveTeams.size === 1 ? Array.from(aliveTeams)[0] : null;
      }
    } else {
      // Individual mode
      if (alive.length <= 1) {
        this.gameOver = true;
        this.winnerType = "player";
        this.winner = alive.length === 1 ? alive[0].id : null;
      }
    }
  }

  update(dtMs) {
    if (this.gameOver) return;
    this._timeAccumulator += dtMs;
    while (this._timeAccumulator >= 1000) {
      this._timeAccumulator -= 1000;
      if (this.timeRemainingSec > 0) this.timeRemainingSec -= 1;
      if (this.timeRemainingSec <= 0) {
        this.timeRemainingSec = 0;
        // タイムアップしたが、爆弾の爆発処理が残っている場合は
        // まだゲーム終了としない。全爆弾が爆発し終わってから勝敗を確定する。
        this.timeLimitReached = true;
      }
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const bomb = this.bombs[i];
      if (bomb.exploded) continue;
      bomb.timerMs -= dtMs;
      if (bomb.timerMs <= 0) {
        this.explodeBomb(bomb);
      }
    }
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      this.explosions[i].lifeMs -= dtMs;
      if (this.explosions[i].lifeMs <= 0) {
        this.explosions.splice(i, 1);
      }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      this.items[i].lifeMs -= dtMs;
      if (this.items[i].lifeMs <= 0) {
        this.items.splice(i, 1);
      }
    }
    for (const [key, block] of this.destroyingBlocks) {
      block.lifeMs -= dtMs;
      if (block.lifeMs <= 0) {
        this.destroyingBlocks.delete(key);
      }
    }
    this.collectItems();
    this.checkGameOver();
  }

  status() {
    const alive = Array.from(this.players.values()).filter((p) => p.alive);
    return {
      timeRemainingSec: this.timeRemainingSec,
      gameOver: this.gameOver,
      winner: this.winner,
      winnerType: this.winnerType,
      aliveCount: alive.length,
      gameMode: this.gameMode,
    };
  }
}

// ===== AI (プレーンJavaScript) =====

const DIFFICULTY_PARAMS = {
  EASY: {
    visionRange: 3,
    trackTimeLimitMs: 2000,
    decisionIntervalMs: 900,
    bombCooldownMs: 5000,
    avoidDangerChance: 60,
    seekItemChance: 30,
    chaseChance: 20,
  },
  NORMAL: {
    visionRange: 5,
    trackTimeLimitMs: 4000,
    decisionIntervalMs: 600,
    bombCooldownMs: 3500,
    avoidDangerChance: 80,
    seekItemChance: 50,
    chaseChance: 40,
  },
  HARD: {
    visionRange: 7,
    trackTimeLimitMs: 6000,
    decisionIntervalMs: 400,
    bombCooldownMs: 2500,
    avoidDangerChance: 95,
    seekItemChance: 70,
    chaseChance: 60,
  },
};

class BotAI {
  constructor(playerId, difficulty = "NORMAL") {
    this.playerId = playerId;
    this.difficulty = difficulty;
    this.params = DIFFICULTY_PARAMS[difficulty];
    this.state = "WANDER";
    this.target = null;
    this.lastDecisionMs = 0;
    this.bombCooldownMs = 0;
    this.moveCooldown = 0;
    this.stuckCounter = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.retreatTarget = null;
  }

  update(game, dtMs) {
    const player = game.players.get(this.playerId);
    if (!player || !player.alive) return {};

    this.lastDecisionMs += dtMs;
    this.bombCooldownMs = Math.max(0, this.bombCooldownMs - dtMs);
    this.moveCooldown = Math.max(0, this.moveCooldown - dtMs);

    const canMove = this.moveCooldown <= 0;

    // 1. 最優先：爆発が迫っている場合は生存を最優先（退避中も継続）
    if (canMove) {
      const escape = this.tryEscape(game, player);
      if (escape) {
        this.state = "ESCAPE";
        this.retreatTarget = null;
        this.moveCooldown = this.params.decisionIntervalMs;
        return escape;
      }
    }

    // 2. 退避中：事前に決めた安全な場所へ移動し続ける
    if (this.state === "RETREAT" && this.retreatTarget && canMove) {
      const retreat = this.doRetreat(game, player);
      if (retreat) {
        this.moveCooldown = 200;
        return retreat;
      }
      this.state = "WANDER";
      this.retreatTarget = null;
    }

    // 3. 判定間隔チェック（移動クールダウン中は状態遷移もスキップ）
    if (this.lastDecisionMs < this.params.decisionIntervalMs) return {};
    this.lastDecisionMs = 0;

    const nowMs = Date.now();

    // 4. ターゲットの有効性チェック
    if (this.target && this.target.type === "player") {
      const targetPlayer = game.players.get(this.target.id);
      if (!targetPlayer || !targetPlayer.alive) {
        this.target = null;
      } else if (
        nowMs - this.target.setAtMs > this.params.trackTimeLimitMs
      ) {
        this.target = null;
      } else if (
        Math.abs(targetPlayer.gridX - this.target.x) > 1 ||
        Math.abs(targetPlayer.gridY - this.target.y) > 1
      ) {
        this.target = null;
      }
    }

    // 5. 状態決定
    this.decideState(game, player, nowMs);
    return this.executeState(game, player);
  }

  tryEscape(game, player) {
    const dangerBombs = game.bombs.filter(
      (b) => !b.exploded && b.timerMs < 2500 &&
        !(this.state === "RETREAT" && b.ownerId === this.playerId)
    );
    for (const bomb of dangerBombs) {
      const cells = game.explosionCells(bomb.gridX, bomb.gridY, bomb.range);
      if (cells.some((c) => c.x === player.gridX && c.y === player.gridY)) {
        const escapeDir = this.findEscapeDirection(game, player, bomb);
        if (escapeDir) {
          return escapeDir;
        }
      }
    }
    return null;
  }

  findEscapeDirection(game, player, bomb) {
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    const dangerCells = new Set(
      game.explosionCells(bomb.gridX, bomb.gridY, bomb.range).map((c) => `${c.x},${c.y}`)
    );
    const safe = [];
    for (const [dx, dy] of dirs) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      if (!dangerCells.has(`${nx},${ny}`)) {
        safe.push([dx, dy]);
      }
    }
    if (safe.length === 0) return null;
    return safe[Math.floor(Math.random() * safe.length)];
  }

  // 現在の爆弾による危険セルを一括計算
  getDangerCells(game) {
    const dangerCells = new Set();
    for (const bomb of game.bombs) {
      if (bomb.exploded) continue;
      for (const c of game.explosionCells(bomb.gridX, bomb.gridY, bomb.range)) {
        dangerCells.add(`${c.x},${c.y}`);
      }
    }
    return dangerCells;
  }

  // 自分が現在危険セルにいるか
  isInDanger(game, player) {
    const dangerCells = this.getDangerCells(game);
    return dangerCells.has(`${player.gridX},${player.gridY}`);
  }

  // 安全な退避先セルを探す（爆風圏外、到達可能）
  findSafeRetreatCell(game, player) {
    const dangerCells = this.getDangerCells(game);
    const candidates = [];
    // 自分から1〜7マス離れたセルを探索（dangerCellsで爆風圏内を除外）
    for (let dist = 1; dist <= 7; dist++) {
      for (let dy = -dist; dy <= dist; dy++) {
        for (let dx = -dist; dx <= dist; dx++) {
          if (Math.abs(dx) + Math.abs(dy) !== dist) continue;
          const nx = player.gridX + dx;
          const ny = player.gridY + dy;
          if (!game.map.isPassable(nx, ny)) continue;
          if (dangerCells.has(`${nx},${ny}`)) continue;
          const occupied = game.bombs.some(
            (b) => !b.exploded && b.gridX === nx && b.gridY === ny
          );
          if (occupied) continue;
          const other = Array.from(game.players.values()).find(
            (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
          );
          if (other) continue;
          candidates.push({ x: nx, y: ny, dist });
        }
      }
      if (candidates.length > 0) break;
    }
    if (candidates.length === 0) return null;
    // 最も遠い安全セルを優先、同距離ならランダム
    const maxDist = Math.max(...candidates.map(c => c.dist));
    const farthest = candidates.filter(c => c.dist === maxDist);
    return farthest[Math.floor(Math.random() * farthest.length)];
  }

  // 指定位置に仮想爆弾を加味した危険セルを計算
  getDangerCellsWithBomb(game, bombX, bombY, bombRange) {
    const dangerCells = this.getDangerCells(game);
    for (const c of game.explosionCells(bombX, bombY, bombRange)) {
      dangerCells.add(`${c.x},${c.y}`);
    }
    return dangerCells;
  }

  // 危険セルセットを受け取って安全な退避先を探す
  findSafeRetreatCellWithDanger(game, player, dangerCells) {
    const candidates = [];
    for (let dist = 1; dist <= 7; dist++) {
      for (let dy = -dist; dy <= dist; dy++) {
        for (let dx = -dist; dx <= dist; dx++) {
          if (Math.abs(dx) + Math.abs(dy) !== dist) continue;
          const nx = player.gridX + dx;
          const ny = player.gridY + dy;
          if (!game.map.isPassable(nx, ny)) continue;
          if (dangerCells.has(`${nx},${ny}`)) continue;
          const occupied = game.bombs.some(
            (b) => !b.exploded && b.gridX === nx && b.gridY === ny
          );
          if (occupied) continue;
          const other = Array.from(game.players.values()).find(
            (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
          );
          if (other) continue;
          candidates.push({ x: nx, y: ny, dist });
        }
      }
      if (candidates.length > 0) break;
    }
    if (candidates.length === 0) return null;
    const maxDist = Math.max(...candidates.map(c => c.dist));
    const farthest = candidates.filter(c => c.dist === maxDist);
    return farthest[Math.floor(Math.random() * farthest.length)];
  }

  decideState(game, player, nowMs) {
    // 退避中は状態を上書きしない
    if (this.state === "RETREAT") return;

    // 現在危険ならESCAPE
    if (this.isInDanger(game, player)) {
      this.state = "ESCAPE";
      this.target = null;
      return;
    }

    let nearestItem = null;
    let nearestDist = Infinity;
    for (const item of game.items) {
      const dist = Math.abs(item.gridX - player.gridX) + Math.abs(item.gridY - player.gridY);
      if (dist <= this.params.visionRange && dist < nearestDist) {
        nearestDist = dist;
        nearestItem = item;
      }
    }
    if (nearestItem && Math.random() * 100 < this.params.seekItemChance) {
      this.state = "SEEK_ITEM";
      this.target = { type: "item", x: nearestItem.gridX, y: nearestItem.gridY, setAtMs: nowMs };
      return;
    }
    let nearestPlayer = null;
    nearestDist = Infinity;
    for (const p of game.players.values()) {
      if (p.id === this.playerId || !p.alive) continue;
      // チーム戦：味方は攻撃対象にしない
      if (player.team !== null && p.team === player.team) continue;
      const dist = Math.abs(p.gridX - player.gridX) + Math.abs(p.gridY - player.gridY);
      if (dist <= this.params.visionRange && dist < nearestDist) {
        nearestDist = dist;
        nearestPlayer = p;
      }
    }
    if (nearestPlayer && Math.random() * 100 < this.params.chaseChance) {
      this.state = "CHASE";
      this.target = { type: "player", id: nearestPlayer.id, x: nearestPlayer.gridX, y: nearestPlayer.gridY, setAtMs: nowMs };
      return;
    }
    // 破壊可能ブロックが近くにあれば、そこを標的にして爆弾設置を狙う
    let nearestBlock = null;
    let blockDist = Infinity;
    for (let y = 0; y < game.map.rows; y++) {
      for (let x = 0; x < game.map.cols; x++) {
        if (game.map.get(x, y) !== "block") continue;
        const dist = Math.abs(x - player.gridX) + Math.abs(y - player.gridY);
        if (dist <= this.params.visionRange && dist < blockDist) {
          blockDist = dist;
          nearestBlock = { x, y };
        }
      }
    }
    if (nearestBlock && Math.random() * 100 < 40) {
      this.state = "SEEK_ITEM";
      this.target = { type: "block", x: nearestBlock.x, y: nearestBlock.y, setAtMs: nowMs };
      return;
    }
    this.state = "WANDER";
    this.target = null;
  }

  executeState(game, player) {
    switch (this.state) {
      case "ESCAPE": return this.doEscape(game, player);
      case "RETREAT": return this.doRetreat(game, player);
      case "SEEK_ITEM": return this.doSeekItem(game, player);
      case "CHASE": return this.doChase(game, player);
      default: return this.doWander(game, player);
    }
  }

  doEscape(game, player) {
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    const dangerCells = this.getDangerCells(game);
    const safe = [];
    for (const [dx, dy] of dirs) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      if (dangerCells.has(`${nx},${ny}`)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      safe.push([dx, dy]);
    }
    if (safe.length > 0) {
      return { move: safe[Math.floor(Math.random() * safe.length)] };
    }
    return {};
  }

  doRetreat(game, player) {
    if (!this.retreatTarget) return null;
    const dx = this.retreatTarget.x - player.gridX;
    const dy = this.retreatTarget.y - player.gridY;
    if (dx === 0 && dy === 0) return null;
    const dangerCells = this.getDangerCells(game);
    // 全4方向を目標への近接度（マンハッタン距離の減少量）でソート
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    const scored = dirs.map(([mx, my]) => {
      const nx = player.gridX + mx;
      const ny = player.gridY + my;
      const curDist = Math.abs(dx) + Math.abs(dy);
      const newDist = Math.abs(dx - mx) + Math.abs(dy - my);
      return { move: [mx, my], distReduction: curDist - newDist, nx, ny };
    });
    scored.sort((a, b) => b.distReduction - a.distReduction);
    for (const { move, nx, ny } of scored) {
      if (!game.map.isPassable(nx, ny)) continue;
      if (dangerCells.has(`${nx},${ny}`)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      return { move };
    }
    return null;
  }

  doSeekItem(game, player) {
    if (!this.target) return this.doWander(game, player);
    if (this.target.type === "item") {
      const item = game.items.find(
        (i) => i.gridX === this.target.x && i.gridY === this.target.y
      );
      if (!item) return this.doWander(game, player);
      return this.moveToward(game, player, item.gridX, item.gridY);
    }
    // ブロック標的：近づいたら爆弾設置を試みる
    if (this.target.type === "block") {
      const dist = Math.abs(player.gridX - this.target.x) + Math.abs(player.gridY - this.target.y);
      if (dist <= 1 && this.bombCooldownMs <= 0 && player.canPlaceBomb()) {
        const dangerCells = this.getDangerCellsWithBomb(game, player.gridX, player.gridY, player.bombRange);
        const retreatCell = this.findSafeRetreatCellWithDanger(game, player, dangerCells);
        if (retreatCell) {
          this.retreatTarget = retreatCell;
          this.state = "RETREAT";
          this.bombCooldownMs = this.params.bombCooldownMs;
          this.moveCooldown = 200;
          return { placeBomb: true };
        }
      }
      return this.moveToward(game, player, this.target.x, this.target.y);
    }
    return this.doWander(game, player);
  }

  doChase(game, player) {
    if (!this.target || this.target.type !== "player") return this.doWander(game, player);
    const targetPlayer = game.players.get(this.target.id);
    if (!targetPlayer || !targetPlayer.alive) return this.doWander(game, player);
    this.target.x = targetPlayer.gridX;
    this.target.y = targetPlayer.gridY;
    const dist = Math.abs(player.gridX - targetPlayer.gridX) + Math.abs(player.gridY - targetPlayer.gridY);
    if (dist <= 3 && this.bombCooldownMs <= 0 && player.canPlaceBomb()) {
      const dangerCells = this.getDangerCellsWithBomb(game, player.gridX, player.gridY, player.bombRange);
      const retreatCell = this.findSafeRetreatCellWithDanger(game, player, dangerCells);
      if (retreatCell) {
        this.retreatTarget = retreatCell;
        this.state = "RETREAT";
        this.bombCooldownMs = this.params.bombCooldownMs;
        this.moveCooldown = 200;
        return { placeBomb: true };
      }
    }
    return this.moveToward(game, player, targetPlayer.gridX, targetPlayer.gridY);
  }

  doWander(game, player) {
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    if (player.gridX === this.lastX && player.gridY === this.lastY) {
      this.stuckCounter++;
    } else {
      this.stuckCounter = 0;
    }
    this.lastX = player.gridX;
    this.lastY = player.gridY;
    const dangerCells = this.getDangerCells(game);
    const shuffled = [...dirs].sort(() => Math.random() - 0.5);
    for (const [dx, dy] of shuffled) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      if (dangerCells.has(`${nx},${ny}`)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      return { move: [dx, dy] };
    }
    return {};
  }

  moveToward(game, player, tx, ty) {
    const dx = tx - player.gridX;
    const dy = ty - player.gridY;
    const tryXFirst = Math.random() < 0.5;
    const candidates = [];
    if (tryXFirst) {
      if (dx !== 0) candidates.push([Math.sign(dx), 0]);
      if (dy !== 0) candidates.push([0, Math.sign(dy)]);
    } else {
      if (dy !== 0) candidates.push([0, Math.sign(dy)]);
      if (dx !== 0) candidates.push([Math.sign(dx), 0]);
    }
    const dangerCells = this.getDangerCells(game);
    for (const [mx, my] of candidates) {
      const nx = player.gridX + mx;
      const ny = player.gridY + my;
      if (!game.map.isPassable(nx, ny)) continue;
      if (dangerCells.has(`${nx},${ny}`)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      return { move: [mx, my] };
    }
    return this.doWander(game, player);
  }

  hasEscapeRoute(game, player) {
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    for (const [dx, dy] of dirs) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) => p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      const inDanger = game.bombs.some((b) => {
        if (b.exploded) return false;
        const cells = game.explosionCells(b.gridX, b.gridY, b.range);
        return cells.some((c) => c.x === nx && c.y === ny);
      });
      if (!inDanger) return true;
    }
    return false;
  }
}

// ===== Express + Socket.IO サーバー =====

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(express.json());

const httpServer = createServer(app);
const io = new IOServer(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

const distPath = path.resolve(__dirname, "dist");

// インメモリルーム管理
const rooms = new Map();

// プールームごとのゲーム状態
const roomGames = new Map(); // roomId -> Game
const roomAIs = new Map(); // roomId -> Map<botId, BotAI>

function generateRoomId() {
  return uuidv4().slice(0, 8);
}

function generatePlayerId() {
  return `player_${uuidv4().slice(0, 8)}`;
}

function defaultColor(index) {
  const colors = ["#ff6b6b", "#4ecdc4", "#45b7d1", "#ffe66d"];
  return colors[index % colors.length];
}

// REST API: ルーム一覧
app.get("/api/rooms", (_req, res) => {
  const roomList = Array.from(rooms.values()).map((r) => ({
    id: r.id,
    name: r.name,
    mode: r.mode,
    maxPlayers: r.maxPlayers,
    playerCount: r.players.length,
    createdAt: r.createdAt,
  }));
  res.json(roomList);
});

// REST API: ルーム作成
app.post("/api/rooms", (req, res) => {
  const { name, mode, maxPlayers, playerName } = req.body;
  if (!name || !mode || !playerName) {
    res.status(400).json({ error: "name, mode, playerName are required" });
    return;
  }
  const roomId = generateRoomId();
  const playerId = generatePlayerId();
  const room = {
    id: roomId,
    name,
    mode,
    maxPlayers: maxPlayers || 4,
    players: [
      { id: playerId, name: playerName, team: null, color: defaultColor(0), isHost: true, isNPC: false },
    ],
    createdAt: Date.now(),
    lastActivity: Date.now(),
    inGame: false,
    npcCounter: 0,
    status: "waiting", // "waiting" | "playing" | "finished"
    winnerInfo: null, // { winnerName: string|null, winnerTeam: string|null, draw: boolean }
    finishedAt: null,
  };
  rooms.set(roomId, room);
  res.status(201).json({ roomId, playerId, room });
});

// REST API: ルーム参加
app.post("/api/rooms/:roomId/join", (req, res) => {
  const { roomId } = req.params;
  const { playerName } = req.body;
  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  if (room.status === "finished") {
    res.status(403).json({ error: "Room is finished" });
    return;
  }
  if (room.players.length >= room.maxPlayers) {
    res.status(403).json({ error: "Room is full" });
    return;
  }
  const playerId = generatePlayerId();
  const player = {
    id: playerId,
    name: playerName,
    team: null,
    color: defaultColor(room.players.length),
    isHost: false,
  };
  room.players.push(player);
  room.lastActivity = Date.now();
  res.json({ roomId, playerId, room });
});

// REST API: ルーム退出
app.post("/api/rooms/:roomId/leave", (req, res) => {
  const { roomId } = req.params;
  const { playerId } = req.body;
  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  const playerIndex = room.players.findIndex((p) => p.id === playerId);
  if (playerIndex === -1) {
    res.status(404).json({ error: "Player not found in room" });
    return;
  }
  const isHost = room.players[playerIndex].isHost;
  const isNPC = room.players[playerIndex].isNPC;
  room.players.splice(playerIndex, 1);
  room.lastActivity = Date.now();
  if (isHost && room.players.length > 0) {
    room.players[0].isHost = true;
  }
  const humanCount = room.players.filter((p) => !p.isNPC).length;
  if (humanCount === 0 && !room.inGame) {
    rooms.delete(roomId);
    cleanupRoomGame(roomId);
  } else if (humanCount > 0) {
    io.to(roomId).emit("room:updated", room);
  }
  res.json({ success: true, room });
});

// REST API: ルーム詳細
app.get("/api/rooms/:roomId", (req, res) => {
  const { roomId } = req.params;
  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  res.json(room);
});

// REST API: ゲーム開始
app.post("/api/rooms/:roomId", (req, res) => {
  const { roomId } = req.params;
  const room = rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: "Room not found" });
    return;
  }
  if (room.inGame) {
    res.status(400).json({ error: "Game already in progress" });
    return;
  }
  const { playerId } = req.body;
  if (!playerId) {
    res.status(400).json({ error: "playerId is required" });
    return;
  }
  const isHost = room.players.some((p) => p.id === playerId && p.isHost);
  if (!isHost) {
    res.status(403).json({ error: "Only host can start the game" });
    return;
  }

  let game = roomGames.get(roomId);
  let ais = roomAIs.get(roomId);
  if (!game || !ais) {
    // Socket.IO未接続時でもゲーム開始できるようGameを作成
    game = new Game(13, 13, 40, TIME_LIMIT_SEC, room.mode);
    roomGames.set(roomId, game);
    ais = new Map();
    roomAIs.set(roomId, ais);
    for (const p of room.players) {
      if (!game.players.has(p.id)) {
        const positions = [
          { x: 1, y: 1 },
          { x: 11, y: 1 },
          { x: 1, y: 11 },
          { x: 11, y: 11 },
        ];
        const pos = positions[Math.min(Array.from(game.players.keys()).length, positions.length - 1)];
        game.addPlayer(p.id, p.name, p.team, pos.x, pos.y);
      }
    }
  }

  if (game && ais) {
    // NPC自動補充：人間プレイヤー数を基準に最大人数までNPCを追加
    addNPCsForGameStart(room, game, ais);
  }

  room.inGame = true;
  room.status = "playing";
  room.lastActivity = Date.now();
  io.to(roomId).emit("room:updated", room);
  io.to(roomId).emit("game:start", roomId);
  startGameLoop(roomId);
  res.json({ success: true });
});

// Socket.IO
io.on("connection", (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  socket.on("room:join", (roomId, playerName, existingPlayerId, callback) => {
    const room = rooms.get(roomId);
    if (!room) {
      callback({ ok: false, error: "Room not found" });
      return;
    }
    if (room.status === "finished") {
      callback({ ok: false, error: "Room is finished" });
      return;
    }
    if (room.players.length >= room.maxPlayers) {
      callback({ ok: false, error: "Room is full" });
      return;
    }
    if (socket.data.roomId) {
      socket.leave(socket.data.roomId);
    }
    socket.data.roomId = roomId;
    // 既存のREST API参加プレイヤーIDを優先、なければsocket.idを使用
    const playerId = existingPlayerId || socket.id;
    socket.data.playerId = playerId;
    socket.join(roomId);
    // 既に同じIDのプレイヤーがいる場合は重複追加を防ぐ
    const existingPlayer = room.players.find((p) => p.id === playerId);
    if (!existingPlayer) {
      const player = {
        id: playerId,
        name: playerName,
        team: null,
        color: defaultColor(room.players.length),
        isHost: room.players.length === 0,
        isNPC: false,
      };
      room.players.push(player);
    }
    room.lastActivity = Date.now();
    if (!roomGames.has(roomId)) {
      const game = new Game(13, 13, 40, TIME_LIMIT_SEC, room.mode);
      roomGames.set(roomId, game);
      roomAIs.set(roomId, new Map());
      // ゲームに全プレイヤーを追加（重複チェック付き）
      for (const p of room.players) {
        if (!game.players.has(p.id)) {
          const positions = [
            { x: 1, y: 1 },
            { x: 11, y: 1 },
            { x: 1, y: 11 },
            { x: 11, y: 11 },
          ];
          const pos = positions[Math.min(Array.from(game.players.keys()).length, positions.length - 1)];
          game.addPlayer(p.id, p.name, p.team, pos.x, pos.y);
        }
      }
      // ゲームループはgame:start受信後に開始する（1人だけで即終了を防ぐ）
    }
    const game = roomGames.get(roomId);
    const positions = [
      { x: 1, y: 1 },
      { x: 11, y: 1 },
      { x: 1, y: 11 },
      { x: 11, y: 11 },
    ];
    // 新規ソケット参加者がゲームにまだ追加されていない場合は追加
    if (game && !game.players.has(playerId)) {
      const pos = positions[Math.min(Array.from(game.players.keys()).length, positions.length - 1)];
      game.addPlayer(playerId, playerName, null, pos.x, pos.y);
    }
    console.log(`Player ${playerName} (${playerId}) joined room ${roomId}`);
    io.to(roomId).emit("room:updated", room);
    callback({ ok: true, playerId });
  });

  socket.on("room:leave", (roomId, playerId) => {
    handlePlayerLeave(socket, roomId, playerId);
  });

  socket.on("game:start", (roomId) => {
    const room = rooms.get(roomId);
    if (!room) return;
    // 試合中は重複開始を防ぐ
    if (room.inGame) return;
    const playerId = socket.data.playerId;
    const isHost = room.players.some((p) => p.id === playerId && p.isHost);
    if (!isHost) return;

    const game = roomGames.get(roomId);
    const ais = roomAIs.get(roomId);
    if (game && ais) {
      // NPC自動補充：人間プレイヤー数を基準に最大人数までNPCを追加
      addNPCsForGameStart(room, game, ais);
    }

    room.inGame = true;
    room.status = "playing";
    room.lastActivity = Date.now();
    io.to(roomId).emit("room:updated", room);
    io.to(roomId).emit("game:start", roomId);

    // ゲームにまだ追加されていないプレイヤーを全員追加（NPC含む）
    if (game) {
      const positions = [
        { x: 1, y: 1 },
        { x: 11, y: 1 },
        { x: 1, y: 11 },
        { x: 11, y: 11 },
      ];
      let posIndex = Array.from(game.players.keys()).length;
      for (const p of room.players) {
        if (!game.players.has(p.id)) {
          const pos = positions[Math.min(posIndex, positions.length - 1)];
          game.addPlayer(p.id, p.name, p.team, pos.x, pos.y);
          posIndex++;
        }
      }
    }

    // ゲームループを開始（全プレイヤーが揃ってから開始）
    startGameLoop(roomId);
  });

  socket.on("player:input", (input) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (room) room.lastActivity = Date.now();
    const game = roomGames.get(roomId);
    if (!game || game.gameOver) return;
    const player = game.players.get(input.playerId);
    if (!player || !player.alive) return;
    if (input.type === "move") {
      game.movePlayer(input.playerId, input.dx ?? 0, input.dy ?? 0);
    } else if (input.type === "place_bomb") {
      game.placeBomb(input.playerId);
    }
  });

  socket.on("game:end", (roomId) => {
    // ゲーム終了後、どちらかがスペースキーを押すと両プレイヤーがタイトルへ戻る
    io.to(roomId).emit("game:end");
  });

  socket.on("player:rename", ({ roomId, playerId, newName }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return;
    // ゲーム開始後は名前変更不可
    if (room.inGame || room.status !== "waiting") return;
    // 空欄や不正な長さを拒否
    if (!newName || newName.trim().length === 0 || newName.trim().length > 20) return;
    player.name = newName.trim();
    room.lastActivity = Date.now();
    io.to(roomId).emit("room:updated", room);
  });


  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    const playerId = socket.data.playerId;
    if (roomId && playerId) {
      handlePlayerLeave(socket, roomId, playerId);
    }
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

function handlePlayerLeave(socket, roomId, playerId) {
  const room = rooms.get(roomId);
  if (!room) return;
  const playerIndex = room.players.findIndex((p) => p.id === playerId);
  if (playerIndex !== -1) {
    const isHost = room.players[playerIndex].isHost;
    // プレゲーム中（inGame === false）はプレイヤーをroom.playersから削除しない。
    // RoomWait→GameScreen遷移時の一時的なソケット切断でルームが消滅するのを防ぐ。
    // 試合中（inGame === true）のみ削除して、実際の離脱を反映する。
    if (room.inGame) {
      room.players.splice(playerIndex, 1);
      if (isHost && room.players.length > 0) {
        room.players[0].isHost = true;
      }
      if (room.players.length === 0) {
        rooms.delete(roomId);
        cleanupRoomGame(roomId);
      } else {
        io.to(roomId).emit("room:updated", room);
      }
    }
  }
  const game = roomGames.get(roomId);
  if (game && room.inGame) {
    game.removePlayer(playerId);
  }
  socket.leave(roomId);
  socket.data.roomId = null;
  socket.data.playerId = null;
}

function cleanupRoomGame(roomId) {
  roomGames.delete(roomId);
  roomAIs.delete(roomId);
}

// 定期クリーンアップ：不活性ルームを削除
function cleanupInactiveRooms() {
  const now = Date.now();
  const INACTIVE_LIMIT_MS = 5 * 60 * 1000; // 5分
  for (const [roomId, room] of rooms) {
    // 試合中のルームは絶対に削除しない
    if (room.inGame) continue;
    // 待機中で5分間活動がない場合のみ削除
    if (now - room.lastActivity > INACTIVE_LIMIT_MS) {
      rooms.delete(roomId);
      cleanupRoomGame(roomId);
      console.log(`Room ${roomId} deleted: inactive for 5 minutes`);
    }
  }
}

// 定期クリーンアップ：試合終了ルームを10秒後に削除
function cleanupFinishedRooms() {
  const now = Date.now();
  const FINISHED_LIMIT_MS = 10 * 1000; // 10秒
  for (const [roomId, room] of rooms) {
    if (room.status === "finished" && room.finishedAt) {
      if (now - room.finishedAt > FINISHED_LIMIT_MS) {
        rooms.delete(roomId);
        cleanupRoomGame(roomId);
        console.log(`Room ${roomId} deleted: finished for 10 seconds`);
      }
    }
  }
}

// 30秒ごとにクリーンアップを実行
const cleanupInterval = setInterval(cleanupInactiveRooms, 30 * 1000);
const cleanupFinishedInterval = setInterval(cleanupFinishedRooms, 10 * 1000);

// グレースフルシャットダウン処理
let isShuttingDown = false;
let forceExitTimer = null;

function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`Received ${signal}. Shutting down gracefully...`);
  clearInterval(cleanupInterval);

  // Socket.IO接続を終了
  io.close();

  httpServer.close(() => {
    console.log('HTTP server closed.');
    if (forceExitTimer) {
      clearTimeout(forceExitTimer);
      forceExitTimer = null;
    }
    process.exit(0);
  });

  // 10秒で強制終了
  forceExitTimer = setTimeout(() => {
    console.log('Forced shutdown after timeout.');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// HTTPサーバーエラーハンドラ
httpServer.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use.`);
  } else {
    console.error('Server error:', err);
  }
  process.exit(1);
});

function getStartPosition(game, playerCount) {
  const positions = [
    { x: 1, y: 1 },
    { x: 11, y: 1 },
    { x: 1, y: 11 },
    { x: 11, y: 11 },
  ];
  return positions[Math.min(playerCount - 1, positions.length - 1)];
}

// ゲーム開始時にNPCを自動補充する（最大人数 - 人間プレイヤー数 分だけ追加）
// 重複防止：room.inGame ガードによりgame:startの2回目以降は追加されない
function addNPCsForGameStart(room, game, ais) {
  const humanCount = room.players.filter((p) => !p.isNPC).length;
  const npcCount = room.maxPlayers - humanCount;
  if (npcCount <= 0) return;

  const npcStartIndex = room.npcCounter || 0;
  const teams = ["red", "blue", "green", "yellow"];
  const positions = [
    { x: 1, y: 1 },
    { x: 11, y: 1 },
    { x: 1, y: 11 },
    { x: 11, y: 11 },
  ];

  // 既に使用中の初期位置を収集（人間プレイヤー＋これまで追加したNPC）
  const usedPositions = new Set();
  for (const p of game.players.values()) {
    usedPositions.add(`${p.gridX},${p.gridY}`);
  }

  // チーム戦：人間プレイヤーにチームを割り当て（未割り当てのみ）
  let teamIndex = 0;
  if (room.mode === "team") {
    for (const p of room.players) {
      if (!p.isNPC && !p.team) {
        p.team = teams[teamIndex % teams.length];
        teamIndex++;
      }
    }
  }

  // NPC用の独立した位置インデックス（room.players.lengthの変動に依存しない）
  let npcPosIndex = humanCount;

  for (let i = 0; i < npcCount; i++) {
    const npcIndex = npcStartIndex + i;
    const npcId = `npc_${npcIndex}`;
    const npcName = `CPU ${npcIndex + 1}`;

    let team = null;
    if (room.mode === "team") {
      team = teams[(teamIndex + i) % teams.length];
    }

    // 重複しない初期位置を探す（四隅から順に、空いている最初の位置を採用）
    let pos = null;
    for (let j = 0; j < positions.length; j++) {
      const idx = (npcPosIndex + j) % positions.length;
      const candidate = positions[idx];
      const key = `${candidate.x},${candidate.y}`;
      if (!usedPositions.has(key)) {
        pos = candidate;
        usedPositions.add(key);
        npcPosIndex = idx + 1;
        break;
      }
    }
    // 全位置が埋まっている場合は重複を許容（フォールバック）
    if (!pos) {
      pos = positions[npcPosIndex % positions.length];
      npcPosIndex++;
    }

    const npcPlayer = {
      id: npcId,
      name: npcName,
      team: team,
      color: defaultColor(humanCount + i),
      isHost: false,
      isNPC: true,
    };

    room.players.push(npcPlayer);
    game.addPlayer(npcId, npcName, team, pos.x, pos.y, true);

    const botAI = new BotAI(npcId, "NORMAL");
    ais.set(npcId, botAI);
  }

  room.npcCounter = npcStartIndex + npcCount;
}

function startGameLoop(roomId) {
  const game = roomGames.get(roomId);
  const ais = roomAIs.get(roomId);
  if (!game || !ais) return;
  let lastTime = Date.now();
  const loop = () => {
    const now = Date.now();
    const dt = now - lastTime;
    lastTime = now;
    for (const [botId, botAI] of ais) {
      const bot = game.players.get(botId);
      if (!bot || !bot.alive) continue;
      const result = botAI.update(game, dt);
      if (result.move) {
        game.movePlayer(botId, result.move[0], result.move[1]);
      }
      if (result.placeBomb) {
        game.placeBomb(botId);
      }
    }
    game.update(dt);
    const snapshot = createSnapshot(game);
    io.to(roomId).emit("game:state", snapshot);
    if (game.gameOver) {
      io.to(roomId).emit("game:over", game.winner);
      // 試合終了後：NPCとAI状態をクリーンアップ
      const room = rooms.get(roomId);
      if (room) {
        room.inGame = false;
        room.status = "finished";
        room.finishedAt = Date.now();
        // 勝者情報を確定
        let winnerName = null;
        let winnerTeam = null;
        let draw = false;
        if (game.winnerType === "team") {
          winnerTeam = game.winner;
        } else if (game.winner) {
          const winnerPlayer = room.players.find((p) => p.id === game.winner);
          winnerName = winnerPlayer ? winnerPlayer.name : null;
        } else {
          draw = true;
        }
        room.winnerInfo = { winnerName, winnerTeam, draw };
        // 最終ランキングを保存（生存プレイヤーが上位、それ以降は脱落順）
        const finalRanking = Array.from(game.players.values())
          .filter((p) => !p.isNPC)
          .map((p) => ({
            id: p.id,
            name: p.name,
            team: p.team,
            color: p.color,
            alive: p.alive,
          }))
          .sort((a, b) => {
            // 生存者が最上位
            if (a.alive !== b.alive) return b.alive - a.alive;
            // 両方生存：同順位
            if (a.alive && b.alive) return 0;
            // 両方死亡：死亡順が遅い方が上位（eliminationOrderが大きい方が上位）
            return (b.eliminationOrder || 0) - (a.eliminationOrder || 0);
          });
        room.finalRanking = finalRanking;
        // NPCをルームから削除
        room.players = room.players.filter((p) => !p.isNPC);
        // ゲームからNPCを削除
        for (const npcId of roomAIs.get(roomId)?.keys() || []) {
          game.removePlayer(npcId);
        }
        roomAIs.get(roomId)?.clear();
        io.to(roomId).emit("room:updated", room);
      }
      return;
    }
    setTimeout(loop, 50);
  };
  loop();
}

function createSnapshot(game) {
  return {
    players: Array.from(game.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      color: p.color,
      gridX: p.gridX,
      gridY: p.gridY,
      alive: p.alive,
      bombLimit: p.bombLimit,
      bombRange: p.bombRange,
      speed: p.speed,
      placedBombs: p.placedBombs,
      isNPC: p.isNPC,
    })),
    bombs: game.bombs.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      gridX: b.gridX,
      gridY: b.gridY,
      range: b.range,
      timerMs: b.timerMs,
    })),
    explosions: game.explosions.map((e) => ({
      gridX: e.gridX,
      gridY: e.gridY,
      lifeMs: e.lifeMs,
    })),
    items: game.items.map((i) => ({
      gridX: i.gridX,
      gridY: i.gridY,
      type: i.type,
      lifeMs: i.lifeMs,
    })),
    destroyingBlocks: Array.from(game.destroyingBlocks.entries()).map(
      ([key, block]) => ({ key, item: block.item, lifeMs: block.lifeMs })
    ),
    blocks: Array.from(game.map.cells.entries()).flatMap(([y, row]) =>
      row.map((cell, x) => (cell === "block" ? { x, y } : null))
    ).filter(Boolean),
    timeRemainingSec: game.timeRemainingSec,
    gameOver: game.gameOver,
    winner: game.winner,
    winnerType: game.winnerType,
    gameMode: game.gameMode,
    aliveCount: Array.from(game.players.values()).filter((p) => p.alive).length,
  };
}

app.use(express.static(distPath));

app.get("*", (_req, res) => {
  res.sendFile(path.join(distPath, "index.html"));
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
