import { and, desc, eq, gt, isNull, lt, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  cloudAccounts,
  cloudAppConfig,
  cloudAuthTokens,
  cloudLedgers,
  cloudOtps,
  cloudSessions,
  cloudStaffInvites,
  customerPortalLinks,
  deliveryNotifications,
  driverAccounts,
  driverDispatchTasks,
  driverSessions,
  type CloudSubscriptionRecord,
  type DriverTaskItemJson,
  type LinkedDeviceRecord,
  type StaffPermissionsJson,
  type StaffSessionMeta,
} from './schema.ts';

export interface StoredCloudAccount {
  id: string;
  firebaseUid?: string;
  fullName: string;
  phone: string;
  phoneDisplay: string;
  email: string;
  passwordHash: string;
  phoneVerified: boolean;
  emailVerified: boolean;
  googleSub?: string;
  googleEmail?: string;
  googleName?: string;
  googlePicture?: string;
  googleLinkedAt?: string;
  createdAt: string;
  expiresAt: string;
  subscriptionStatus?: 'active' | 'cancelled' | 'expired';
  cancelledAt?: string;
  lastRefundAmountIQD?: number;
  lastRefundRef?: string;
  lastRefundMethod?: 'masterkey' | 'cash';
  lastRefundCardLast4?: string;
  subscriptionPlanName?: string;
  subscriptionPriceIQD?: number;
  subscriptionDurationDays?: number;
  subscriptionLastRenewedAt?: string;
  subscriptionHistory?: CloudSubscriptionRecord[];
  devices: LinkedDeviceRecord[];
}

