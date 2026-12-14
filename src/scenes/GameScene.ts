import Phaser from "phaser";
import { Game } from "../game/Game";
import { ItemType, Team } from "../types";

const CELL = 40;
const COLS = 13;
const ROWS = 13;
const GAME_W = COLS * CELL;
const GAME_H = ROWS * CELL;

const COLORS: Record<string, number> = {
  bg: 0xffd6ff,
  wall: 0x5d4037,
  block: 0x8d6e63,
  blockLight: 0xa1887f,
};

export class GameScene extends Phaser.Scene {
  private logic!: Game;
  private mapGraphics!: Phaser.GameObjects.Graphics;
  private playerSprites: Map<string, Phaser.GameObjects.Container> = new Map();
  private bombGraphics: Map<string, Phaser.GameObjects.Graphics> = new Map();
  private explosionGraphics: Phaser.GameObjects.Graphics[] = [];
  private itemGraphics: Map<string, Phaser.GameObjects.Graphics> = new Map();

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private moveCooldown = 0;
  private readonly MOVE_INTERVAL = 140;
  private botTimer = 0;
  private readonly BOT_INTERVAL = 500;

  private timeText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private overlay!: Phaser.GameObjects.Container;

  private localPlayerId = "player_1";

  constructor() {
    super("GameScene");
  }

  create(): void {
    this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, COLORS.bg)
      .setOrigin(0);

    const offsetX = (this.scale.width - GAME_W) / 2;
    const offsetY = (this.scale.height - GAME_H) / 2 - 20;

    this.logic = new Game(COLS, ROWS, CELL);

    // Local player + bots
    this.logic.addPlayer(this.localPlayerId, "You", null, 1, 1);
    const starts: [number, number][] = [
      [11, 1],
      [1, 11],
      [11, 11],
    ];
    const botNames = ["P2", "P3", "P4"];
    let bi = 0;
    for (const [x, y] of starts) {
      const id = `bot_${++bi}`;
      const team: Team | null = bi % 2 === 0 ? "red" : "blue";
      this.logic.addPlayer(id, botNames[bi - 1] ?? `P${bi + 1}`, team, x, y);
    }

    this.mapGraphics = this.add.graphics();
    this.drawMap(offsetX, offsetY);

    // UI
    this.timeText = this.add.text(20, 20, "タイム: 3:00", {
      fontSize: "24px",
      fontFamily: '"Arial", sans-serif',
      color: "#333",
      stroke: "#fff",
      strokeThickness: 4,
    });
    this.statusText = this.add.text(20, 52, "", {
      fontSize: "18px",
      fontFamily: '"Arial", sans-serif',
      color: "#333",
      stroke: "#fff",
      strokeThickness: 3,
    });
    this.updateStatus();

    // Input
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.spaceKey = this.input.keyboard!.addKey(
      Phaser.Input.Keyboard.KeyCodes.SPACE
    );

