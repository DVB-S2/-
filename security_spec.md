# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Identity Isolation (`users/{userId}`)**: A user profile document can only be read or modified by the authenticated verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), with `uid == userId`, `createdAt == request.time` (immutable on update), and `updatedAt == request.time`. Blanket `list` queries on `/users` are strictly forbidden to prevent PII leaks.
2. **Master Gate & Relational Integrity (`users/{userId}/backups/{backupId}`)**: Backup metadata documents require an existing parent `/users/{userId}` document, a hardened document ID (`^[a-zA-Z0-9_\-]+$`, max 128 chars), strict `ownerId == userId` immutability, verified email auth, and strict numeric/string bounds matching `firebase-blueprint.json`.

## 2. "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Unauthenticated read/write** on `/users/u1`: `request.auth == null`.
2. **Unverified email write** on `/users/u1`: `request.auth.token.email_verified == false`.
3. **Cross-user PII read (`get`)**: User `u2` reads `/users/u1`.
4. **Collection PII scraping (`list`)**: Authenticated user lists `/users`.
5. **Identity spoofing on create**: User `u1` creates `/users/u1` with `{ uid: "u2", ... }`.
6. **Shadow field injection on create**: User `u1` creates `/users/u1` with `{ ..., role: "admin" }`.
7. **Timestamp forgery on create**: User `u1` sets `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
8. **Immutable field mutation on update**: User `u1` changes `uid` or `createdAt` on `/users/u1`.
9. **Value poisoning (1MB string)**: User `u1` sets `displayName` > 120 chars or `email` > 254 chars.
10. **ID poisoning**: User `u1` writes to `/users/u1/backups/${'x'.repeat(300)}`.
11. **Orphaned child without parent user doc**: User `u1` creates `/users/u1/backups/primary` before `/users/u1` exists.
12. **Cross-owner backup list/write**: User `u2` lists or writes `/users/u1/backups`.
