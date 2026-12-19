export interface DirtyDozenScenario {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SCENARIOS: DirtyDozenScenario[] = [
  { id: 1, name: 'Unauthenticated access', path: '/users/u1', operation: 'get', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email write', path: '/users/u1', operation: 'create', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-user profile read', path: '/users/u1', operation: 'get', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 4, name: 'Collection PII list scrape', path: '/users', operation: 'list', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 5, name: 'UID spoofing on create', path: '/users/u1', operation: 'create', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow privilege field injection', path: '/users/u1', operation: 'create', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 7, name: 'Client timestamp forgery', path: '/users/u1', operation: 'create', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 8, name: 'Immutable createdAt mutation', path: '/users/u1', operation: 'update', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized displayName value poisoning', path: '/users/u1', operation: 'update', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 10, name: 'Oversized backup document ID poisoning', path: '/users/u1/backups/oversized_id', operation: 'create', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 11, name: 'Orphaned backup without parent user', path: '/users/u1/backups/primary', operation: 'create', expectedOutcome: 'PERMISSION_DENIED' },
  { id: 12, name: 'Cross-user backup query', path: '/users/u1/backups', operation: 'list', expectedOutcome: 'PERMISSION_DENIED' },
];
