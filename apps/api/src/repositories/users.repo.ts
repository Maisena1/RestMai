import { and, asc, eq, inArray } from 'drizzle-orm';
import type {
  AuthUser,
  CreateStaffInput,
  StaffMember,
  UpdateStaffInput,
  UserSummary,
} from '@restmai/shared';
import { createId } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { tenants, users } from '../db/schema';
import { hashPin } from '../auth/pin';
import { HttpError } from '../lib/errors';

export function getTenantBySlug(db: AppDatabase, slug: string) {
  return db.select().from(tenants).where(eq(tenants.slug, slug)).get() ?? null;
}

export function listStaff(db: AppDatabase, tenantId: string): StaffMember[] {
  return db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.active, true)))
    .orderBy(asc(users.name))
    .all();
}

export function findUserById(db: AppDatabase, id: string) {
  return db.select().from(users).where(eq(users.id, id)).get() ?? null;
}

export function touchLastLogin(db: AppDatabase, id: string, at: string): void {
  db.update(users).set({ lastLoginAt: at }).where(eq(users.id, id)).run();
}

export function toAuthUser(user: typeof users.$inferSelect): AuthUser {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
    locationId: user.locationId,
  };
}

/* ------------------------------------------------------------------ */
/* Administración de usuarios (rol programador)                       */
/* ------------------------------------------------------------------ */

function toUserSummary(user: typeof users.$inferSelect): UserSummary {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    active: user.active,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export function listUsers(db: AppDatabase, tenantId: string): UserSummary[] {
  return db
    .select()
    .from(users)
    .where(eq(users.tenantId, tenantId))
    .orderBy(asc(users.name))
    .all()
    .map(toUserSummary);
}

/** Cambia el PIN de un usuario. El PIN en claro no se persiste. */
export function resetUserPin(
  db: AppDatabase,
  tenantId: string,
  userId: string,
  pin: string,
): UserSummary {
  const user = db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)))
    .get();
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'El usuario no existe');

  const { hash, salt } = hashPin(pin);
  db.update(users)
    .set({
      pinHash: hash,
      pinSalt: salt,
      pinLength: pin.length,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(users.id, userId))
    .run();

  return toUserSummary(db.select().from(users).where(eq(users.id, userId)).get()!);
}

/* ------------------------------------------------------------------ */
/* Personal del local (dueno/encargado)                               */
/* ------------------------------------------------------------------ */

const STAFF_ROLES = ['waiter', 'kitchen', 'cashier'] as const;

function requireStaffMember(db: AppDatabase, tenantId: string, userId: string) {
  const user = db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)))
    .get();
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'El usuario no existe');
  if (!STAFF_ROLES.includes(user.role as (typeof STAFF_ROLES)[number])) {
    throw new HttpError(
      403,
      'NOT_STAFF',
      'Ese usuario no es personal del local: se administra desde el rol programador',
    );
  }
  return user;
}

function slugifyUsername(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return base || 'personal';
}

function uniqueUsername(db: AppDatabase, tenantId: string, name: string): string {
  const base = slugifyUsername(name);
  let candidate = base;
  let suffix = 2;
  while (
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), eq(users.username, candidate)))
      .get()
  ) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export function listStaffMembers(db: AppDatabase, tenantId: string): UserSummary[] {
  return db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), inArray(users.role, [...STAFF_ROLES])))
    .orderBy(asc(users.name))
    .all()
    .map(toUserSummary);
}

export function createStaffMember(
  db: AppDatabase,
  tenantId: string,
  locationId: string | null,
  input: CreateStaffInput,
): UserSummary {
  const id = createId();
  const { hash, salt } = hashPin(input.pin);
  db.insert(users)
    .values({
      id,
      tenantId,
      locationId,
      name: input.name,
      username: uniqueUsername(db, tenantId, input.name),
      role: input.role,
      pinHash: hash,
      pinSalt: salt,
      pinLength: input.pin.length,
    })
    .run();
  return toUserSummary(db.select().from(users).where(eq(users.id, id)).get()!);
}

export function resetStaffPin(
  db: AppDatabase,
  tenantId: string,
  userId: string,
  pin: string,
): UserSummary {
  const user = requireStaffMember(db, tenantId, userId);
  const { hash, salt } = hashPin(pin);
  db.update(users)
    .set({
      pinHash: hash,
      pinSalt: salt,
      pinLength: pin.length,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(users.id, user.id))
    .run();
  return toUserSummary(db.select().from(users).where(eq(users.id, user.id)).get()!);
}

export function updateStaffMember(
  db: AppDatabase,
  tenantId: string,
  userId: string,
  input: UpdateStaffInput,
): UserSummary {
  const user = requireStaffMember(db, tenantId, userId);
  db.update(users)
    .set({ active: input.active, updatedAt: new Date().toISOString() })
    .where(eq(users.id, user.id))
    .run();
  return toUserSummary(db.select().from(users).where(eq(users.id, user.id)).get()!);
}
