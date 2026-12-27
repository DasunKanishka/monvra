import {
  apiKeyCanRead,
  apiKeyCanWrite,
  type ApiKeyScope,
} from './api-key-scope.js';
import {
  canReadWorkspaceRecords,
  canWriteWorkspaceRecords,
  type WorkspaceRole,
} from './workspace-role.js';

export type ApiKeyAccessInput = {
  scopes: readonly ApiKeyScope[];
  role: WorkspaceRole;
};

export function apiKeyCanReadWorkspace(input: ApiKeyAccessInput): boolean {
  return apiKeyCanRead(input.scopes) && canReadWorkspaceRecords(input.role);
}

export function apiKeyCanWriteWorkspace(input: ApiKeyAccessInput): boolean {
  return apiKeyCanWrite(input.scopes) && canWriteWorkspaceRecords(input.role);
}
