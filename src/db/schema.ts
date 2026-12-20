import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface LinkedDeviceRecord {
  id: string;
  name: string;
  platform: string;
  addedAt: string;
}

export interface CloudSubscriptionRecord {
  id: string;
  planName: string;
  amountIQD: number;
  durationDays: number;
  activatedAt: string;
  expiresAt: string;
  type?: 'activation' | 'renewal' | 'cancellation_refund';
  paymentMethod?: 'masterkey' | 'cash';
  paymentRef?: string;
  cardLast4?: string;
  cardBrand?: string;
  cardVerified?: boolean;
  recordedAsExpense?: boolean;
  refundAmountIQD?: number;
  refundStatus?: 'refunded' | 'pending_manual' | 'none';
  refundRef?: string;
  refundMethod?: 'masterkey' | 'cash';
  cancelledAt?: string;
  cancelReason?: string;
}

export interface StaffPermissionsJson {
  canCreateInvoice: boolean;
  canApplyDiscount: boolean;
  canProcessReturn: boolean;
  canManageInventory: boolean;
  canViewReports: boolean;
  canManageSettings: boolean;
}

export interface StaffSessionMeta {
  sellerId: string;
  sellerName: string;
  roleTitle: string;
  permissions: StaffPermissionsJson;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const cloudAccounts = pgTable('cloud_accounts', {
  id: text('id').primaryKey(),
  firebaseUid: text('firebase_uid'),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull().default(''),
  phoneDisplay: text('phone_display').notNull().default(''),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull().default(''),
  phoneVerified: boolean('phone_verified').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(false),
  googleSub: text('google_sub'),
  googleEmail: text('google_email'),
  googleName: text('google_name'),
  googlePicture: text('google_picture'),
  googleLinkedAt: text('google_linked_at'),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  subscriptionStatus: text('subscription_status').notNull().default('active'),
  cancelledAt: text('cancelled_at'),
  lastRefundAmountIQD: integer('last_refund_amount_iqd'),
  lastRefundRef: text('last_refund_ref'),
  lastRefundMethod: text('last_refund_method'),
  lastRefundCardLast4: text('last_refund_card_last4'),
  subscriptionPlanName: text('subscription_plan_name'),
  subscriptionPriceIQD: integer('subscription_price_iqd'),
  subscriptionDurationDays: integer('subscription_duration_days'),
  subscriptionLastRenewedAt: text('subscription_last_renewed_at'),
  subscriptionHistory: jsonb('subscription_history')
    .$type<CloudSubscriptionRecord[]>()
    .notNull()
    .default([]),
  devices: jsonb('devices').$type<LinkedDeviceRecord[]>().notNull().default([]),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const cloudSessions = pgTable('cloud_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  accountId: text('account_id')
    .references(() => cloudAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  staffMeta: jsonb('staff_meta').$type<StaffSessionMeta | null>(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
});

export const cloudLedgers = pgTable('cloud_ledgers', {
  accountId: text('account_id')
    .primaryKey()
    .references(() => cloudAccounts.id, { onDelete: 'cascade' }),
  syncedAt: text('synced_at').notNull(),
  state: jsonb('state').$type<Record<string, unknown>>().notNull(),
});

export const cloudOtps = pgTable('cloud_otps', {
  email: text('email').primaryKey(),
  challengeId: text('challenge_id').notNull(),
  codeHash: text('code_hash').notNull(),
  salt: text('salt').notNull(),
  purpose: text('purpose').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  lastSentAt: bigint('last_sent_at', { mode: 'number' }).notNull(),
});

export const cloudAuthTokens = pgTable('cloud_auth_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  tokenType: text('token_type').notNull(),
  email: text('email'),
  cardLast4: text('card_last4'),
  cardBrand: text('card_brand'),
  verifiedAt: text('verified_at'),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
});

export const cloudAppConfig = pgTable('cloud_app_config', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const customerPortalLinks = pgTable('customer_portal_links', {
  token: text('token').primaryKey(),
  accountId: text('account_id').references(() => cloudAccounts.id, { onDelete: 'cascade' }),
  partyId: text('party_id').notNull(),
  partyName: text('party_name').notNull(),
  fallbackSnapshot: jsonb('fallback_snapshot').$type<Record<string, unknown> | null>(),
  isRevoked: boolean('is_revoked').notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const cloudStaffInvites = pgTable('cloud_staff_invites', {
  code: text('code').primaryKey(),
  accountId: text('account_id')
    .references(() => cloudAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  sellerId: text('seller_id').notNull(),
  sellerName: text('seller_name').notNull(),
  roleTitle: text('role_title').notNull(),
  permissions: jsonb('permissions').$type<StaffPermissionsJson>().notNull(),
  revoked: boolean('revoked').notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const cloudAccountsRelations = relations(cloudAccounts, ({ many, one }) => ({
  sessions: many(cloudSessions),
  staffInvites: many(cloudStaffInvites),
  portalLinks: many(customerPortalLinks),
  ledger: one(cloudLedgers, {
    fields: [cloudAccounts.id],
    references: [cloudLedgers.accountId],
  }),
}));

export const cloudSessionsRelations = relations(cloudSessions, ({ one }) => ({
  account: one(cloudAccounts, {
    fields: [cloudSessions.accountId],
    references: [cloudAccounts.id],
  }),
}));

export const cloudLedgersRelations = relations(cloudLedgers, ({ one }) => ({
  account: one(cloudAccounts, {
    fields: [cloudLedgers.accountId],
    references: [cloudAccounts.id],
  }),
}));

export const cloudStaffInvitesRelations = relations(cloudStaffInvites, ({ one }) => ({
  account: one(cloudAccounts, {
    fields: [cloudStaffInvites.accountId],
    references: [cloudAccounts.id],
  }),
}));

export const customerPortalLinksRelations = relations(customerPortalLinks, ({ one }) => ({
  account: one(cloudAccounts, {
    fields: [customerPortalLinks.accountId],
    references: [cloudAccounts.id],
  }),
}));

export interface DriverTaskItemJson {
  productName: string;
  quantity: number;
  spec?: string;
  note?: string;
}

export const driverDispatchTasks = pgTable('driver_dispatch_tasks', {
  token: text('token').primaryKey(),
  driverCode: text('driver_code').notNull().unique(),
  ownerKey: text('owner_key').notNull(),
  accountId: text('account_id').references(() => cloudAccounts.id, { onDelete: 'set null' }),
  invoiceId: text('invoice_id').notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  partyName: text('party_name').notNull(),
  partyPhone: text('party_phone').notNull().default(''),
  cityOrArea: text('city_or_area').notNull().default(''),
  businessName: text('business_name').notNull(),
  businessPhone: text('business_phone').notNull().default(''),
  carrierName: text('carrier_name').notNull().default(''),
  stutaNumber: text('stuta_number').notNull().default(''),
  driverPhone: text('driver_phone').notNull().default(''),
  assignedDriverId: text('assigned_driver_id'),
  itemsSummary: jsonb('items_summary')
    .$type<DriverTaskItemJson[]>()
    .notNull()
    .default([]),
  status: text('status').notNull().default('pending_load'),
  receiverName: text('receiver_name').notNull().default(''),
  deliveryNote: text('delivery_note').notNull().default(''),
  driverProofPhoto: text('driver_proof_photo'),
  dispatchedAt: text('dispatched_at'),
  deliveredAt: text('delivered_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const deliveryNotifications = pgTable('delivery_notifications', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  taskToken: text('task_token').notNull(),
  invoiceId: text('invoice_id').notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  partyName: text('party_name').notNull(),
  carrierName: text('carrier_name').notNull().default(''),
  stutaNumber: text('stuta_number').notNull().default(''),
  receiverName: text('receiver_name').notNull().default(''),
  deliveryNote: text('delivery_note').notNull().default(''),
  proofPhoto: text('proof_photo'),
  eventType: text('event_type').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const driverAccounts = pgTable('driver_accounts', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  accountId: text('account_id').references(() => cloudAccounts.id, { onDelete: 'set null' }),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  phoneDisplay: text('phone_display').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  vehicleType: text('vehicle_type').notNull().default('ستوتة'),
  stutaNumber: text('stuta_number').notNull().default(''),
  nationalId: text('national_id').notNull().default(''),
  residenceCardNumber: text('residence_card_number').notNull().default(''),
  licenseNumber: text('license_number').notNull().default(''),
  address: text('address').notNull().default(''),
  emergencyPhone: text('emergency_phone').notNull().default(''),
  notes: text('notes').notNull().default(''),
  birthDate: text('birth_date').notNull().default(''),
  workLocation: text('work_location').notNull().default(''),
  photoDataUrl: text('photo_data_url').notNull().default(''),
  workIdNumber: text('work_id_number').notNull().default(''),
  workIdIssuedAt: text('work_id_issued_at'),
  workIdExpiresAt: text('work_id_expires_at'),
  workIdFeeIQD: integer('work_id_fee_iqd').notNull().default(15000),
  workIdCompanyTitle: text('work_id_company_title').notNull().default('هوية عمل شركة الفريداوي'),
  ownerVerifiedInfo: boolean('owner_verified_info').notNull().default(false),
  isApprovedByOwner: boolean('is_approved_by_owner').notNull().default(false),
  status: text('status').notNull().default('pending_approval'),
  registeredBy: text('registered_by').notNull().default('owner'),
  approvedAt: text('approved_at'),
  lastLoginAt: text('last_login_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const driverSessions = pgTable('driver_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  driverId: text('driver_id')
    .references(() => driverAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
});

export const driverAccountsRelations = relations(driverAccounts, ({ many }) => ({
  sessions: many(driverSessions),
}));

export const driverSessionsRelations = relations(driverSessions, ({ one }) => ({
  driver: one(driverAccounts, {
    fields: [driverSessions.driverId],
    references: [driverAccounts.id],
  }),
}));


