import Phaser from "phaser";
import type { Socket } from "socket.io-client";
import { ItemType, Team } from "../types";

const CELL = 40;
const COLS = 13;
const ROWS = 13;
const GAME_W = COLS * CELL;

const COLORS: Record<string, number> = {
  bg: 0xffd6ff,
  wall: 0x4a3a3a,
  wallHighlight: 0x6b5a5a,
  block: 0xd7a85a,
  blockDark: 0x8d5a2a,
};

interface RemotePlayer {
  id: string;
  name: string;
  team: Team | null;
  color: string;
  gridX: number;
  gridY: number;
  alive: boolean;
  bombLimit: number;
  bombRange: number;
  speed: number;
  placedBombs: number;
}

interface RemoteBomb {
  id: string;
  ownerId: string;
  gridX: number;
  gridY: number;
  range: number;
  timerMs: number;
}

interface RemoteExplosion {
  gridX: number;
  gridY: number;
  lifeMs: number;
}

interface RemoteItem {
  gridX: number;
  gridY: number;
  type: ItemType;
  lifeMs: number;
}

interface RemoteDestroyingBlock {
  key: string;
  item?: ItemType;
  lifeMs: number;
}

interface RemoteBlock {
  x: number;
  y: number;
}

interface GameStateSnapshot {
  players: RemotePlayer[];
  bombs: RemoteBomb[];
  explosions: RemoteExplosion[];
  items: RemoteItem[];
  destroyingBlocks: RemoteDestroyingBlock[];
  blocks: RemoteBlock[];
  timeRemainingSec: number;
  gameOver: boolean;
  winner: string | null;
  winnerType: string | null;
  gameMode: string;
  aliveCount: number;
}

export class GameScene extends Phaser.Scene {
  private socket: Socket | null = null;
  private roomId: string | null = null;
  private playerId: string | null = null;
  private playerName: string = "プレイヤー";

  private latestState: GameStateSnapshot | null = null;
  private stateReceived = false;

  private isSceneReady = false;
  private pendingNetworkInfo: {
    socket: Socket;
    roomId: string;
    playerId: string;
    playerName: string;
  } | null = null;

  private mapGraphics!: Phaser.GameObjects.Graphics;
  private playerSprites: Map<string, Phaser.GameObjects.Container> = new Map();
  private bombGraphics: Map<string, Phaser.GameObjects.Graphics> = new Map();
  private bombTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private explosionGraphics: Phaser.GameObjects.Graphics[] = [];
  private itemGraphics: Map<string, Phaser.GameObjects.Graphics> = new Map();
  private destroyingBlockGraphics: Map<string, Phaser.GameObjects.Graphics> = new Map();

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;
  private moveCooldown = 0;
  private readonly MOVE_INTERVAL = 140;

  private timeText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private overlay!: Phaser.GameObjects.Container;
  private connectingText!: Phaser.GameObjects.Text;

  constructor() {
    super("GameScene");
  }

  setNetworkInfo(
    socket: Socket,
    roomId: string,
    playerId: string,
    playerName: string
  ): void {
    this.socket = socket;
    this.roomId = roomId;
    this.playerId = playerId;
    this.playerName = playerName;
    // ソケットはすでに接続済み（SocketProviderで管理）のため、
    // 接続中テキストを非表示にしてゲーム状態の受信を待つ
    if (this.connectingText) {
      this.connectingText.setVisible(false);
    }
    if (this.isSceneReady) {
      this.setupSocketListeners();
    } else {
      this.pendingNetworkInfo = { socket, roomId, playerId, playerName };
    }
  }

  private setupSocketListeners(): void {
    if (!this.socket) return;

    const socket = this.socket;

    socket.on("connect", () => {
      this.connectingText.setText("ルームに参加中...");
      socket.emit(
        "room:join",
        this.roomId!,
        this.playerName,
        this.playerId,
        (result: { ok: boolean; playerId?: string; error?: string }) => {
          if (result.ok) {
            this.playerId = result.playerId || this.playerId;
            this.connectingText.setText("ゲーム状態を待っています...");
          } else {
            this.connectingText.setText(`エラー: ${result.error}`);
          }
        }
      );
    });

    socket.on("room:joined", (_roomId: string, pid: string) => {
      this.playerId = pid;
      this.connectingText.setVisible(false);
      this.stateReceived = false;
    });

    socket.on("game:state", (snapshot: GameStateSnapshot) => {
      this.latestState = snapshot;
      this.stateReceived = true;
      // 接続中テキストを確実に非表示にする
      if (this.connectingText) {
        this.connectingText.setVisible(false);
      }
      this.updateStatus();
    });

    socket.on("game:start", () => {
      this.connectingText.setVisible(false);
    });

    socket.on("game:over", () => {
      this.showGameOver();
    });

    socket.on("room:updated", (_room: any) => {
      // Room info updated
    });

    socket.on("error", (message: string) => {
      this.connectingText.setText(`エラー: ${message}`);
    });

    socket.on("disconnect", () => {
      this.connectingText.setVisible(true);
      this.connectingText.setText("切断しました。再接続中...");
      this.stateReceived = false;
    });
  }

