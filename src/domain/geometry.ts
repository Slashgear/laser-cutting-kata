export function perimeter(w: number, h: number): number {
  return 2 * (w + h);
}

export function validateRectangle(
  x: number,
  y: number,
  pieceW: number,
  pieceH: number,
  supportW: number,
  supportH: number,
): boolean {
  return x >= 0 && y >= 0 && x + pieceW <= supportW && y + pieceH <= supportH;
}
