const DAY = 24 * 60 * 60 * 1000;

// SM-2 quality is 0–5; low-confidence correct recall is deliberately scored lower.
export function scheduleReview(previous, quality) {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  let repetitions = previous.repetitions || 0;
  let interval = previous.interval || 0;
  let easeFactor = previous.easeFactor || 2.5;
  if (q < 3) {
    repetitions = 0;
    interval = 1;
  } else {
    if (repetitions === 0) interval = 1;
    else if (repetitions === 1) interval = 6;
    else interval = Math.max(1, Math.round(interval * easeFactor));
    repetitions += 1;
  }
  easeFactor = Math.max(1.3, easeFactor + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  return { repetitions, interval, easeFactor, dueAt: Date.now() + interval * DAY };
}

export function dueCount(progress) {
  const now = Date.now();
  return progress.filter(item => item.dueAt <= now).length;
}
