import { Player as PlayerType, Team } from "../types";

export class Player implements PlayerType {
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

  constructor(props: {
    id: string;
    name: string;
    team: Team | null;
    color: string;
    startX: number;
    startY: number;
  }) {
    this.id = props.id;
    this.name = props.name;
    this.team = props.team;
    this.color = props.color;
    this.gridX = props.startX;
    this.gridY = props.startY;
    this.alive = true;
    this.bombLimit = 1;
    this.bombRange = 2;
    this.speed = 1;
    this.placedBombs = 0;
  }

  kill(): void {
    this.alive = false;
  }

  canPlaceBomb(): boolean {
    return this.placedBombs < this.bombLimit;
  }
}
