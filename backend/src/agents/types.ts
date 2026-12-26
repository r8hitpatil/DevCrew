import type { FileToolPermissions } from '../tools/file-tools.js';
import type { AgentRole } from '../types.js';

export interface AgentConfig {
  readonly role: AgentRole;
  readonly think: boolean;
  readonly systemPrompt: string;
  readonly permissions: FileToolPermissions;
}
