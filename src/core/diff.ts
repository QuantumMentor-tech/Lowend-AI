// Minimal line diff (longest common subsequence) for the Improve Script
// preview. Pure and dependency-free; scripts are small enough for O(n·m).
import type { DiffLine } from '../shared/providers';

export function diffLines(before: string, after: string): DiffLine[] {
  const a = String(before ?? '').split('\n');
  const b = String(after ?? '').split('\n');

  // Trim the common prefix/suffix first so the table stays small.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < start; i++) out.push({ type: 'same', text: a[i] });

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;

  // lcs[i][j] = LCS length of midA[i:] and midB[j:]
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      out.push({ type: 'same', text: midA[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ type: 'del', text: midA[i] });
      i++;
    } else {
      out.push({ type: 'add', text: midB[j] });
      j++;
    }
  }
  while (i < n) out.push({ type: 'del', text: midA[i++] });
  while (j < m) out.push({ type: 'add', text: midB[j++] });

  for (let k = endA; k < a.length; k++) out.push({ type: 'same', text: a[k] });
  return out;
}

export function diffStats(diff: DiffLine[]): { added: number; removed: number; unchanged: number } {
  return diff.reduce(
    (acc, line) => {
      if (line.type === 'add') acc.added++;
      else if (line.type === 'del') acc.removed++;
      else acc.unchanged++;
      return acc;
    },
    { added: 0, removed: 0, unchanged: 0 },
  );
}
