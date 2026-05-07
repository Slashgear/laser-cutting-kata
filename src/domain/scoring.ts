import { perimeter } from "./geometry";

type Piece = { pieceW: number; pieceH: number; qty: number; gainPerPiece: number };

export function calculateCuttingTime(pieces: Piece[], laserSpeed: number): number {
  const total = pieces.reduce((sum, p) => sum + p.qty * perimeter(p.pieceW, p.pieceH), 0);
  return total / laserSpeed;
}

export function calculateGain(
  pieces: Piece[],
  errorPenalty: number,
  delayPenalty: number,
  anyInvalid: boolean,
  isLate: boolean,
): number {
  const gross = pieces.reduce((sum, p) => sum + p.qty * p.gainPerPiece, 0);
  return gross - (anyInvalid ? errorPenalty : 0) - (isLate ? delayPenalty : 0);
}