    // Game over overlay
    this.overlay = this.add.container(0, 0);
    this.overlay.setVisible(false);
    const bgRect = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.6)
      .setOrigin(0);
    const msg = this.add.text(0, 0, "", {
      fontSize: "40px",
      fontFamily: '"Arial", sans-serif',
      color: "#fff",
      stroke: "#000",
      strokeThickness: 6,
    });
    const hint = this.add.text(0, 60, "スペースでタイトルへ", {
      fontSize: "20px",
      fontFamily: '"Arial", sans-serif',
      color: "#ffe66d",
    });
    Phaser.Display.Align.In.Center(msg, this.add.zone(this.scale.width / 2, this.scale.height / 2, 1, 1));
    Phaser.Display.Align.In.Center(hint, this.add.zone(this.scale.width / 2, this.scale.height / 2 + 70, 1, 1));
    this.overlay.add([bgRect, msg, hint]);
    (this.overlay as any).msg = msg;
  }

  private drawMap(ox: number, oy: number): void {
    const g = this.mapGraphics;
    g.clear();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const type = this.logic.map.get(x, y);
        const px = ox + x * CELL;
        const py = oy + y * CELL;
        if (type === "wall") {
          g.fillStyle(COLORS.wall, 1);
          g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 8);
          g.fillStyle(0x3e2723, 1);
          g.fillRoundedRect(px + 6, py + 6, CELL - 12, CELL - 12, 4);
        } else if (type === "block") {
          g.fillStyle(COLORS.block, 1);
          g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 6);
          g.fillStyle(COLORS.blockLight, 1);
          g.fillRect(px + 8, py + 8, CELL - 16, 6);
          g.fillRect(px + 8, py + CELL - 14, CELL - 16, 6);
          g.fillRect(px + 8, py + 8, 6, CELL - 16);
          g.fillRect(px + CELL - 14, py + 8, 6, CELL - 16);
        }
      }
    }
  }

  private renderEntities(): void {
    this.playerSprites.forEach((container) => container.destroy());
    this.playerSprites.clear();
    this.bombGraphics.forEach((g) => g.destroy());
    this.bombGraphics.clear();
    this.explosionGraphics.forEach((g) => g.destroy());
    this.explosionGraphics = [];
    this.itemGraphics.forEach((g) => g.destroy());
    this.itemGraphics.clear();

    const offsetX = (this.scale.width - GAME_W) / 2;
    const offsetY = (this.scale.height - GAME_H) / 2 - 20;

    for (const player of this.logic.players.values()) {
      if (!player.alive) continue;
      const px = offsetX + player.gridX * CELL + CELL / 2;
      const py = offsetY + player.gridY * CELL + CELL / 2;
      const container = this.add.container(px, py);
      const body = this.add.circle(0, 0, CELL / 2 - 6, Phaser.Display.Color.HexStringToColor(player.color).color);
      const face = this.add.circle(0, -6, 6, 0xffffff);
      const eyeL = this.add.circle(-4, -8, 2, 0x333);
      const eyeR = this.add.circle(4, -8, 2, 0x333);
      const mouth = this.add.arc(0, 4, 5, 0, Math.PI, false, 0x333);
      container.add([body, face, eyeL, eyeR, mouth]);
      container.setDepth(10);
      this.playerSprites.set(player.id, container);
    }

    for (const bomb of this.logic.bombs) {
      if (bomb.exploded) continue;
      const px = offsetX + bomb.gridX * CELL + CELL / 2;
      const py = offsetY + bomb.gridY * CELL + CELL / 2;
      const g = this.add.graphics();
      g.fillStyle(0x222, 1);
      g.fillCircle(0, 0, CELL / 2 - 6);
      g.fillStyle(0xffe66d, 1);
      g.fillRect(-2, -CELL / 2 + 2, 4, CELL / 2 - 4);
      g.fillCircle(-2, -CELL / 2 + 2, 3);
      g.setPosition(px, py);
      g.setDepth(10);
      this.bombGraphics.set(bomb.id, g);
    }

    for (const ex of this.logic.explosions) {
      const g = this.add.graphics();
      const alpha = Math.min(1, ex.lifeMs / 300);
      g.fillStyle(0xff4422, alpha);
      g.fillRoundedRect(
        offsetX + ex.gridX * CELL + 4,
        offsetY + ex.gridY * CELL + 4,
        CELL - 8,
        CELL - 8,
        6
      );
      g.fillStyle(0xffcc00, alpha * 0.7);
      g.fillCircle(
        offsetX + ex.gridX * CELL + CELL / 2,
        offsetY + ex.gridY * CELL + CELL / 2,
        CELL / 3
      );
      g.setDepth(20);
      this.explosionGraphics.push(g);
    }

    const itemColors: Record<ItemType, number> = {
      bombup: 0x4ecdc4,
      rangeup: 0xffe66d,
      speedup: 0xff6b6b,
    };
    for (const item of this.logic.items) {
      const key = `${item.gridX},${item.gridY}`;
      if (this.itemGraphics.has(key)) continue;
      const px = offsetX + item.gridX * CELL + CELL / 2;
      const py = offsetY + item.gridY * CELL + CELL / 2;
      const g = this.add.graphics();
      g.fillStyle(itemColors[item.type], 1);
      g.fillCircle(0, 0, CELL / 2 - 5);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(0, 0, CELL / 2 - 11);
      g.setPosition(px, py);
      g.setDepth(12);
      this.itemGraphics.set(key, g);
    }
  }

  private updateStatus(): void {
    const status = this.logic.status();
    const m = Math.floor(status.timeRemainingSec / 60)
      .toString()
      .padStart(2, "0");
    const s = (status.timeRemainingSec % 60).toString().padStart(2, "0");
    this.timeText.setText(`タイム: ${m}:${s}`);

    const aliveCount = status.aliveCount;
    this.statusText.setText(`残プレイヤー: ${aliveCount} / ${this.logic.players.size}`);
  }

  showGameOver(): void {
    if ((this.overlay as any).msg) {
      const msg = (this.overlay as any).msg;
      if (this.logic.winner) {
        const winner = this.logic.players.get(this.logic.winner);
        msg.setText(winner ? `${winner.name} の勝利！` : "勝利！");
      } else {
        msg.setText("時間切れ！引き分け");
      }
    }
    this.overlay.setVisible(true);
    this.overlay.setDepth(100);
  }

  update(_time: number, dt: number): void {
    if (this.logic.gameOver) {
      if (this.spaceKey.isDown) {
        this.scene.stop();
        this.scene.start("TitleScene");
      }
      return;
    }

    this.moveCooldown -= dt;
    if (this.moveCooldown <= 0) {
      let moved = false;
      if (this.cursors.left.isDown)
        moved = this.logic.movePlayer(this.localPlayerId, -1, 0);
      else if (this.cursors.right.isDown)
        moved = this.logic.movePlayer(this.localPlayerId, 1, 0);
      else if (this.cursors.up.isDown)
        moved = this.logic.movePlayer(this.localPlayerId, 0, -1);
      else if (this.cursors.down.isDown)
        moved = this.logic.movePlayer(this.localPlayerId, 0, 1);
      if (moved) this.moveCooldown = this.MOVE_INTERVAL;
    }

    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.logic.placeBomb(this.localPlayerId);
    }

    this.botTimer -= dt;
    if (this.botTimer <= 0) {
      const bots = Array.from(this.logic.players.values()).filter(
        (p) => p.id !== this.localPlayerId && p.alive
      );
      for (const bot of bots) {
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)];
        this.logic.movePlayer(bot.id, dx, dy);
        if (Math.random() < 0.15) this.logic.placeBomb(bot.id);
      }
      this.botTimer = this.BOT_INTERVAL;
    }

    this.logic.update(dt);
    this.renderEntities();
    this.updateStatus();

    if (this.logic.gameOver) {
      this.showGameOver();
    }
  }
}
