import { CellType, ItemType } from "../types";

const ITEM_CHANCE = 0.25;

export class GridMap {
  readonly cols: number;
  readonly rows: number;
  readonly cells: CellType[][];
  readonly items: Map<string, ItemType> = new Map();

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.cells = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => "empty")
    );
  }

  get(x: number, y: number): CellType | null {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return null;
    return this.cells[y][x];
  }

  set(x: number, y: number, type: CellType): void {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return;
    this.cells[y][x] = type;
  }

  isPassable(x: number, y: number): boolean {
    const cell = this.get(x, y);
    return cell === "empty";
  }

  isDestructible(x: number, y: number): boolean {
    return this.get(x, y) === "block";
  }

  destroyBlock(x: number, y: number): ItemType | null {
    if (!this.isDestructible(x, y)) return null;
    this.set(x, y, "empty");
    if (Math.random() < ITEM_CHANCE) {
      const types: ItemType[] = ["bombup", "rangeup", "speedup"];
      const type = types[Math.floor(Math.random() * types.length)];
      this.items.set(`${x},${y}`, type);
      return type;
    }
    return null;
  }

  generate(): void {
    const { cols, rows } = this;
    // Border walls
    for (let x = 0; x < cols; x++) {
      this.set(x, 0, "wall");
      this.set(x, rows - 1, "wall");
    }
    for (let y = 0; y < rows; y++) {
      this.set(0, y, "wall");
      this.set(cols - 1, y, "wall");
    }
    // Pillars: indestructible walls at even/even positions
    for (let y = 2; y < rows - 1; y += 2) {
      for (let x = 2; x < cols - 1; x += 2) {
        this.set(x, y, "wall");
      }
    }
    // Destructible blocks filling remaining inner cells
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (this.get(x, y) === "empty") {
          this.set(x, y, "block");
        }
      }
    }
    // Keep player start zones clear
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
