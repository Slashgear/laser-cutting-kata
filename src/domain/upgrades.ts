export type UpgradeLevel = 0 | 1 | 2 | 3;

export const UPGRADES = [
  { level: 0, name: "Base",   multiplier: 1,   price: 0    },
  { level: 1, name: "Bronze", multiplier: 1.5, price: 500  },
  { level: 2, name: "Silver", multiplier: 2.5, price: 2000 },
  { level: 3, name: "Gold",   multiplier: 4,   price: 5000 },
] as const;

export function upgradeMultiplier(level: number): number {
  return UPGRADES[Math.min(Math.max(level, 0), 3)]?.multiplier ?? 1;
}

export function nextUpgrade(level: number) {
  const next = UPGRADES[level + 1];
  return next ?? null;
}
