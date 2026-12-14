import { Bomb as BombType } from "../types";

export class Bomb implements BombType {
  id: string;
  ownerId: string;
  gridX: number;
  gridY: number;
  range: number;
  timerMs: number;
  exploded = false;

  constructor(props: {
    id: string;
    ownerId: string;
    x: number;
    y: number;
    range: number;
    timerMs?: number;
  }) {
    this.id = props.id;
    this.ownerId = props.ownerId;
    this.gridX = props.x;
    this.gridY = props.y;
    this.range = props.range;
    this.timerMs = props.timerMs ?? 3000;
  }
}
