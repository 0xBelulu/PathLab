export type CodeGrowthDay = {
  date: string;
  commits: number;
  files: number;
  lines: number;
  added: number;
  deleted: number;
};

export type CodeGrowth = {
  firstDate: string;
  lastDate: string;
  lastCommit: string;
  timeZone: string;
  sourceExtensions: readonly string[];
  days: readonly CodeGrowthDay[];
  totals: {
    commits: number;
    files: number;
    lines: number;
    added: number;
    deleted: number;
  };
};

export type CodeGrowthColumn = {
  firstDate: string;
  lastDate: string;
  spanDays: number;
  activeDays: number;
  commits: number;
  files: number;
  lines: number;
  added: number;
  deleted: number;
  merged: boolean;
};

export type FoldCodeGrowthOptions = {
  maxColumns?: number;
  maxBucketDays?: number;
  minorDeltaThreshold?: number;
  bucketVolumeThreshold?: number;
};

const DEFAULT_MAX_COLUMNS = 28;
const DEFAULT_MAX_BUCKET_DAYS = 4;
const DEFAULT_MINOR_DELTA_THRESHOLD = 600;
const DEFAULT_BUCKET_VOLUME_THRESHOLD = 600;
const MIN_BAR_HEIGHT_PX = 3;

function parseUtcDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return undefined;
  return Date.UTC(year, month - 1, day);
}