export interface PendingOtpRecord {
  challengeId: string;
  email: string;
  codeHash: string;
  salt: string;
  purpose: 'register' | 'login' | 'verify';
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

export interface SessionRecord {
  tokenHash: string;
  accountId: string;
  staffMeta?: StaffSessionMeta | null;
  expiresAt: number;
}

export interface LedgerSnapshotRecord {
  syncedAt: string;
  state: Record<string, unknown>;
}

function mapAccountRow(row: typeof cloudAccounts.$inferSelect): StoredCloudAccount {
  return {
    id: row.id,
    firebaseUid: row.firebaseUid ?? undefined,
    fullName: row.fullName,
    phone: row.phone,
    phoneDisplay: row.phoneDisplay,
    email: row.email,
    passwordHash: row.passwordHash,
    phoneVerified: row.phoneVerified,
    emailVerified: row.emailVerified,
    googleSub: row.googleSub ?? undefined,
    googleEmail: row.googleEmail ?? undefined,
    googleName: row.googleName ?? undefined,
    googlePicture: row.googlePicture ?? undefined,
    googleLinkedAt: row.googleLinkedAt ?? undefined,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    subscriptionStatus:
      row.subscriptionStatus === 'cancelled' || row.subscriptionStatus === 'expired'
        ? row.subscriptionStatus
        : 'active',
    cancelledAt: row.cancelledAt ?? undefined,
    lastRefundAmountIQD: row.lastRefundAmountIQD ?? undefined,
    lastRefundRef: row.lastRefundRef ?? undefined,
    lastRefundMethod:
      row.lastRefundMethod === 'cash' || row.lastRefundMethod === 'masterkey'
        ? row.lastRefundMethod
        : undefined,
    lastRefundCardLast4: row.lastRefundCardLast4 ?? undefined,
    subscriptionPlanName: row.subscriptionPlanName ?? undefined,
    subscriptionPriceIQD: row.subscriptionPriceIQD ?? undefined,
    subscriptionDurationDays: row.subscriptionDurationDays ?? undefined,
    subscriptionLastRenewedAt: row.subscriptionLastRenewedAt ?? undefined,
    subscriptionHistory: Array.isArray(row.subscriptionHistory) ? row.subscriptionHistory : [],
    devices: Array.isArray(row.devices) ? row.devices : [],
  };
}

export async function getCloudAccountById(id: string): Promise<StoredCloudAccount | null> {
  try {
    const rows = await db
      .select()
      .from(cloudAccounts)
      .where(eq(cloudAccounts.id, id))
      .limit(1);
    return rows[0] ? mapAccountRow(rows[0]) : null;
  } catch (error) {
    console.error('Database getCloudAccountById failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findCloudAccountByEmail(email: string): Promise<StoredCloudAccount | null> {
  try {
    const rows = await db
      .select()
      .from(cloudAccounts)
      .where(eq(cloudAccounts.email, email.trim().toLowerCase()))
      .limit(1);
    return rows[0] ? mapAccountRow(rows[0]) : null;
  } catch (error) {
    console.error('Database findCloudAccountByEmail failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findCloudAccountByIdentifier(
  emailLower: string,
  normalizedPhone: string
): Promise<StoredCloudAccount | null> {
  try {
    const conditions = [eq(cloudAccounts.email, emailLower)];
    if (normalizedPhone) {
      conditions.push(eq(cloudAccounts.phone, normalizedPhone));
    }
    const rows = await db
      .select()
      .from(cloudAccounts)
      .where(conditions.length > 1 ? or(...conditions) : conditions[0])
      .limit(1);
    return rows[0] ? mapAccountRow(rows[0]) : null;
  } catch (error) {
    console.error('Database findCloudAccountByIdentifier failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findCloudAccountByPhone(normalizedPhone: string): Promise<StoredCloudAccount | null> {
  if (!normalizedPhone) return null;
  try {
    const rows = await db
      .select()
      .from(cloudAccounts)
      .where(eq(cloudAccounts.phone, normalizedPhone))
      .limit(1);
    return rows[0] ? mapAccountRow(rows[0]) : null;
  } catch (error) {
    console.error('Database findCloudAccountByPhone failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findCloudAccountByGoogle(
  googleSub: string,
  googleEmail: string
): Promise<StoredCloudAccount | null> {
  try {
    const normalizedEmail = googleEmail.trim().toLowerCase();
    const rows = await db
      .select()
      .from(cloudAccounts)
      .where(
        or(
          eq(cloudAccounts.googleSub, googleSub),
          eq(cloudAccounts.googleEmail, normalizedEmail),
          eq(cloudAccounts.email, normalizedEmail)
        )
      )
      .orderBy(desc(cloudAccounts.updatedAt))
      .limit(1);
    return rows[0] ? mapAccountRow(rows[0]) : null;
  } catch (error) {
    console.error('Database findCloudAccountByGoogle failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findConflictingGoogleAccount(
  excludeAccountId: string,
  googleSub: string,
  googleEmail: string
): Promise<StoredCloudAccount | null> {
  try {
    const normalizedEmail = googleEmail.trim().toLowerCase();
    const rows = await db
      .select()
      .from(cloudAccounts)
      .where(
        or(
          eq(cloudAccounts.googleSub, googleSub),
          eq(cloudAccounts.googleEmail, normalizedEmail),
          eq(cloudAccounts.email, normalizedEmail)
        )
      );
    const conflict = rows.find((r) => r.id !== excludeAccountId);
    return conflict ? mapAccountRow(conflict) : null;
  } catch (error) {
    console.error('Database findConflictingGoogleAccount failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertCloudAccount(account: StoredCloudAccount): Promise<StoredCloudAccount> {
  try {
    const payload = {
      id: account.id,
      firebaseUid: account.firebaseUid ?? null,
      fullName: account.fullName,
      phone: account.phone || '',
      phoneDisplay: account.phoneDisplay || '',
      email: account.email.trim().toLowerCase(),
      passwordHash: account.passwordHash || '',
      phoneVerified: Boolean(account.phoneVerified),
      emailVerified: Boolean(account.emailVerified),
      googleSub: account.googleSub ?? null,
      googleEmail: account.googleEmail ? account.googleEmail.trim().toLowerCase() : null,
      googleName: account.googleName ?? null,
      googlePicture: account.googlePicture ?? null,
      googleLinkedAt: account.googleLinkedAt ?? null,
      createdAt: account.createdAt,
      expiresAt: account.expiresAt,
      subscriptionStatus: account.subscriptionStatus || 'active',
      cancelledAt: account.cancelledAt ?? null,
      lastRefundAmountIQD: account.lastRefundAmountIQD ?? null,
      lastRefundRef: account.lastRefundRef ?? null,
      lastRefundMethod: account.lastRefundMethod ?? null,
      lastRefundCardLast4: account.lastRefundCardLast4 ?? null,
      subscriptionPlanName: account.subscriptionPlanName ?? null,
      subscriptionPriceIQD: account.subscriptionPriceIQD ?? null,
      subscriptionDurationDays: account.subscriptionDurationDays ?? null,
      subscriptionLastRenewedAt: account.subscriptionLastRenewedAt ?? null,
      subscriptionHistory: Array.isArray(account.subscriptionHistory) ? account.subscriptionHistory : [],
      devices: Array.isArray(account.devices) ? account.devices : [],
      updatedAt: new Date(),
    };

    const result = await db
      .insert(cloudAccounts)
      .values(payload)
      .onConflictDoUpdate({
        target: cloudAccounts.id,
        set: payload,
      })
      .returning();

    return mapAccountRow(result[0]);
  } catch (error) {
    console.error('Database upsertCloudAccount failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteCloudAccountById(accountId: string): Promise<void> {
  try {
    await db.delete(cloudAccounts).where(eq(cloudAccounts.id, accountId));
  } catch (error) {
    console.error('Database deleteCloudAccountById failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createSessionRecord(
  tokenHash: string,
  accountId: string,
  expiresAt: number,
  staffMeta: StaffSessionMeta | null = null
): Promise<void> {
  try {
    await db.delete(cloudSessions).where(lt(cloudSessions.expiresAt, Date.now()));
    await db
      .insert(cloudSessions)
      .values({ tokenHash, accountId, expiresAt, staffMeta })
      .onConflictDoUpdate({
        target: cloudSessions.tokenHash,
        set: { accountId, expiresAt, staffMeta },
      });
  } catch (error) {
    console.error('Database createSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getValidSessionRecord(tokenHash: string): Promise<SessionRecord | null> {
  try {
    const now = Date.now();
    const rows = await db
      .select()
      .from(cloudSessions)
      .where(and(eq(cloudSessions.tokenHash, tokenHash), gt(cloudSessions.expiresAt, now)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getValidSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function extendSessionRecord(tokenHash: string, expiresAt: number): Promise<void> {
  try {
    await db
      .update(cloudSessions)
      .set({ expiresAt })
      .where(eq(cloudSessions.tokenHash, tokenHash));
  } catch (error) {
    console.error('Database extendSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteSessionRecord(tokenHash: string): Promise<void> {
  try {
    await db.delete(cloudSessions).where(eq(cloudSessions.tokenHash, tokenHash));
  } catch (error) {
    console.error('Database deleteSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getAccountLedgerSnapshot(
  accountId: string
): Promise<LedgerSnapshotRecord | null> {
  try {
    const rows = await db
      .select()
      .from(cloudLedgers)
      .where(eq(cloudLedgers.accountId, accountId))
      .limit(1);
    if (!rows[0]) return null;
    return {
      syncedAt: rows[0].syncedAt,
      state: rows[0].state,
    };
  } catch (error) {
    console.error('Database getAccountLedgerSnapshot failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveAccountLedgerSnapshot(
  accountId: string,
  syncedAt: string,
  state: Record<string, unknown>
): Promise<void> {
  try {
    await db
      .insert(cloudLedgers)
      .values({ accountId, syncedAt, state })
      .onConflictDoUpdate({
        target: cloudLedgers.accountId,
        set: { syncedAt, state },
      });
  } catch (error) {
    console.error('Database saveAccountLedgerSnapshot failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getValidOtpByEmail(email: string): Promise<PendingOtpRecord | null> {
  try {
    const now = Date.now();
    await db.delete(cloudOtps).where(lt(cloudOtps.expiresAt, now));
    const rows = await db
      .select()
      .from(cloudOtps)
      .where(and(eq(cloudOtps.email, email), gt(cloudOtps.expiresAt, now)))
      .limit(1);
    if (!rows[0]) return null;
    return {
      challengeId: rows[0].challengeId,
      email: rows[0].email,
      codeHash: rows[0].codeHash,
      salt: rows[0].salt,
      purpose:
        rows[0].purpose === 'login' || rows[0].purpose === 'verify' ? rows[0].purpose : 'register',
      expiresAt: rows[0].expiresAt,
      attempts: rows[0].attempts,
      lastSentAt: rows[0].lastSentAt,
    };
  } catch (error) {
    console.error('Database getValidOtpByEmail failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertOtpRecord(record: PendingOtpRecord): Promise<void> {
  try {
    await db
      .insert(cloudOtps)
      .values(record)
      .onConflictDoUpdate({
        target: cloudOtps.email,
        set: record,
      });
  } catch (error) {
    console.error('Database upsertOtpRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteOtpByEmail(email: string): Promise<void> {
  try {
    await db.delete(cloudOtps).where(eq(cloudOtps.email, email));
  } catch (error) {
    console.error('Database deleteOtpByEmail failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createAuthTokenRecord(params: {
  tokenHash: string;
  tokenType: 'email_proof' | 'card_verify' | 'cash_verify';
  email?: string;
  cardLast4?: string;
  cardBrand?: string;
  verifiedAt?: string;
  expiresAt: number;
}): Promise<void> {
  try {
    const now = Date.now();
    await db.delete(cloudAuthTokens).where(lt(cloudAuthTokens.expiresAt, now));
    if (params.tokenType === 'email_proof' && params.email) {
      await db
        .delete(cloudAuthTokens)
        .where(
          and(
            eq(cloudAuthTokens.tokenType, 'email_proof'),
            eq(cloudAuthTokens.email, params.email)
          )
        );
    }
    await db
      .insert(cloudAuthTokens)
      .values({
        tokenHash: params.tokenHash,
        tokenType: params.tokenType,
        email: params.email ?? null,
        cardLast4: params.cardLast4 ?? null,
        cardBrand: params.cardBrand ?? null,
        verifiedAt: params.verifiedAt ?? null,
        expiresAt: params.expiresAt,
      })
      .onConflictDoUpdate({
        target: cloudAuthTokens.tokenHash,
        set: {
          tokenType: params.tokenType,
          email: params.email ?? null,
          cardLast4: params.cardLast4 ?? null,
          cardBrand: params.cardBrand ?? null,
          verifiedAt: params.verifiedAt ?? null,
          expiresAt: params.expiresAt,
        },
      });
  } catch (error) {
    console.error('Database createAuthTokenRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function peekAuthTokenRecord(
  tokenHash: string,
  tokenType: 'email_proof' | 'card_verify' | 'cash_verify',
  email?: string
) {
  try {
    const now = Date.now();
    const conditions = [
      eq(cloudAuthTokens.tokenHash, tokenHash),
      eq(cloudAuthTokens.tokenType, tokenType),
      gt(cloudAuthTokens.expiresAt, now),
    ];
    if (email) {
      conditions.push(eq(cloudAuthTokens.email, email));
    }
    const rows = await db
      .select()
      .from(cloudAuthTokens)
      .where(and(...conditions))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database peekAuthTokenRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function consumeAuthTokenRecord(
  tokenHash: string,
  tokenType: 'email_proof' | 'card_verify' | 'cash_verify',
  email?: string
) {
  try {
    const now = Date.now();
    const conditions = [
      eq(cloudAuthTokens.tokenHash, tokenHash),
      eq(cloudAuthTokens.tokenType, tokenType),
      gt(cloudAuthTokens.expiresAt, now),
    ];
    if (email) {
      conditions.push(eq(cloudAuthTokens.email, email));
    }
    const deleted = await db
      .delete(cloudAuthTokens)
      .where(and(...conditions))
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    console.error('Database consumeAuthTokenRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function readAppConfigValue<T extends Record<string, unknown>>(
  key: string
): Promise<T | null> {
  try {
    const rows = await db
      .select()
      .from(cloudAppConfig)
      .where(eq(cloudAppConfig.key, key))
      .limit(1);
    return rows[0] ? (rows[0].value as T) : null;
  } catch (error) {
    console.error('Database readAppConfigValue failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function writeAppConfigValue(
  key: string,
  value: Record<string, unknown>
): Promise<void> {
  try {
    await db
      .insert(cloudAppConfig)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: cloudAppConfig.key,
        set: { value, updatedAt: new Date() },
      });
  } catch (error) {
    console.error('Database writeAppConfigValue failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findActivePortalLinkByParty(params: {
  accountId: string | null;
  partyId: string;
}) {
  try {
    const conditions = [
      eq(customerPortalLinks.partyId, params.partyId),
      eq(customerPortalLinks.isRevoked, false),
      params.accountId
        ? eq(customerPortalLinks.accountId, params.accountId)
        : isNull(customerPortalLinks.accountId),
    ];
    const rows = await db
      .select()
      .from(customerPortalLinks)
      .where(and(...conditions))
      .orderBy(desc(customerPortalLinks.updatedAt))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database findActivePortalLinkByParty failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertPortalLinkRecord(params: {
  token: string;
  accountId: string | null;
  partyId: string;
  partyName: string;
  fallbackSnapshot: Record<string, unknown> | null;
  createdAt: string;
}) {
  try {
    const result = await db
      .insert(customerPortalLinks)
      .values({
        token: params.token,
        accountId: params.accountId,
        partyId: params.partyId,
        partyName: params.partyName,
        fallbackSnapshot: params.fallbackSnapshot,
        isRevoked: false,
        createdAt: params.createdAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: customerPortalLinks.token,
        set: {
          partyName: params.partyName,
          fallbackSnapshot: params.fallbackSnapshot,
          isRevoked: false,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database upsertPortalLinkRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getPortalLinkByToken(token: string) {
  try {
    const rows = await db
      .select()
      .from(customerPortalLinks)
      .where(and(eq(customerPortalLinks.token, token), eq(customerPortalLinks.isRevoked, false)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getPortalLinkByToken failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function revokePortalLinksForParty(params: {
  accountId: string | null;
  partyId: string;
}) {
  try {
    const conditions = [
      eq(customerPortalLinks.partyId, params.partyId),
      params.accountId
        ? eq(customerPortalLinks.accountId, params.accountId)
        : isNull(customerPortalLinks.accountId),
    ];
    await db
      .update(customerPortalLinks)
      .set({ isRevoked: true, updatedAt: new Date() })
      .where(and(...conditions));
  } catch (error) {
    console.error('Database revokePortalLinksForParty failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createStaffInviteRecord(params: {
  code: string;
  accountId: string;
  sellerId: string;
  sellerName: string;
  roleTitle: string;
  permissions: StaffPermissionsJson;
  createdAt: string;
}) {
  try {
    const result = await db
      .insert(cloudStaffInvites)
      .values({
        code: params.code,
        accountId: params.accountId,
        sellerId: params.sellerId,
        sellerName: params.sellerName,
        roleTitle: params.roleTitle,
        permissions: params.permissions,
        revoked: false,
        createdAt: params.createdAt,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database createStaffInviteRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listStaffInvitesForAccount(accountId: string) {
  try {
    return await db
      .select()
      .from(cloudStaffInvites)
      .where(and(eq(cloudStaffInvites.accountId, accountId), eq(cloudStaffInvites.revoked, false)));
  } catch (error) {
    console.error('Database listStaffInvitesForAccount failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getActiveStaffInviteByCode(code: string) {
  try {
    const rows = await db
      .select()
      .from(cloudStaffInvites)
      .where(and(eq(cloudStaffInvites.code, code), eq(cloudStaffInvites.revoked, false)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getActiveStaffInviteByCode failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function revokeStaffInviteByCode(accountId: string, code: string) {
  try {
    await db
      .update(cloudStaffInvites)
      .set({ revoked: true })
      .where(and(eq(cloudStaffInvites.accountId, accountId), eq(cloudStaffInvites.code, code)));
  } catch (error) {
    console.error('Database revokeStaffInviteByCode failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findDriverTaskByOwnerAndInvoice(ownerKey: string, invoiceId: string) {
  try {
    const rows = await db
      .select()
      .from(driverDispatchTasks)
      .where(
        and(
          eq(driverDispatchTasks.ownerKey, ownerKey),
          eq(driverDispatchTasks.invoiceId, invoiceId)
        )
      )
      .orderBy(desc(driverDispatchTasks.updatedAt))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database findDriverTaskByOwnerAndInvoice failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertDriverTaskRecord(params: {
  token: string;
  driverCode: string;
  ownerKey: string;
  accountId: string | null;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  partyPhone: string;
  cityOrArea: string;
  businessName: string;
  businessPhone: string;
  carrierName: string;
  stutaNumber: string;
  driverPhone: string;
  assignedDriverId?: string | null;
  itemsSummary: DriverTaskItemJson[];
  status: string;
  receiverName: string;
  deliveryNote: string;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}) {
  try {
    const result = await db
      .insert(driverDispatchTasks)
      .values({
        token: params.token,
        driverCode: params.driverCode,
        ownerKey: params.ownerKey,
        accountId: params.accountId,
        invoiceId: params.invoiceId,
        invoiceNumber: params.invoiceNumber,
        partyName: params.partyName,
        partyPhone: params.partyPhone,
        cityOrArea: params.cityOrArea,
        businessName: params.businessName,
        businessPhone: params.businessPhone,
        carrierName: params.carrierName,
        stutaNumber: params.stutaNumber,
        driverPhone: params.driverPhone,
        assignedDriverId: params.assignedDriverId ?? null,
        itemsSummary: params.itemsSummary,
        status: params.status,
        receiverName: params.receiverName,
        deliveryNote: params.deliveryNote,
        dispatchedAt: params.dispatchedAt,
        deliveredAt: params.deliveredAt,
        createdAt: params.createdAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: driverDispatchTasks.token,
        set: {
          partyName: params.partyName,
          partyPhone: params.partyPhone,
          cityOrArea: params.cityOrArea,
          businessName: params.businessName,
          businessPhone: params.businessPhone,
          carrierName: params.carrierName,
          stutaNumber: params.stutaNumber,
          driverPhone: params.driverPhone,
          ...(params.assignedDriverId !== undefined
            ? { assignedDriverId: params.assignedDriverId }
            : {}),
          itemsSummary: params.itemsSummary,
          status: params.status,
          receiverName: params.receiverName,
          deliveryNote: params.deliveryNote,
          dispatchedAt: params.dispatchedAt,
          deliveredAt: params.deliveredAt,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database upsertDriverTaskRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getDriverTaskByToken(token: string) {
  try {
    const rows = await db
      .select()
      .from(driverDispatchTasks)
      .where(eq(driverDispatchTasks.token, token))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getDriverTaskByToken failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getDriverTaskByCode(code: string) {
  try {
    const normalized = code.trim().toUpperCase();
    const rows = await db
      .select()
      .from(driverDispatchTasks)
      .where(eq(driverDispatchTasks.driverCode, normalized))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getDriverTaskByCode failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateDriverTaskDeliveryStatus(params: {
  token: string;
  status: string;
  carrierName?: string;
  stutaNumber?: string;
  receiverName?: string;
  deliveryNote?: string;
  driverProofPhoto?: string | null;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
}) {
  try {
    const result = await db
      .update(driverDispatchTasks)
      .set({
        status: params.status,
        ...(typeof params.carrierName === 'string' && params.carrierName.trim()
          ? { carrierName: params.carrierName.trim() }
          : {}),
        ...(typeof params.stutaNumber === 'string' && params.stutaNumber.trim()
          ? { stutaNumber: params.stutaNumber.trim() }
          : {}),
        ...(typeof params.receiverName === 'string' ? { receiverName: params.receiverName.trim() } : {}),
        ...(typeof params.deliveryNote === 'string' ? { deliveryNote: params.deliveryNote.trim() } : {}),
        ...(params.driverProofPhoto !== undefined ? { driverProofPhoto: params.driverProofPhoto } : {}),
        ...(params.dispatchedAt !== undefined ? { dispatchedAt: params.dispatchedAt } : {}),
        ...(params.deliveredAt !== undefined ? { deliveredAt: params.deliveredAt } : {}),
        updatedAt: new Date(),
      })
      .where(eq(driverDispatchTasks.token, params.token))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Database updateDriverTaskDeliveryStatus failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createDeliveryNotificationRecord(params: {
  id: string;
  ownerKey: string;
  taskToken: string;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  carrierName: string;
  stutaNumber: string;
  receiverName: string;
  deliveryNote: string;
  proofPhoto: string | null;
  eventType: string;
  message: string;
  createdAt: string;
}) {
  try {
    const result = await db
      .insert(deliveryNotifications)
      .values({
        id: params.id,
        ownerKey: params.ownerKey,
        taskToken: params.taskToken,
        invoiceId: params.invoiceId,
        invoiceNumber: params.invoiceNumber,
        partyName: params.partyName,
        carrierName: params.carrierName,
        stutaNumber: params.stutaNumber,
        receiverName: params.receiverName,
        deliveryNote: params.deliveryNote,
        proofPhoto: params.proofPhoto,
        eventType: params.eventType,
        message: params.message,
        isRead: false,
        createdAt: params.createdAt,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database createDeliveryNotificationRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listDeliveryNotificationsForOwner(ownerKey: string, limitCount = 50) {
  try {
    return await db
      .select()
      .from(deliveryNotifications)
      .where(eq(deliveryNotifications.ownerKey, ownerKey))
      .orderBy(desc(deliveryNotifications.createdAt))
      .limit(limitCount);
  } catch (error) {
    console.error('Database listDeliveryNotificationsForOwner failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function markDeliveryNotificationsRead(ownerKey: string, notificationId?: string) {
  try {
    const conditions = [eq(deliveryNotifications.ownerKey, ownerKey)];
    if (notificationId) {
      conditions.push(eq(deliveryNotifications.id, notificationId));
    }
    await db
      .update(deliveryNotifications)
      .set({ isRead: true })
      .where(and(...conditions));
  } catch (error) {
    console.error('Database markDeliveryNotificationsRead failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type StoredDriverAccount = typeof driverAccounts.$inferSelect;

export async function listDriverAccountsForOwner(ownerKey: string): Promise<StoredDriverAccount[]> {
  try {
    return await db
      .select()
      .from(driverAccounts)
      .where(eq(driverAccounts.ownerKey, ownerKey))
      .orderBy(desc(driverAccounts.createdAt));
  } catch (error) {
    console.error('Database listDriverAccountsForOwner failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getDriverAccountById(driverId: string): Promise<StoredDriverAccount | null> {
  try {
    const rows = await db
      .select()
      .from(driverAccounts)
      .where(eq(driverAccounts.id, driverId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getDriverAccountById failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findDriverAccountsByPhone(normalizedPhone: string): Promise<StoredDriverAccount[]> {
  if (!normalizedPhone) return [];
  try {
    return await db
      .select()
      .from(driverAccounts)
      .where(eq(driverAccounts.phone, normalizedPhone))
      .orderBy(desc(driverAccounts.updatedAt));
  } catch (error) {
    console.error('Database findDriverAccountsByPhone failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findDriverAccountByOwnerAndPhone(
  ownerKey: string,
  normalizedPhone: string
): Promise<StoredDriverAccount | null> {
  if (!normalizedPhone) return null;
  try {
    const rows = await db
      .select()
      .from(driverAccounts)
      .where(and(eq(driverAccounts.ownerKey, ownerKey), eq(driverAccounts.phone, normalizedPhone)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database findDriverAccountByOwnerAndPhone failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertDriverAccountRecord(params: {
  id: string;
  ownerKey: string;
  accountId: string | null;
  fullName: string;
  phone: string;
  phoneDisplay: string;
  passwordHash: string;
  vehicleType: string;
  stutaNumber: string;
  nationalId: string;
  residenceCardNumber: string;
  licenseNumber: string;
  address: string;
  emergencyPhone: string;
  notes: string;
  birthDate?: string;
  workLocation?: string;
  photoDataUrl?: string;
  workIdNumber?: string;
  workIdIssuedAt?: string | null;
  workIdExpiresAt?: string | null;
  workIdFeeIQD?: number;
  workIdCompanyTitle?: string;
  ownerVerifiedInfo: boolean;
  isApprovedByOwner: boolean;
  status: string;
  registeredBy: string;
  approvedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}): Promise<StoredDriverAccount> {
  try {
    const birthDateVal = params.birthDate ?? '';
    const workLocationVal = params.workLocation ?? '';
    const photoDataUrlVal = params.photoDataUrl ?? '';
    const workIdNumberVal = params.workIdNumber ?? '';
    const workIdIssuedAtVal = params.workIdIssuedAt ?? null;
    const workIdExpiresAtVal = params.workIdExpiresAt ?? null;
    const workIdFeeIQDVal = typeof params.workIdFeeIQD === 'number' ? params.workIdFeeIQD : 15000;
    const workIdCompanyTitleVal = params.workIdCompanyTitle || 'هوية عمل شركة الفريداوي';

    const result = await db
      .insert(driverAccounts)
      .values({
        id: params.id,
        ownerKey: params.ownerKey,
        accountId: params.accountId,
        fullName: params.fullName,
        phone: params.phone,
        phoneDisplay: params.phoneDisplay,
        passwordHash: params.passwordHash,
        vehicleType: params.vehicleType,
        stutaNumber: params.stutaNumber,
        nationalId: params.nationalId,
        residenceCardNumber: params.residenceCardNumber,
        licenseNumber: params.licenseNumber,
        address: params.address,
        emergencyPhone: params.emergencyPhone,
        notes: params.notes,
        birthDate: birthDateVal,
        workLocation: workLocationVal,
        photoDataUrl: photoDataUrlVal,
        workIdNumber: workIdNumberVal,
        workIdIssuedAt: workIdIssuedAtVal,
        workIdExpiresAt: workIdExpiresAtVal,
        workIdFeeIQD: workIdFeeIQDVal,
        workIdCompanyTitle: workIdCompanyTitleVal,
        ownerVerifiedInfo: params.ownerVerifiedInfo,
        isApprovedByOwner: params.isApprovedByOwner,
        status: params.status,
        registeredBy: params.registeredBy,
        approvedAt: params.approvedAt,
        lastLoginAt: params.lastLoginAt,
        createdAt: params.createdAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: driverAccounts.id,
        set: {
          ownerKey: params.ownerKey,
          accountId: params.accountId,
          fullName: params.fullName,
          phone: params.phone,
          phoneDisplay: params.phoneDisplay,
          passwordHash: params.passwordHash,
          vehicleType: params.vehicleType,
          stutaNumber: params.stutaNumber,
          nationalId: params.nationalId,
          residenceCardNumber: params.residenceCardNumber,
          licenseNumber: params.licenseNumber,
          address: params.address,
          emergencyPhone: params.emergencyPhone,
          notes: params.notes,
          birthDate: birthDateVal,
          workLocation: workLocationVal,
          photoDataUrl: photoDataUrlVal,
          workIdNumber: workIdNumberVal,
          workIdIssuedAt: workIdIssuedAtVal,
          workIdExpiresAt: workIdExpiresAtVal,
          workIdFeeIQD: workIdFeeIQDVal,
          workIdCompanyTitle: workIdCompanyTitleVal,
          ownerVerifiedInfo: params.ownerVerifiedInfo,
          isApprovedByOwner: params.isApprovedByOwner,
          status: params.status,
          approvedAt: params.approvedAt,
          lastLoginAt: params.lastLoginAt,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database upsertDriverAccountRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteDriverAccountByOwner(ownerKey: string, driverId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(driverAccounts)
      .where(and(eq(driverAccounts.id, driverId), eq(driverAccounts.ownerKey, ownerKey)))
      .returning({ id: driverAccounts.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database deleteDriverAccountByOwner failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createDriverSessionRecord(
  tokenHash: string,
  driverId: string,
  expiresAt: number
): Promise<void> {
  try {
    await db.delete(driverSessions).where(lt(driverSessions.expiresAt, Date.now()));
    await db
      .insert(driverSessions)
      .values({ tokenHash, driverId, expiresAt })
      .onConflictDoUpdate({
        target: driverSessions.tokenHash,
        set: { driverId, expiresAt },
      });
  } catch (error) {
    console.error('Database createDriverSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getValidDriverSessionRecord(tokenHash: string) {
  try {
    const rows = await db
      .select()
      .from(driverSessions)
      .where(and(eq(driverSessions.tokenHash, tokenHash), gt(driverSessions.expiresAt, Date.now())))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getValidDriverSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function extendDriverSessionRecord(tokenHash: string, expiresAt: number): Promise<void> {
  try {
    await db
      .update(driverSessions)
      .set({ expiresAt })
      .where(eq(driverSessions.tokenHash, tokenHash));
  } catch (error) {
    console.error('Database extendDriverSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteDriverSessionRecord(tokenHash: string): Promise<void> {
  try {
    await db.delete(driverSessions).where(eq(driverSessions.tokenHash, tokenHash));
  } catch (error) {
    console.error('Database deleteDriverSessionRecord failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listDriverTasksForOwner(ownerKey: string, limitCount = 80) {
  try {
    return await db
      .select()
      .from(driverDispatchTasks)
      .where(eq(driverDispatchTasks.ownerKey, ownerKey))
      .orderBy(desc(driverDispatchTasks.updatedAt))
      .limit(limitCount);
  } catch (error) {
    console.error('Database listDriverTasksForOwner failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}



