import fs from 'node:fs';
import path from 'node:path';

export function normalizeRelativePath(inputPath: string): string {
  if (inputPath.includes('\0')) {
    throw new Error('Path must not contain null bytes');
  }
  const normalizedSlashes = inputPath.replace(/\\/g, '/').trim();
  if (!normalizedSlashes || normalizedSlashes === '.') {
    return '.';
  }
  if (path.isAbsolute(normalizedSlashes) || /^[a-zA-Z]:/.test(normalizedSlashes)) {
    throw new Error(`Absolute paths are not allowed: ${inputPath}`);
  }
  const segments = normalizedSlashes.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  if (segments.some((segment) => segment === '..')) {
    throw new Error(`Path traversal is not allowed: ${inputPath}`);
  }
  return segments.join('/');
}

function assertNoSymlinks(rootRealPath: string, relativePath: string): void {
  if (relativePath === '.') {
    return;
  }
  const segments = relativePath.split('/');
  let current = rootRealPath;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (!fs.existsSync(current)) {
      break;
    }
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) {
      throw new Error(`Symlinks are not allowed: ${relativePath}`);
    }
  }
}

export function resolveSafePath(rootDir: string, inputPath: string): {
  readonly absolutePath: string;
  readonly relativePath: string;
} {
  const rootRealPath = fs.realpathSync(rootDir);
  const relativePath = normalizeRelativePath(inputPath);
  const absolutePath = relativePath === '.' ? rootRealPath : path.resolve(rootRealPath, relativePath);

  const relativeCheck = path.relative(rootRealPath, absolutePath);
  if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
    throw new Error(`Path escapes workspace root: ${inputPath}`);
  }

  assertNoSymlinks(rootRealPath, relativePath);

  // Check existing target realpath as an extra guard against directory junctions/links.
  if (fs.existsSync(absolutePath)) {
    const targetRealPath = fs.realpathSync(absolutePath);
    const realRelative = path.relative(rootRealPath, targetRealPath);
    if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
      throw new Error(`Resolved path escapes workspace root: ${inputPath}`);
    }
  }

  return { absolutePath, relativePath };
}

export function isPathUnderPrefix(relativePath: string, prefix: string): boolean {
  const cleanPrefix = normalizeRelativePath(prefix).replace(/\/+$/, '');
  const cleanPath = normalizeRelativePath(relativePath);
  if (cleanPrefix === '.') return true;
  return cleanPath === cleanPrefix || cleanPath.startsWith(`${cleanPrefix}/`);
}
