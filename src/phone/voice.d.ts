export class Voice {
  readonly silent: boolean
  add(level: number): void
  draw(context: CanvasRenderingContext2D, width: number, height: number, colour: string, size?: number): void
}
