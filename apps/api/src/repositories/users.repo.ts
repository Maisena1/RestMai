import { and, asc, eq } from 'drizzle-orm';
import type { AuthUser, StaffMember } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { tenants, users } from '../db/schema';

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
