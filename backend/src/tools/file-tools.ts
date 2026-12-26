import fs from 'node:fs';
import path from 'node:path';
import type { ToolCall, ToolDefinition } from '../llm/types.js';
import { isPathUnderPrefix, normalizeRelativePath, resolveSafePath } from './sandbox-fs.js';

export type FileToolName = 'list_files' | 'read_file' | 'write_file';

export interface FileToolPermissions {
  readonly allowedTools: readonly FileToolName[];
  readonly writePrefixes?: readonly string[];
}

export interface ToolExecutionResult {
  readonly output: string;
  readonly path: string;
  readonly isError: boolean;
}

const TOOL_DEFINITIONS: Readonly<Record<FileToolName, ToolDefinition>> = {
  list_files: {
    name: 'list_files',
    description: 'List files and directories inside a relative directory within the run workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative directory path inside the workspace (use "." for root).',
        },
      },
      required: ['path'],
    },
  },
  read_file: {
    name: 'read_file',
    description: 'Read a UTF-8 text file inside the run workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
      },
      required: ['path'],
    },
  },
  write_file: {
    name: 'write_file',
    description: 'Write UTF-8 text content to a file inside your allowed folder.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative file path inside your allowed folder.',
        },
        content: {
          type: 'string',
          description: 'Full file content to write.',
        },
      },
      required: ['path', 'content'],
    },
  },
};

const IGNORED_DIRS = new Set(['.git', 'node_modules']);

function readStringArg(args: Readonly<Record<string, unknown>>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string') {
    throw new Error(`Tool argument "${key}" must be a string`);
  }
  return value;
}

function collectFiles(rootDir: string, currentDir: string, results: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      collectFiles(rootDir, fullPath, results);
    } else {
      results.push(relPath);
    }
  }
}

export function getToolDefinitions(allowedTools: readonly FileToolName[]): ToolDefinition[] {
  return allowedTools.map((name) => TOOL_DEFINITIONS[name]);
}

export function executeFileTool(
  workspaceDir: string,
  call: ToolCall,
  permissions: FileToolPermissions,
): ToolExecutionResult {
  const name = call.name as FileToolName;
  if (!permissions.allowedTools.includes(name)) {
    return {
      output: `Error: tool "${call.name}" is not permitted for this agent`,
      path: typeof call.arguments.path === 'string' ? call.arguments.path : '',
      isError: true,
    };
  }

  let requestedPath = '';
  try {
    requestedPath = readStringArg(call.arguments, 'path');
    const resolved = resolveSafePath(workspaceDir, requestedPath);

    if (name === 'list_files') {
      if (!fs.existsSync(resolved.absolutePath)) {
        return {
          output: `Error: directory not found: ${resolved.relativePath}`,
          path: resolved.relativePath,
          isError: true,
        };
      }
      const stat = fs.statSync(resolved.absolutePath);
      if (!stat.isDirectory()) {
        return {
          output: `Error: path is not a directory: ${resolved.relativePath}`,
          path: resolved.relativePath,
          isError: true,
        };
      }
      const files: string[] = [];
      collectFiles(fs.realpathSync(workspaceDir), resolved.absolutePath, files);
      return {
        output: files.length > 0 ? files.join('\n') : '(empty directory)',
        path: resolved.relativePath,
        isError: false,
      };
    }

    if (name === 'read_file') {
      if (!fs.existsSync(resolved.absolutePath)) {
        return {
          output: `Error: file not found: ${resolved.relativePath}`,
          path: resolved.relativePath,
          isError: true,
        };
      }
      const stat = fs.statSync(resolved.absolutePath);
      if (!stat.isFile()) {
        return {
          output: `Error: path is not a file: ${resolved.relativePath}`,
          path: resolved.relativePath,
          isError: true,
        };
      }
      const content = fs.readFileSync(resolved.absolutePath, 'utf8');
      return {
        output: content,
        path: resolved.relativePath,
        isError: false,
      };
    }

    // write_file
    if (isPathUnderPrefix(resolved.relativePath, 'tests/acceptance')) {
      return {
        output: 'Error: acceptance tests are read-only and cannot be modified by any agent',
        path: resolved.relativePath,
        isError: true,
      };
    }

    const writePrefixes = permissions.writePrefixes ?? [];
    if (writePrefixes.length === 0) {
      return {
        output: 'Error: write_file is not allowed for this agent',
        path: resolved.relativePath,
        isError: true,
      };
    }

    const allowed = writePrefixes.some((prefix) => isPathUnderPrefix(resolved.relativePath, prefix));
    if (!allowed) {
      return {
        output: `Error: writes are restricted to [${writePrefixes.join(', ')}], got ${resolved.relativePath}`,
        path: resolved.relativePath,
        isError: true,
      };
    }

    const cleanRel = normalizeRelativePath(resolved.relativePath);
    if (cleanRel === '.') {
      return {
        output: 'Error: cannot write to workspace root directory',
        path: resolved.relativePath,
        isError: true,
      };
    }

    const content = readStringArg(call.arguments, 'content');
    fs.mkdirSync(path.dirname(resolved.absolutePath), { recursive: true });
    fs.writeFileSync(resolved.absolutePath, content, 'utf8');
    return {
      output: `Wrote ${content.length} bytes to ${cleanRel}`,
      path: cleanRel,
      isError: false,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      output: `Error: ${message}`,
      path: requestedPath,
      isError: true,
    };
  }
}