  create(): void {
    this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, COLORS.bg)
      .setOrigin(0);

    this.mapGraphics = this.add.graphics();

    // UI - HUD above map, centered horizontally
    const hudY = 10;
    const hudBg = this.add
      .rectangle(this.scale.width / 2, hudY + 40, 300, 60, 0x000000, 0.5)
      .setOrigin(0.5);
    hudBg.setDepth(5);

    this.timeText = this.add.text(this.scale.width / 2, hudY + 20, "タイム: --:--", {
      fontSize: "22px",
      fontFamily: '"Arial", sans-serif',
      color: "#ffe66d",
      stroke: "#000",
      strokeThickness: 4,
    });
    this.timeText.setOrigin(0.5);
    this.timeText.setDepth(6);
    this.statusText = this.add.text(this.scale.width / 2, hudY + 50, "接続中...", {
      fontSize: "18px",
      fontFamily: '"Arial", sans-serif',
      color: "#fff",
      stroke: "#000",
      strokeThickness: 3,
    });
    this.statusText.setOrigin(0.5);
    this.statusText.setDepth(6);

    // Connecting overlay
    this.connectingText = this.add.text(0, 0, "サーバーに接続中...", {
      fontSize: "24px",
      fontFamily: '"Arial", sans-serif',
      color: "#fff",
      stroke: "#000",
      strokeThickness: 4,
    });
    Phaser.Display.Align.In.Center(
      this.connectingText,
      this.add.zone(this.scale.width / 2, this.scale.height / 2, 1, 1)
    );

