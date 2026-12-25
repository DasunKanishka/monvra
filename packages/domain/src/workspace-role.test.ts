import { expect, test } from 'vitest';
import {
  canCommentOnWorkspace,
  canDeleteHousehold,
  canManageWorkspaceMembers,
  canReadWorkspaceRecords,
  canTransferWorkspaceOwnership,
  canWriteWorkspaceRecords,
} from './workspace-role.js';

test('every membership role can read workspace records', () => {
  expect(canReadWorkspaceRecords('viewer')).toBe(true);
  expect(canReadWorkspaceRecords('editor')).toBe(true);
  expect(canReadWorkspaceRecords('administrator')).toBe(true);
  expect(canReadWorkspaceRecords('owner')).toBe(true);
});

test('a viewer cannot write records or add comments', () => {
  expect(canWriteWorkspaceRecords('viewer')).toBe(false);
  expect(canCommentOnWorkspace('viewer')).toBe(false);
});

test('an editor can write records and comment, and cannot manage members or transfer ownership', () => {
  expect(canWriteWorkspaceRecords('editor')).toBe(true);
  expect(canCommentOnWorkspace('editor')).toBe(true);
  expect(canManageWorkspaceMembers('editor')).toBe(false);
  expect(canTransferWorkspaceOwnership('editor')).toBe(false);
  expect(canDeleteHousehold('editor')).toBe(false);
});

test('an administrator can manage members and cannot transfer ownership or delete the household', () => {
  expect(canWriteWorkspaceRecords('administrator')).toBe(true);
  expect(canManageWorkspaceMembers('administrator')).toBe(true);
  expect(canTransferWorkspaceOwnership('administrator')).toBe(false);
  expect(canDeleteHousehold('administrator')).toBe(false);
});

test('only the owner can transfer ownership and delete the household', () => {
  expect(canTransferWorkspaceOwnership('owner')).toBe(true);
  expect(canDeleteHousehold('owner')).toBe(true);
  expect(canManageWorkspaceMembers('owner')).toBe(true);
});
