export type CellType = "empty" | "wall" | "block";
export type ItemType = "bombup" | "rangeup" | "speedup";
export type Team = "red" | "blue" | "green" | "yellow";

export interface Position {
  x: number;
  y: number;
}

export interface Player {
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

export interface Bomb {
  id: string;
  ownerId: string;
  gridX: number;
  gridY: number;
  range: number;
  timerMs: number;
}

export interface Explosion {
  gridX: number;
  gridY: number;
  lifeMs: number;
}

export interface Item {
  gridX: number;
  gridY: number;
  type: ItemType;
  lifeMs: number;
}

export interface GameStatus {
  timeRemainingSec: number;
  gameOver: boolean;
  winner: string | null;
  aliveCount: number;
}

export type GameMode = "individual" | "team";

export interface RoomPlayer {
  id: string;
  name: string;
  team: Team | null;
  color: string;
  isHost: boolean;
}

export interface Room {
  id: string;
  name: string;
  mode: GameMode;
  maxPlayers: number;
  players: RoomPlayer[];
  createdAt: number;
}

export interface CreateRoomRequest {
  name: string;
  mode: GameMode;
  maxPlayers: number;
  playerName: string;
}

export interface JoinRoomRequest {
  playerName: string;
}
