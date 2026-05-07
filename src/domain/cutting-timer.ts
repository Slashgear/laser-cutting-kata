import { logger } from "../lib/logger";

type TimerHandle = ReturnType<typeof setTimeout>;

const planSubmissionTimers = new Map<string, TimerHandle>();
const cuttingTimers = new Map<string, TimerHandle>();

export function schedulePlanSubmissionDeadline(
  orderId: string,
  maxResponseTimestamp: number,
  onExpired: () => void,
): void {
  clearPlanSubmissionTimer(orderId);
  const delay = Math.max(0, maxResponseTimestamp - Date.now());
  logger.info("timer.plan_deadline_scheduled", { orderId, delayMs: delay });
  planSubmissionTimers.set(
    orderId,
    setTimeout(() => {
      logger.warn("timer.plan_deadline_expired", { orderId });
      onExpired();
    }, delay),
  );
}

export function clearPlanSubmissionTimer(orderId: string): void {
  const handle = planSubmissionTimers.get(orderId);
  if (handle !== undefined) {
    clearTimeout(handle);
    planSubmissionTimers.delete(orderId);
  }
}

export function scheduleCuttingCompletion(
  orderId: string,
  cuttingEndsAt: number,
  onComplete: () => void,
): void {
  clearCuttingTimer(orderId);
  const delay = Math.max(0, cuttingEndsAt - Date.now());
  logger.info("timer.cutting_scheduled", { orderId, delayMs: delay });
  cuttingTimers.set(
    orderId,
    setTimeout(() => {
      logger.info("timer.cutting_complete", { orderId });
      onComplete();
    }, delay),
  );
}

export function clearCuttingTimer(orderId: string): void {
  const handle = cuttingTimers.get(orderId);
  if (handle !== undefined) {
    clearTimeout(handle);
    cuttingTimers.delete(orderId);
  }
}

export function clearAllTimers(orderId: string): void {
  clearPlanSubmissionTimer(orderId);
  clearCuttingTimer(orderId);
}
