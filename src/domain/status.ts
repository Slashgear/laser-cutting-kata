
export type FranchiseeStatus = "premium" | "normal" | "low-cost";

export type FranchiseeRankEntry = {
  id: string;
  totalEarnings: number;
};

export type StatusChange = {
  franchiseeId: string;
  oldStatus: FranchiseeStatus;
  newStatus: FranchiseeStatus;
};

export function recalculateStatuses(
  franchisees: Array<FranchiseeRankEntry & { status: FranchiseeStatus }>,
  premiumPct: number,
  lowcostPct: number,
): { statuses: Map<string, FranchiseeStatus>; changes: StatusChange[] } {
  const sorted = [...franchisees].sort((a, b) => b.totalEarnings - a.totalEarnings);
  const count = sorted.length;
  const premiumCount = Math.max(1, Math.round((premiumPct / 100) * count));
  const lowcostCount = Math.max(1, Math.round((lowcostPct / 100) * count));

  const statuses = new Map<string, FranchiseeStatus>();
  const changes: StatusChange[] = [];

  sorted.forEach((f, i) => {
    let newStatus: FranchiseeStatus;
    if (count === 1) {
      newStatus = "normal";
    } else if (i < premiumCount) {
      newStatus = "premium";
    } else if (i >= count - lowcostCount) {
      newStatus = "low-cost";
    } else {
      newStatus = "normal";
    }

    statuses.set(f.id, newStatus);
    if (newStatus !== f.status) {
      changes.push({ franchiseeId: f.id, oldStatus: f.status, newStatus });
    }
  });

  return { statuses, changes };
}

export function getRankedNeighbours(
  franchisees: Array<FranchiseeRankEntry & { name: string }>,
  franchiseeId: string,
): {
  previous: (FranchiseeRankEntry & { name: string }) | null;
  next: (FranchiseeRankEntry & { name: string }) | null;
} {
  const sorted = [...franchisees].sort((a, b) => b.totalEarnings - a.totalEarnings);
  const idx = sorted.findIndex((f) => f.id === franchiseeId);
  return {
    previous: idx > 0 ? sorted[idx - 1] : null,
    next: idx < sorted.length - 1 ? sorted[idx + 1] : null,
  };
}
