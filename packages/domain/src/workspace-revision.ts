export type WorkspaceRevisionInput = {
  stored: number;
  submitted: number;
};

function assertRevision(value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('Workspace revision must be a positive integer');
  }
}

export function workspaceRevisionMatches(
  input: WorkspaceRevisionInput,
): boolean {
  assertRevision(input.stored);
  assertRevision(input.submitted);
  return input.stored === input.submitted;
}

export function postedJournalUsesRevisionCheck(): boolean {
  return false;
}
