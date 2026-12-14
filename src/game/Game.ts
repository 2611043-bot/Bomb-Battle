import { GridMap } from "./Map";
import { Player } from "./Player";
import { Bomb } from "./Bomb";
import { Explosion, GameStatus, Item, ItemType, Team } from "../types";

const BOMB_TIMER_MS = 3000;
const EXPLOSION_LIFE_MS = 500;
const ITEM_LIFE_MS = 10000;
const TIME_LIMIT_SEC = 180;
const BLOCK_DESTROY_LIFE_MS = 400;

const PLAYER_COLORS: string[] = ["#ff6b6b", "#4ecdc4", "#45b7d1", "#ffe66d"];

let idCounter = 0;
function nextId(): string {
  return `entity_${++idCounter}`;
}

export class Game {
  readonly cols: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly map: GridMap;
  readonly players: Map<string, Player> = new Map();
  readonly bombs: Bomb[] = [];
  explosions: Explosion[] = [];
  items: Item[] = [];
  destroyingBlocks: Map<string, { item?: ItemType; lifeMs: number }> = new Map();
  timeRemainingSec: number;
  gameOver = false;
  winner: string | null = null;
  private timeAccumulator = 0;

  constructor(cols = 13, rows = 13, cellSize = 40, timeLimitSec = TIME_LIMIT_SEC) {
    this.cols = cols;
    this.rows = rows;
    this.cellSize = cellSize;
    this.map = new GridMap(cols, rows);
    this.map.generate();
    this.timeRemainingSec = timeLimitSec;
  }

  addPlayer(
    id: string,
    name: string,
    team: Team | null,
    startX: number,
    startY: number
  ): Player {
    const color = PLAYER_COLORS[this.players.size % PLAYER_COLORS.length];
    const player = new Player({ id, name, team, color, startX, startY });
    this.players.set(id, player);
    return player;
  }

  removePlayer(id: string): void {
    this.players.delete(id);
  }

  placeBomb(playerId: string): Bomb | null {
    const player = this.players.get(playerId);
    if (!player || !player.alive) return null;
    if (!player.canPlaceBomb()) return null;
    const cell = this.map.get(player.gridX, player.gridY);
    if (cell !== "empty") return null;
    const hasBomb = this.bombs.some(
      (b) => b.gridX === player.gridX && b.gridY === player.gridY && !b.exploded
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

  movePlayer(playerId: string, dx: number, dy: number): boolean {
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

  private explodeBomb(bomb: Bomb): void {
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
      this.hitPlayers(cell.x, cell.y);
    }
  }

  public explosionCells(cx: number, cy: number, range: number): { x: number; y: number }[] {
    const cells: { x: number; y: number }[] = [{ x: cx, y: cy }];
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
      for (let step = 1; step <= range; step++) {
        const x = cx + dx * step;
        const y = cy + dy * step;
        const cell = this.map.get(x, y);
        if (cell === null) break;
        cells.push({ x, y });
        if (cell === "wall") break;
      }
    }
    return cells;
  }

  private hitPlayers(x: number, y: number): void {
    for (const player of this.players.values()) {
      if (!player.alive) continue;
      if (player.gridX === x && player.gridY === y) {
        player.kill();
      }
    }
  }

  private collectItems(): void {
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

  private applyItem(player: Player, type: ItemType): void {
    if (type === "bombup") player.bombLimit += 1;
    else if (type === "rangeup") player.bombRange += 1;
    else if (type === "speedup") player.speed += 1;
  }

  checkGameOver(): void {
    if (this.gameOver) return;
    const alive = Array.from(this.players.values()).filter((p) => p.alive);
    if (alive.length <= 1) {
      this.gameOver = true;
      this.winner = alive.length === 1 ? alive[0]!.id : null;
    }
  }

  update(dtMs: number): void {
    if (this.gameOver) return;

    // Timer
    this.timeAccumulator += dtMs;
    while (this.timeAccumulator >= 1000) {
      this.timeAccumulator -= 1000;
      if (this.timeRemainingSec > 0) this.timeRemainingSec -= 1;
      if (this.timeRemainingSec <= 0) {
        this.timeRemainingSec = 0;
        const alive = Array.from(this.players.values()).filter((p) => p.alive);
        if (alive.length > 1) {
          this.gameOver = true;
          this.winner = null;
        }
      }
    }

    // Bomb timers
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const bomb = this.bombs[i];
      if (bomb.exploded) continue;
      bomb.timerMs -= dtMs;
      if (bomb.timerMs <= 0) {
        this.explodeBomb(bomb);
      }
    }

    // Explosion life
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      this.explosions[i].lifeMs -= dtMs;
      if (this.explosions[i].lifeMs <= 0) {
        this.explosions.splice(i, 1);
      }
    }

    // Item life
    for (let i = this.items.length - 1; i >= 0; i--) {
      this.items[i].lifeMs -= dtMs;
      if (this.items[i].lifeMs <= 0) {
        this.items.splice(i, 1);
      }
    }

    // Destroying block life
    for (const [key, block] of this.destroyingBlocks) {
      block.lifeMs -= dtMs;
      if (block.lifeMs <= 0) {
        this.destroyingBlocks.delete(key);
      }
    }

    this.collectItems();
    this.checkGameOver();
  }

  status(): GameStatus {
    const alive = Array.from(this.players.values()).filter((p) => p.alive);
    return {
      timeRemainingSec: this.timeRemainingSec,
      gameOver: this.gameOver,
      winner: this.winner,
      aliveCount: alive.length,
    };
  }
}
