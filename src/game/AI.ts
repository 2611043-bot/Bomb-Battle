import { Game } from "./Game";
import { Player } from "./Player";
import { Item } from "../types";

export type Difficulty = "EASY" | "NORMAL" | "HARD";

export interface DifficultyParams {
  visionRange: number;
  trackTimeLimitMs: number;
  decisionIntervalMs: number;
  bombCooldownMs: number;
  avoidDangerChance: number;
  seekItemChance: number;
  chaseChance: number;
}

const DIFFICULTY_PARAMS: Record<Difficulty, DifficultyParams> = {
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

export type AIState =
  | "WANDER"
  | "SEEK_ITEM"
  | "CHASE"
  | "ESCAPE"
  | "PLACE_BOMB"
  | "WAIT";

export interface AITarget {
  type: "player" | "item" | "position";
  id?: string;
  x: number;
  y: number;
  setAtMs: number;
}

export class BotAI {
  readonly playerId: string;
  readonly difficulty: Difficulty;
  private params: DifficultyParams;
  private state: AIState = "WANDER";
  private target: AITarget | null = null;
  private lastDecisionMs = 0;
  private bombCooldownMs = 0;
  private stuckCounter = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(playerId: string, difficulty: Difficulty = "NORMAL") {
    this.playerId = playerId;
    this.difficulty = difficulty;
    this.params = DIFFICULTY_PARAMS[difficulty];
  }

  update(
    game: Game,
    dtMs: number
  ): { move?: [number, number]; placeBomb?: boolean } {
    const player = game.players.get(this.playerId);
    if (!player || !player.alive) return {};

    this.lastDecisionMs += dtMs;
    this.bombCooldownMs = Math.max(0, this.bombCooldownMs - dtMs);

    // 危険回避が最優先
    const escape = this.tryEscape(game, player);
    if (escape) return escape;

    // 決定間隔
    if (this.lastDecisionMs < this.params.decisionIntervalMs) return {};
    this.lastDecisionMs = 0;

    // 追跡対象の有効期限チェック
    const nowMs = Date.now();
    if (this.target && this.target.type === "player") {
      const targetPlayer = game.players.get(this.target!.id!);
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
        // 位置が大きくズレたら見失ったとみなす
        this.target = null;
      }
    }

    // 状態遷移
    this.decideState(game, player, nowMs);

    return this.executeState(game, player);
  }

  private tryEscape(
    game: Game,
    player: Player
  ): { move?: [number, number]; placeBomb?: boolean } | null {
    // 自分がいるセルに爆弾があるか、爆風が来る予定かチェック
    const dangerBombs = game.bombs.filter(
      (b) => !b.exploded && b.timerMs < 1500
    );

    for (const bomb of dangerBombs) {
      const cells = game.explosionCells(bomb.gridX, bomb.gridY, bomb.range);
      if (
        cells.some((c) => c.x === player.gridX && c.y === player.gridY)
      ) {
        // 危険！逃げる
        const escapeDir = this.findEscapeDirection(game, player, bomb);
        if (escapeDir) {
          this.state = "ESCAPE";
          return { move: escapeDir };
        }
      }
    }

    // 周囲のセルが爆風範囲になるかチェック
    const dirs: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    for (const [dx, dy] of dirs) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      const willBeDanger = game.bombs.some((b) => {
        if (b.exploded) return false;
        const cells = game.explosionCells(b.gridX, b.gridY, b.range);
        return cells.some((c) => c.x === nx && c.y === ny);
      });
      if (willBeDanger && Math.random() * 100 < this.params.avoidDangerChance) {
        this.state = "ESCAPE";
        return { move: [dx, dy] };
      }
    }

    return null;
  }

  private findEscapeDirection(
    game: Game,
    player: Player,
    bomb: { gridX: number; gridY: number; range: number }
  ): [number, number] | null {
    const dirs: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    const dangerCells = new Set(
      game.explosionCells(bomb.gridX, bomb.gridY, bomb.range).map(
        (c) => `${c.x},${c.y}`
      )
    );

    const safe: [number, number][] = [];
    for (const [dx, dy] of dirs) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) =>
          p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      if (!dangerCells.has(`${nx},${ny}`)) {
        safe.push([dx, dy]);
      }
    }

    if (safe.length === 0) return null;
    return safe[Math.floor(Math.random() * safe.length)];
  }

  private decideState(
    game: Game,
    player: Player,
    nowMs: number
  ): void {
    // アイテム探索
    const nearbyItem = this.findNearbyItem(game, player);
    if (
      nearbyItem &&
      Math.random() * 100 < this.params.seekItemChance
    ) {
      this.state = "SEEK_ITEM";
      this.target = {
        type: "item",
        x: nearbyItem.gridX,
        y: nearbyItem.gridY,
        setAtMs: nowMs,
      };
      return;
    }

    // プレイヤー発見（視界内）
    const visiblePlayer = this.findVisiblePlayer(game, player);
    if (visiblePlayer && Math.random() * 100 < this.params.chaseChance) {
      this.state = "CHASE";
      this.target = {
        type: "player",
        id: visiblePlayer.id,
        x: visiblePlayer.gridX,
        y: visiblePlayer.gridY,
        setAtMs: nowMs,
      };
      return;
    }

    // 通常巡回
    this.state = "WANDER";
    this.target = null;
  }

  private findNearbyItem(game: Game, player: Player): Item | null {
    let nearest: Item | null = null;
    let nearestDist = Infinity;
    for (const item of game.items) {
      const dist = Math.abs(item.gridX - player.gridX) + Math.abs(item.gridY - player.gridY);
      if (dist <= this.params.visionRange && dist < nearestDist) {
        nearestDist = dist;
        nearest = item;
      }
    }
    return nearest;
  }

  private findVisiblePlayer(game: Game, player: Player): Player | null {
    let nearest: Player | null = null;
    let nearestDist = Infinity;
    for (const p of game.players.values()) {
      if (p.id === this.playerId || !p.alive) continue;
      const dist = Math.abs(p.gridX - player.gridX) + Math.abs(p.gridY - player.gridY);
      if (dist <= this.params.visionRange && dist < nearestDist) {
        // 視界遮断チェック（簡易：直線上に壁があるか）
        if (!this.isLineOfSightBlocked(game, player.gridX, player.gridY, p.gridX, p.gridY)) {
          nearestDist = dist;
          nearest = p;
        }
      }
    }
    return nearest;
  }

  private isLineOfSightBlocked(
    game: Game,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): boolean {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    const sx = x1 < x2 ? 1 : -1;
    const sy = y1 < y2 ? 1 : -1;
    let err = dx - dy;
    let x = x1;
    let y = y1;

    while (true) {
      if (x === x2 && y === y2) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
      if ((x !== x1 || y !== y1) && (x !== x2 || y !== y2)) {
        const cell = game.map.get(x, y);
        if (cell === "wall" || cell === "block") return true;
      }
    }
    return false;
  }

  private executeState(
    game: Game,
    player: Player
  ): { move?: [number, number]; placeBomb?: boolean } {
    switch (this.state) {
      case "ESCAPE":
        return this.doEscape(game, player);
      case "SEEK_ITEM":
        return this.doSeekItem(game, player);
      case "CHASE":
        return this.doChase(game, player);
      case "WANDER":
      default:
        return this.doWander(game, player);
    }
  }

  private doEscape(
    game: Game,
    player: Player
  ): { move?: [number, number]; placeBomb?: boolean } {
    const dirs: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    const dangerCells = new Set<string>();
    for (const bomb of game.bombs) {
      if (bomb.exploded) continue;
      for (const c of game.explosionCells(bomb.gridX, bomb.gridY, bomb.range)) {
        dangerCells.add(`${c.x},${c.y}`);
      }
    }

    const safe: [number, number][] = [];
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
        (p) =>
          p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      safe.push([dx, dy]);
    }

    if (safe.length > 0) {
      return { move: safe[Math.floor(Math.random() * safe.length)] };
    }
    return {};
  }

  private doSeekItem(
    game: Game,
    player: Player
  ): { move?: [number, number]; placeBomb?: boolean } {
    if (!this.target || this.target.type !== "item") return this.doWander(game, player);

    const item = game.items.find(
      (i) => i.gridX === this.target!.x && i.gridY === this.target!.y
    );
    if (!item) return this.doWander(game, player);

    return this.moveToward(game, player, item.gridX, item.gridY);
  }

  private doChase(
    game: Game,
    player: Player
  ): { move?: [number, number]; placeBomb?: boolean } {
    if (!this.target || this.target.type !== "player") return this.doWander(game, player);

    const targetPlayer = game.players.get(this.target.id!);
    if (!targetPlayer || !targetPlayer.alive) return this.doWander(game, player);

    // 更新ターゲット位置
    this.target.x = targetPlayer.gridX;
    this.target.y = targetPlayer.gridY;

    const dist =
      Math.abs(player.gridX - targetPlayer.gridX) +
      Math.abs(player.gridY - targetPlayer.gridY);

    // 近距離なら爆弾設置を検討
    if (dist <= 2 && this.bombCooldownMs <= 0 && player.canPlaceBomb()) {
      const escapeExists = this.hasEscapeRoute(game, player);
      if (escapeExists && Math.random() * 100 < 50) {
        this.bombCooldownMs = this.params.bombCooldownMs;
        return { placeBomb: true };
      }
    }

    return this.moveToward(game, player, targetPlayer.gridX, targetPlayer.gridY);
  }

  private doWander(
    game: Game,
    player: Player
  ): { move?: [number, number]; placeBomb?: boolean } {
    const dirs: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];

    // 停滞チェック
    if (player.gridX === this.lastX && player.gridY === this.lastY) {
      this.stuckCounter++;
    } else {
      this.stuckCounter = 0;
    }
    this.lastX = player.gridX;
    this.lastY = player.gridY;

    // シャッフルしてランダムに
    const shuffled = [...dirs].sort(() => Math.random() - 0.5);
    for (const [dx, dy] of shuffled) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) =>
          p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      return { move: [dx, dy] };
    }

    return {};
  }

  private moveToward(
    game: Game,
    player: Player,
    tx: number,
    ty: number
  ): { move?: [number, number]; placeBomb?: boolean } {
    const dx = tx - player.gridX;
    const dy = ty - player.gridY;

    // X優先かY優先かランダム
    const tryXFirst = Math.random() < 0.5;
    const candidates: [number, number][] = [];

    if (tryXFirst) {
      if (dx !== 0) candidates.push([Math.sign(dx), 0]);
      if (dy !== 0) candidates.push([0, Math.sign(dy)]);
    } else {
      if (dy !== 0) candidates.push([0, Math.sign(dy)]);
      if (dx !== 0) candidates.push([Math.sign(dx), 0]);
    }

    for (const [mx, my] of candidates) {
      const nx = player.gridX + mx;
      const ny = player.gridY + my;
      if (!game.map.isPassable(nx, ny)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) =>
          p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      return { move: [mx, my] };
    }

    return this.doWander(game, player);
  }

  private hasEscapeRoute(game: Game, player: Player): boolean {
    const dirs: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    for (const [dx, dy] of dirs) {
      const nx = player.gridX + dx;
      const ny = player.gridY + dy;
      if (!game.map.isPassable(nx, ny)) continue;
      const occupied = game.bombs.some(
        (b) => !b.exploded && b.gridX === nx && b.gridY === ny
      );
      if (occupied) continue;
      const other = Array.from(game.players.values()).find(
        (p) =>
          p.id !== this.playerId && p.alive && p.gridX === nx && p.gridY === ny
      );
      if (other) continue;
      // 爆風が来ないかチェック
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
