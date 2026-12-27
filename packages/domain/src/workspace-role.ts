export type WorkspaceRole = 'owner' | 'administrator' | 'editor' | 'viewer';

export function canReadWorkspaceRecords(role: WorkspaceRole): boolean {
  return (
    role === 'owner' ||
    role === 'administrator' ||
    role === 'editor' ||
    role === 'viewer'
  );
}

export function canWriteWorkspaceRecords(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'administrator' || role === 'editor';
}

export function canCommentOnWorkspace(role: WorkspaceRole): boolean {
  return canWriteWorkspaceRecords(role);
}

export function canManageWorkspaceMembers(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'administrator';
}

export function canTransferWorkspaceOwnership(role: WorkspaceRole): boolean {
  return role === 'owner';
}

export function canDeleteHousehold(role: WorkspaceRole): boolean {
  return role === 'owner';
}
