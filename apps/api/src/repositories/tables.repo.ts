import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  createId,
  type AreaInput,
  type AreaUpdate,
  type AreaWithTables,
  type TableInput,
  type TableUpdate,
  type TableWithOrder,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { areas, orders, tables } from '../db/schema';
import { HttpError, isUniqueConstraintError } from '../lib/errors';
import { listAreasWithTables } from './orders.repo';

const now = (): string => new Date().toISOString();

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function areaNotFound(): HttpError {
  return new HttpError(404, 'AREA_NOT_FOUND', 'El área no existe');
}

function tableNotFound(): HttpError {
  return new HttpError(404, 'TABLE_NOT_FOUND', 'La mesa no existe');
}

function invalidArea(): HttpError {
  return new HttpError(400, 'INVALID_AREA', 'El área indicada no existe en este local');
}

function getAreaRow(db: AppDatabase, tenantId: string, areaId: string) {
  const row = db
    .select()
    .from(areas)
    .where(and(eq(areas.id, areaId), eq(areas.tenantId, tenantId)))
    .get();
  if (!row) throw invalidArea();
  return row;
}

function getAreaDto(db: AppDatabase, tenantId: string, areaId: string): AreaWithTables {
  const area = listAreasWithTables(db, tenantId).find((item) => item.id === areaId);
  if (!area) throw areaNotFound();
  return area;
}

function findTableDto(db: AppDatabase, tenantId: string, tableId: string): TableWithOrder {
  for (const area of listAreasWithTables(db, tenantId)) {
    const found = area.tables.find((table) => table.id === tableId);
    if (found) return found;
  }
  throw tableNotFound();
}

function assertAreaNameFree(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  name: string,
  exceptId?: string,
): void {
  const rows = db
    .select({ id: areas.id, name: areas.name })
    .from(areas)
    .where(and(eq(areas.tenantId, tenantId), eq(areas.locationId, locationId)))
    .all();
  const wanted = normalizeName(name);
  const clash = rows.find((row) => row.id !== exceptId && normalizeName(row.name) === wanted);
  if (clash) {
    throw new HttpError(409, 'AREA_NAME_TAKEN', `Ya hay un área llamada "${name}" en el local`);
  }
}

function assertTableNameFree(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  name: string,
  exceptId?: string,
): void {
  const rows = db
    .select({ id: tables.id, name: tables.name })
    .from(tables)
    .where(
      and(
        eq(tables.tenantId, tenantId),
        eq(tables.locationId, locationId),
        isNull(tables.archivedAt),
      ),
    )
    .all();
  const wanted = normalizeName(name);
  const clash = rows.find((row) => row.id !== exceptId && normalizeName(row.name) === wanted);
  if (clash) {
    throw new HttpError(409, 'TABLE_NAME_TAKEN', `Ya hay una mesa llamada "${name}" en el local`);
  }
}

/* ------------------------------------------------------------------ */
/* Áreas                                                               */
/* ------------------------------------------------------------------ */

export function createArea(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  input: AreaInput,
): AreaWithTables {
  assertAreaNameFree(db, tenantId, locationId, input.name);
  const id = createId();
  try {
    db.insert(areas)
      .values({
        id,
        tenantId,
        locationId,
        name: input.name,
        sortOrder: input.sortOrder,
      })
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new HttpError(409, 'AREA_NAME_TAKEN', `Ya hay un área llamada "${input.name}"`);
    }
    throw error;
  }
  return getAreaDto(db, tenantId, id);
}

export function updateArea(
  db: AppDatabase,
  tenantId: string,
  id: string,
  input: AreaUpdate,
): AreaWithTables {
  const existing = db
    .select()
    .from(areas)
    .where(and(eq(areas.id, id), eq(areas.tenantId, tenantId)))
    .get();
  if (!existing) throw areaNotFound();

  if (input.name !== undefined) {
    assertAreaNameFree(db, tenantId, existing.locationId, input.name, id);
  }

  db.update(areas)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    })
    .where(and(eq(areas.id, id), eq(areas.tenantId, tenantId)))
    .run();

  return getAreaDto(db, tenantId, id);
}

