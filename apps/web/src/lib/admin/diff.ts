export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
}

function splitLines(value: string): string[] {
  if (value.length === 0) {
    return [];
  }
  const normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const withoutTrailingNewline = normalized.endsWith('\n')
    ? normalized.slice(0, -1)
    : normalized;
  if (withoutTrailingNewline.length === 0) {
    return [''];
  }
  return withoutTrailingNewline.split('\n');
}

/**
 * Deterministic longest-common-subsequence line diff.
 *
 * Removals are emitted before additions when both choices preserve the same
 * LCS length, so output is stable across runs and platforms.
 */
export function computeLineDiff(before: string, after: string): DiffLine[] {
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  const beforeLength = beforeLines.length;
  const afterLength = afterLines.length;

  if (beforeLength === 0 && afterLength === 0) {
    return [];
  }
  if (beforeLength === 0) {
    return afterLines.map((text) => ({ type: 'add', text }));
  }
  if (afterLength === 0) {
    return beforeLines.map((text) => ({ type: 'remove', text }));
  }

  const lcs: number[][] = Array.from({ length: beforeLength + 1 }, () =>
    new Array<number>(afterLength + 1).fill(0),
  );

  for (let i = beforeLength - 1; i >= 0; i -= 1) {
    for (let j = afterLength - 1; j >= 0; j -= 1) {
      if (beforeLines[i] === afterLines[j]) {
        lcs[i]![j] = (lcs[i + 1]![j + 1] ?? 0) + 1;
      } else {
        const skipBefore = lcs[i + 1]![j] ?? 0;
        const skipAfter = lcs[i]![j + 1] ?? 0;
        lcs[i]![j] = skipBefore >= skipAfter ? skipBefore : skipAfter;
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < beforeLength && j < afterLength) {
    if (beforeLines[i] === afterLines[j]) {
      lines.push({ type: 'context', text: beforeLines[i]! });
      i += 1;
      j += 1;
      continue;
    }
    const skipBefore = lcs[i + 1]![j] ?? 0;
    const skipAfter = lcs[i]![j + 1] ?? 0;
    if (skipBefore >= skipAfter) {
      lines.push({ type: 'remove', text: beforeLines[i]! });
      i += 1;
    } else {
      lines.push({ type: 'add', text: afterLines[j]! });
      j += 1;
    }
  }
  while (i < beforeLength) {
    lines.push({ type: 'remove', text: beforeLines[i]! });
    i += 1;
  }
  while (j < afterLength) {
    lines.push({ type: 'add', text: afterLines[j]! });
    j += 1;
  }
  return lines;
}