function calendarDaySpan(firstDate: string, lastDate: string, fallbackLength: number) {
  const start = parseUtcDay(firstDate);
  const end = parseUtcDay(lastDate);
  if (start === undefined || end === undefined) return fallbackLength;
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function toColumn(slice: readonly CodeGrowthDay[]): CodeGrowthColumn {
  const first = slice[0];
  const last = slice[slice.length - 1];
  const spanDays = calendarDaySpan(first.date, last.date, slice.length);
  let activeDays = 0;
  let commits = 0;
  let added = 0;
  let deleted = 0;
  for (const day of slice) {
    if (day.commits > 0) activeDays += 1;
    commits += day.commits;
    added += day.added;
    deleted += day.deleted;
  }
  return {
    firstDate: first.date,
    lastDate: last.date,
    spanDays,
    activeDays,
    commits,
    files: last.files,
    lines: last.lines,
    added,
    deleted,
    merged: spanDays > 1 || slice.length > 1,
  };
}

function mergeColumns(left: CodeGrowthColumn, right: CodeGrowthColumn): CodeGrowthColumn {
  return {
    firstDate: left.firstDate,
    lastDate: right.lastDate,
    spanDays: calendarDaySpan(left.firstDate, right.lastDate, left.spanDays + right.spanDays),
    activeDays: left.activeDays + right.activeDays,
    commits: left.commits + right.commits,
    files: right.files,
    lines: right.lines,
    added: left.added + right.added,
    deleted: left.deleted + right.deleted,
    merged: true,
  };
}

function isMinorDay(day: CodeGrowthDay, minorThreshold: number) {
  return day.commits === 0 || day.added + day.deleted < minorThreshold;
}

function foldMinorBuckets(
  run: readonly CodeGrowthDay[],
  maxBucketDays: number,
  bucketVolumeThreshold: number,
): CodeGrowthDay[][] {
  const buckets: CodeGrowthDay[][] = [];
  let current: CodeGrowthDay[] = [];
  let currentCommits = 0;
  let currentVolume = 0;

  for (const day of run) {
    current.push(day);
    currentCommits += day.commits;
    currentVolume += day.added + day.deleted;
    const span = calendarDaySpan(current[0].date, day.date, current.length);
    // 等攒到至少一次真实提交再封桶，避免切出全 0 空柱。
    if (currentCommits > 0 && (span >= maxBucketDays || currentVolume >= bucketVolumeThreshold)) {
      buckets.push(current);
      current = [];
      currentCommits = 0;
      currentVolume = 0;
    }
  }

  if (current.length > 0) {
    if (buckets.length > 0 && currentCommits === 0) {
      buckets[buckets.length - 1].push(...current);
    } else {
      buckets.push(current);
    }
  }

  return buckets;
}

function collapseMinorRuns(
  days: readonly CodeGrowthDay[],
  maxBucketDays: number,
  minorThreshold: number,
  bucketVolumeThreshold: number,
): CodeGrowthColumn[] {
  const columns: CodeGrowthColumn[] = [];
  let index = 0;

  while (index < days.length) {
    if (!isMinorDay(days[index], minorThreshold)) {
      columns.push(toColumn([days[index]]));
      index += 1;
      continue;
    }

    let end = index + 1;
    while (end < days.length && isMinorDay(days[end], minorThreshold)) end += 1;
    const run = days.slice(index, end);

    if (run.length === 1 && run[0].commits > 0) {
      columns.push(toColumn(run));
    } else {
      for (const bucket of foldMinorBuckets(run, maxBucketDays, bucketVolumeThreshold)) {
        columns.push(toColumn(bucket));
      }
    }
    index = end;
  }

  return columns;
}

function compactToMaxColumns(columns: CodeGrowthColumn[], maxColumns: number): CodeGrowthColumn[] {
  const next = [...columns];
  if (next.length <= maxColumns) return next;

  let maxRiseIndex = -1;
  let maxFallIndex = -1;
  let maxRise = 0;
  let maxFall = 0;
  for (let i = 1; i < next.length; i += 1) {
    const delta = next[i].lines - next[i - 1].lines;
    if (delta > maxRise) {
      maxRise = delta;
      maxRiseIndex = i;
    }
    if (delta < maxFall) {
      maxFall = delta;
      maxFallIndex = i;
    }
  }

  while (next.length > maxColumns) {
    let bestIndex = -1;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < next.length - 1; i += 1) {
      const touchesAnchor =
        i === maxRiseIndex || i + 1 === maxRiseIndex || i === maxFallIndex || i + 1 === maxFallIndex;
      const volume = next[i].added + next[i].deleted + next[i + 1].added + next[i + 1].deleted;
      const score = volume + (touchesAnchor ? 1e12 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    if (bestIndex === -1) break;
    next.splice(bestIndex, 2, mergeColumns(next[bestIndex], next[bestIndex + 1]));
    if (maxRiseIndex > bestIndex) maxRiseIndex -= 1;
    if (maxFallIndex > bestIndex) maxFallIndex -= 1;
  }

  return next;
}

/**
 * 将连续的低活跃日（空档或小修）聚拢成多日区间柱，并控制在柱数上限内。
 */
export function foldCodeGrowthDays(
  days: readonly CodeGrowthDay[],
  options: FoldCodeGrowthOptions = {},
): CodeGrowthColumn[] {
  if (days.length === 0) return [];
  if (days.length <= 2) return days.map((day) => toColumn([day]));

  const maxColumns = Math.max(2, options.maxColumns ?? DEFAULT_MAX_COLUMNS);
  const maxBucketDays = Math.max(2, options.maxBucketDays ?? DEFAULT_MAX_BUCKET_DAYS);
  const minorDeltaThreshold = Math.max(0, options.minorDeltaThreshold ?? DEFAULT_MINOR_DELTA_THRESHOLD);
  const bucketVolumeThreshold = Math.max(0, options.bucketVolumeThreshold ?? DEFAULT_BUCKET_VOLUME_THRESHOLD);

  const ensureAtLeastTwo = (candidate: CodeGrowthColumn[]) =>
    candidate.length >= 2 ? candidate : days.map((day) => toColumn([day]));

  let columns = collapseMinorRuns(days, maxBucketDays, minorDeltaThreshold, bucketVolumeThreshold);
  if (columns.length <= maxColumns) return ensureAtLeastTwo(columns);

  for (const span of [5, 7, 10, 14, 21, 30]) {
    if (span <= maxBucketDays) continue;
    columns = collapseMinorRuns(
      days,
      span,
      minorDeltaThreshold,
      Math.max(bucketVolumeThreshold, span * 150),
    );
    if (columns.length <= maxColumns) return ensureAtLeastTwo(columns);
  }

  for (const threshold of [1000, 1500, 2500, 4000, 6000]) {
    if (threshold <= minorDeltaThreshold) continue;
    columns = collapseMinorRuns(days, Math.max(7, maxBucketDays), threshold, Math.round(threshold * 1.5));
    if (columns.length <= maxColumns) return ensureAtLeastTwo(columns);
  }

  return ensureAtLeastTwo(compactToMaxColumns(columns, maxColumns));
}

/**
 * 用平方根缩放柱高并保留最小可见高度，避免大峰值把维护期小修压成隐形。
 */
export function growthBarHeight(value: number, maxValue: number, maxHeight: number): number {
  if (value <= 0 || maxValue <= 0 || maxHeight <= 0) return 0;
  return Math.max(MIN_BAR_HEIGHT_PX, (Math.sqrt(value) / Math.sqrt(maxValue)) * maxHeight);
}