    // Game over overlay
    this.overlay = this.add.container(0, 0);
    this.overlay.setVisible(false);
    const overlayBg = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.7)
      .setOrigin(0);
    overlayBg.setDepth(90);

    // Result panel background
    const panel = this.add
      .rectangle(this.scale.width / 2, this.scale.height / 2, 420, 260, 0x222222, 0.95)
      .setOrigin(0.5);
    panel.setStrokeStyle(4, 0xffe66d);
    panel.setDepth(95);

    const resultMsg = this.add.text(this.scale.width / 2, this.scale.height / 2 - 70, "", {
      fontSize: "48px",
      fontFamily: '"Arial", sans-serif',
      color: "#ffe66d",
      stroke: "#000",
      strokeThickness: 6,
    });
    resultMsg.setOrigin(0.5);
    resultMsg.setDepth(100);

    const winnerMsg = this.add.text(this.scale.width / 2, this.scale.height / 2 - 10, "", {
      fontSize: "26px",
      fontFamily: '"Arial", sans-serif',
      color: "#ffffff",
      stroke: "#000",
      strokeThickness: 4,
    });
    winnerMsg.setOrigin(0.5);
    winnerMsg.setDepth(100);

    const subMsg = this.add.text(this.scale.width / 2, this.scale.height / 2 + 30, "", {
      fontSize: "20px",
      fontFamily: '"Arial", sans-serif',
      color: "#ffd6ff",
      stroke: "#000",
      strokeThickness: 3,
    });
    subMsg.setOrigin(0.5);
    subMsg.setDepth(100);

    const hint = this.add.text(this.scale.width / 2, this.scale.height / 2 + 80, "スペースでタイトルへ", {
      fontSize: "18px",
      fontFamily: '"Arial", sans-serif',
      color: "#ffe66d",
      stroke: "#000",
      strokeThickness: 3,
    });
    hint.setOrigin(0.5);
    hint.setDepth(100);

    this.overlay.add([overlayBg, panel, resultMsg, winnerMsg, subMsg, hint]);
    (this.overlay as any).resultMsg = resultMsg;
    (this.overlay as any).winnerMsg = winnerMsg;
    (this.overlay as any).subMsg = subMsg;

    // Input
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.spaceKey = this.input.keyboard!.addKey(
      Phaser.Input.Keyboard.KeyCodes.SPACE
    );
    this.keyW = this.input.keyboard!.addKey(
      Phaser.Input.Keyboard.KeyCodes.W
    );
    this.keyA = this.input.keyboard!.addKey(
      Phaser.Input.Keyboard.KeyCodes.A
    );
    this.keyS = this.input.keyboard!.addKey(
      Phaser.Input.Keyboard.KeyCodes.S
    );
    this.keyD = this.input.keyboard!.addKey(
      Phaser.Input.Keyboard.KeyCodes.D
    );

    this.isSceneReady = true;
    if (this.pendingNetworkInfo) {
      const info = this.pendingNetworkInfo;
      this.pendingNetworkInfo = null;
      this.socket = info.socket;
      this.roomId = info.roomId;
      this.playerId = info.playerId;
      this.playerName = info.playerName;
      if (this.connectingText) {
        this.connectingText.setVisible(false);
      }
      this.setupSocketListeners();
    }
  }

  private sendInput(type: "move" | "place_bomb", dx?: number, dy?: number): void {
    if (!this.socket || !this.playerId) return;
    this.socket.emit("player:input", {
      type,
      playerId: this.playerId,
      ...(dx !== undefined ? { dx } : {}),
      ...(dy !== undefined ? { dy } : {}),
    });
  }

  private drawMap(ox: number, oy: number): void {
    const g = this.mapGraphics;
    g.clear();

    const destroyingKeys = new Set(
      this.latestState?.destroyingBlocks.map((b) => b.key) ?? []
    );
    const blockKeys = new Set(
      this.latestState?.blocks?.map((b) => `${b.x},${b.y}`) ?? []
    );

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const px = ox + x * CELL;
        const py = oy + y * CELL;
        const key = `${x},${y}`;

        // Skip blocks being destroyed (they are drawn with animation separately)
        if (destroyingKeys.has(key)) continue;

        const isWall =
          x === 0 ||
          x === COLS - 1 ||
          y === 0 ||
          y === ROWS - 1 ||
          (x % 2 === 0 && y % 2 === 0 && x > 0 && x < COLS - 1 && y > 0 && y < ROWS - 1);

        if (isWall) {
          // 壊せない壁：石のような頑丈な見た目
          g.fillStyle(COLORS.wall, 1);
          g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 6);
          // 縁取り
          g.fillStyle(COLORS.wallHighlight, 1);
          g.fillRect(px + 2, py + 2, CELL - 4, 4);
          g.fillRect(px + 2, py + CELL - 6, CELL - 4, 4);
          g.fillRect(px + 2, py + 2, 4, CELL - 4);
          g.fillRect(px + CELL - 6, py + 2, 4, CELL - 4);
          // ひび割れ模様
          g.fillStyle(0x3a2a2a, 1);
          g.fillRect(px + 8, py + 8, 2, 6);
          g.fillRect(px + 14, py + 12, 6, 2);
          g.fillRect(px + 20, py + 8, 2, 6);
        } else if (blockKeys.has(key)) {
          // 壊せるブロック：木箱のような見た目
          g.fillStyle(COLORS.block, 1);
          g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 4);
          // 木目の縦線
          g.fillStyle(COLORS.blockDark, 1);
          g.fillRect(px + 8, py + 4, 2, CELL - 8);
          g.fillRect(px + CELL - 10, py + 4, 2, CELL - 8);
          // 木目の横線
          g.fillRect(px + 4, py + 8, CELL - 8, 2);
          g.fillRect(px + 4, py + CELL - 10, CELL - 8, 2);
          // コーナー補強
          g.fillRect(px + 4, py + 4, 4, 4);
          g.fillRect(px + CELL - 8, py + 4, 4, 4);
          g.fillRect(px + 4, py + CELL - 8, 4, 4);
          g.fillRect(px + CELL - 8, py + CELL - 8, 4, 4);
        }
        // ブロックがないセルは何も描画しない（背景のみ）
      }
    }
  }

  private renderEntities(): void {
    if (!this.stateReceived || !this.latestState) return;

    const offsetX = (this.scale.width - GAME_W) / 2;
    const offsetY = 80;

    // Draw static map
    this.drawMap(offsetX, offsetY);

    // Clear previous entities
    this.playerSprites.forEach((container) => container.destroy());
    this.playerSprites.clear();
    this.bombGraphics.forEach((g) => g.destroy());
    this.bombGraphics.clear();
    this.bombTexts.forEach((t) => t.destroy());
    this.bombTexts.clear();
    this.explosionGraphics.forEach((g) => g.destroy());
    this.explosionGraphics = [];
    this.itemGraphics.forEach((g) => g.destroy());
    this.itemGraphics.clear();
    this.destroyingBlockGraphics.forEach((g) => g.destroy());
    this.destroyingBlockGraphics.clear();

    // Players
    for (const p of this.latestState.players) {
      if (!p.alive) continue;
      const px = offsetX + p.gridX * CELL + CELL / 2;
      const py = offsetY + p.gridY * CELL + CELL / 2;
      const isLocal = p.id === this.playerId;
      const container = this.add.container(px, py);
      const bodyColor = isLocal ? 0xffffff : Phaser.Display.Color.HexStringToColor(p.color).color;
      const body = this.add.circle(0, 0, CELL / 2 - 6, bodyColor);
      const face = this.add.circle(0, -6, 6, 0xffffff);
      const eyeL = this.add.circle(-4, -8, 2, 0x333);
      const eyeR = this.add.circle(4, -8, 2, 0x333);
      const mouth = this.add.arc(0, 4, 5, 0, Math.PI, false, 0x333);
      container.add([body, face, eyeL, eyeR, mouth]);
      container.setDepth(10);
      this.playerSprites.set(p.id, container);
    }

    // Bombs
    for (const b of this.latestState.bombs) {
      if (b.timerMs <= 0) continue;
      const px = offsetX + b.gridX * CELL + CELL / 2;
      const py = offsetY + b.gridY * CELL + CELL / 2;
      const g = this.add.graphics();

      const remainingSec = Math.ceil(b.timerMs / 1000);
      const isCritical = b.timerMs < 1000;
      const isDanger = b.timerMs < 500;
      const flash = isCritical && (Date.now() % (isDanger ? 150 : 300)) < (isDanger ? 75 : 150);

      g.fillStyle(0x222, 1);
      g.fillCircle(0, 0, CELL / 2 - 6);

      const bombText = this.add.text(0, 0, remainingSec.toString(), {
        fontSize: "14px",
        fontFamily: '"Arial", sans-serif',
        color: "#fff",
        stroke: "#000",
        strokeThickness: 4,
      });
      bombText.setOrigin(0.5);
      bombText.setPosition(px, py + 2);
      bombText.setDepth(11);
      this.bombTexts.set(b.id, bombText);

      if (isCritical) {
        g.fillStyle(flash ? 0xff4422 : 0x660000, 0.8);
        g.fillCircle(0, 0, CELL / 2 - 8);
      }

      g.fillStyle(0xffe66d, 1);
      g.fillRect(-2, -CELL / 2 + 2, 4, CELL / 2 - 4);
      g.fillCircle(-2, -CELL / 2 + 2, 3);

      if (isDanger && Date.now() % 100 < 30) {
        g.fillStyle(0xffcc00, 1);
        g.fillCircle(
          (Math.random() - 0.5) * 10,
          -CELL / 2 + (Math.random() - 0.5) * 10,
          2
        );
      }

      g.setPosition(px, py);
      g.setDepth(10);
      this.bombGraphics.set(b.id, g);
    }

    // Explosions
    for (const ex of this.latestState.explosions) {
      if (ex.lifeMs <= 0) continue;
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

    // Items
    const itemColors: Record<ItemType, number> = {
      bombup: 0x4ecdc4,
      rangeup: 0xffe66d,
      speedup: 0xff6b6b,
    };
    for (const item of this.latestState.items) {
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

    // Destroying blocks
    for (const block of this.latestState.destroyingBlocks) {
      if (block.lifeMs <= 0) {
        continue;
      }
      const [x, y] = block.key.split(",").map(Number);
      const progress = 1 - block.lifeMs / 400;
      const px = offsetX + x * CELL + CELL / 2;
      const py = offsetY + y * CELL + CELL / 2;

      const g = this.add.graphics();
      g.fillStyle(0xffcc00, 1 - progress);
      g.fillRoundedRect(px + 4, py + 4, CELL - 8, CELL - 8, 6 - progress * 4);

      for (let i = 0; i < 4; i++) {
        const angle = (progress * Math.PI * 2) + (i * Math.PI / 2);
        const dist = progress * 12;
        g.fillStyle(0x8d6e63, 1 - progress);
        g.fillRect(px + Math.cos(angle) * dist - 2, py + Math.sin(angle) * dist - 2, 4, 4);
      }

      g.fillStyle(0x999, (1 - progress) * 0.6);
      g.fillCircle(px, py - CELL / 4, progress * 8);

      g.setDepth(15);
      this.destroyingBlockGraphics.set(block.key, g);
    }
  }

  private updateStatus(): void {
    if (!this.latestState) {
      this.timeText.setText("タイム: --:--");
      this.statusText.setText("接続中...");
      return;
    }

    const { timeRemainingSec, aliveCount } = this.latestState;
    const m = Math.floor(timeRemainingSec / 60).toString().padStart(2, "0");
    const s = (timeRemainingSec % 60).toString().padStart(2, "0");
    this.timeText.setText(`タイム: ${m}:${s}`);

    const totalPlayers = this.latestState.players.length;
    this.statusText.setText(`残プレイヤー: ${aliveCount} / ${totalPlayers}`);
  }

  showGameOver(): void {
    // 接続中テキストを非表示にして重複を防ぐ
    if (this.connectingText) {
      this.connectingText.setVisible(false);
    }
    const resultMsg = (this.overlay as any).resultMsg;
    const winnerMsg = (this.overlay as any).winnerMsg;
    const subMsg = (this.overlay as any).subMsg;
    const winnerType = this.latestState?.winnerType;
    const winner = this.latestState?.winner;

    resultMsg.setText("");
    winnerMsg.setText("");
    subMsg.setText("");

    if (winnerType === "team") {
      // Team mode: show team name with color
      const teamColors: Record<string, { text: string; color: string }> = {
        red: { text: "RED TEAM", color: "#ff6b6b" },
        blue: { text: "BLUE TEAM", color: "#4ecdc4" },
        green: { text: "GREEN TEAM", color: "#45b7d1" },
        yellow: { text: "YELLOW TEAM", color: "#ffe66d" },
      };
      const teamInfo = teamColors[winner ?? "red"];
      resultMsg.setText(`${teamInfo.text} WIN!`);
      resultMsg.setColor(teamInfo.color);
      winnerMsg.setText("");
      subMsg.setText("チームで勝利！");
      winnerMsg.setColor("#ffffff");
      subMsg.setColor("#ffd6ff");
    } else if (winner && this.latestState) {
      // Individual mode: show player name - bright red/yellow
      const winnerId = winner;
      const winnerPlayer = this.latestState.players.find((p) => p.id === winnerId);
      resultMsg.setText(`${winnerPlayer?.name ?? "プレイヤー"} の勝利！`);
      resultMsg.setColor("#ff6b6b");
      winnerMsg.setText("おめでとうございます！");
      winnerMsg.setColor("#ffffff");
      subMsg.setText("");
    } else {
      // Draw
      resultMsg.setText("DRAW");
      resultMsg.setColor("#ffffff");
      winnerMsg.setText("");
      subMsg.setText("引き分けです");
      subMsg.setColor("#ffd6ff");
    }
    this.overlay.setVisible(true);
    this.overlay.setDepth(100);
  }

  update(_time: number, dt: number): void {
    if (this.latestState?.gameOver) {
      if (Phaser.Input.Keyboard.JustDown(this.spaceKey) && this.socket) {
        this.socket.emit("game:end", this.roomId);
      }
      // ゲームオーバー後も爆発アニメーションなどを描画し続ける
      this.renderEntities();
      return;
    }

    this.moveCooldown -= dt;
    if (this.moveCooldown <= 0) {
      let moved = false;
      // 矢印キーまたはWASDキーで移動（両方押しでも二重移動しない）
      const left = this.cursors.left.isDown || this.keyA.isDown;
      const right = this.cursors.right.isDown || this.keyD.isDown;
      const up = this.cursors.up.isDown || this.keyW.isDown;
      const down = this.cursors.down.isDown || this.keyS.isDown;
      if (left) {
        this.sendInput("move", -1, 0);
        moved = true;
      } else if (right) {
        this.sendInput("move", 1, 0);
        moved = true;
      } else if (up) {
        this.sendInput("move", 0, -1);
        moved = true;
      } else if (down) {
        this.sendInput("move", 0, 1);
        moved = true;
      }
      if (moved) this.moveCooldown = this.MOVE_INTERVAL;
    }

    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.sendInput("place_bomb");
    }

    this.renderEntities();
  }
}
