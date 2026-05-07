export function perimeter(w: number, h: number): number {
  return 2 * (w + h);
}

export function rectanglesOverlap(
  x1: number,
  y1: number,
  w1: number,
  h1: number,
  x2: number,
  y2: number,
  w2: number,
  h2: number,
): boolean {
  return x1 < x2 + w2 && x2 < x1 + w1 && y1 < y2 + h2 && y2 < y1 + h1;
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
