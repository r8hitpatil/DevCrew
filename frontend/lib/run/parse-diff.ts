export type DiffLineKind = 'hunk' | 'add' | 'del' | 'context';

export interface DiffLine {
  readonly kind: DiffLineKind;
  readonly text: string;
}

export interface DiffFile {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
  readonly lines: readonly DiffLine[];
}

interface MutableDiffFile {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
  inHunk: boolean;
}

function extractPathFromHeader(line: string): string {
  const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
  if (match && match[2]) {
    return match[2];
  }
  return line;
}

export function parseDiff(diff: string): readonly DiffFile[] {
  if (diff.trim() === '') {
    return [];
  }

  const rawLines = diff.replaceAll('\r\n', '\n').split('\n');
  const files: MutableDiffFile[] = [];
  let current: MutableDiffFile | null = null;

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      current = {
        path: extractPathFromHeader(line),
        additions: 0,
        deletions: 0,
        lines: [],
        inHunk: false,
      };
      files.push(current);
      continue;
    }

    if (!current) {
      continue;
    }

    if (!current.inHunk) {
      if (line.startsWith('+++ ')) {
        const nextPath = line.slice(4).trim();
        if (nextPath !== '/dev/null') {
          current.path = nextPath.startsWith('b/') ? nextPath.slice(2) : nextPath;
        }
        continue;
      }
      if (line.startsWith('--- ')) {
        continue;
      }
      if (line.startsWith('@@')) {
        current.inHunk = true;
        current.lines.push({ kind: 'hunk', text: line });
      }
      continue;
    }

    if (line.startsWith('@@')) {
      current.lines.push({ kind: 'hunk', text: line });
    } else if (line.startsWith('+')) {
      current.additions += 1;
      current.lines.push({ kind: 'add', text: line });
    } else if (line.startsWith('-')) {
      current.deletions += 1;
      current.lines.push({ kind: 'del', text: line });
    } else if (line.length > 0) {
      current.lines.push({ kind: 'context', text: line });
    }
  }

  return files.map((file) => ({
    path: file.path,
    additions: file.additions,
    deletions: file.deletions,
    lines: file.lines,
  }));
}
