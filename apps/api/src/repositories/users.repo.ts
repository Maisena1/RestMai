import { and, asc, eq } from 'drizzle-orm';
import type { AuthUser, StaffMember, UserSummary } from '@restmai/shared';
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