export function deleteArea(db: AppDatabase, tenantId: string, id: string): void {
  const existing = db
    .select({ id: areas.id })
    .from(areas)
    .where(and(eq(areas.id, id), eq(areas.tenantId, tenantId)))
    .get();
  if (!existing) throw areaNotFound();

  const [row] = db
    .select({ value: sql<number>`count(*)` })
    .from(tables)
    .where(and(eq(tables.tenantId, tenantId), eq(tables.areaId, id)))
    .all();
  if (Number(row?.value ?? 0) > 0) {
    throw new HttpError(
      409,
      'AREA_NOT_EMPTY',
      'El área tiene mesas cargadas. Movelas o eliminá las mesas antes de borrar el área.',
    );
  }

  db.delete(areas)
    .where(and(eq(areas.id, id), eq(areas.tenantId, tenantId)))
    .run();
}

/* ------------------------------------------------------------------ */
/* Mesas                                                               */
/* ------------------------------------------------------------------ */

export function createTable(db: AppDatabase, tenantId: string, input: TableInput): TableWithOrder {
  const area = getAreaRow(db, tenantId, input.areaId);
  assertTableNameFree(db, tenantId, area.locationId, input.name);

  const id = createId();
  try {
    db.insert(tables)
      .values({
        id,
        tenantId,
        locationId: area.locationId,
        areaId: area.id,
        name: input.name,
        seats: input.seats,
        status: 'free',
      })
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new HttpError(409, 'TABLE_NAME_TAKEN', `Ya hay una mesa llamada "${input.name}"`);
    }
    throw error;
  }

  return findTableDto(db, tenantId, id);
}

export function updateTable(
  db: AppDatabase,
  tenantId: string,
  id: string,
  input: TableUpdate,
): TableWithOrder {
  const existing = db
    .select()
    .from(tables)
    .where(and(eq(tables.id, id), eq(tables.tenantId, tenantId), isNull(tables.archivedAt)))
    .get();
  if (!existing) throw tableNotFound();

  let locationId = existing.locationId;
  let areaId = existing.areaId;

  if (input.areaId !== undefined && input.areaId !== existing.areaId) {
    const area = getAreaRow(db, tenantId, input.areaId);
    if (area.locationId !== existing.locationId) {
      throw new HttpError(400, 'INVALID_AREA', 'El área pertenece a otro local');
    }
    areaId = area.id;
    locationId = area.locationId;
  }

  if (input.name !== undefined) {
    assertTableNameFree(db, tenantId, locationId, input.name, id);
  }

  try {
    db.update(tables)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.seats !== undefined ? { seats: input.seats } : {}),
        ...(input.areaId !== undefined ? { areaId } : {}),
        updatedAt: now(),
      })
      .where(and(eq(tables.id, id), eq(tables.tenantId, tenantId)))
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new HttpError(409, 'TABLE_NAME_TAKEN', 'Ya hay una mesa con ese nombre en el local');
    }
    throw error;
  }

  return findTableDto(db, tenantId, id);
}

export function archiveTable(db: AppDatabase, tenantId: string, id: string): void {
  const existing = db
    .select({ id: tables.id })
    .from(tables)
    .where(and(eq(tables.id, id), eq(tables.tenantId, tenantId), isNull(tables.archivedAt)))
    .get();
  if (!existing) throw tableNotFound();

  const openOrder = db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.tableId, id), eq(orders.status, 'open')))
    .get();
  if (openOrder) {
    throw new HttpError(
      409,
      'TABLE_OCCUPIED',
      'La mesa tiene un pedido abierto. Cobralo o liberá la mesa antes de eliminarla.',
    );
  }

  const timestamp = now();
  db.update(tables)
    .set({ archivedAt: timestamp, status: 'free', updatedAt: timestamp })
    .where(and(eq(tables.id, id), eq(tables.tenantId, tenantId)))
    .run();
}
