import { createId } from '@restmai/shared';
import { hashPin } from '../auth/pin';
import { HttpError } from '../lib/errors';
import type { AppDatabase } from './client';
import { areas, locations, tables, tenants, users } from './schema';

/**
 * Instalación inicial de un local real: crea el tenant, el local, el dueño,
 * opcionalmente un mozo y las mesas del salón. No carga datos demo.
 */
export interface FirstRunInput {
  restaurantName: string;
  ownerName: string;
  ownerPin: string;
  waiterName?: string | null;
  waiterPin?: string | null;
  tableCount?: number;
}

export interface FirstRunResult {
  tenantId: string;
  tenantSlug: string;
  locationId: string;
  ownerId: string;
  waiterId: string | null;
  tableCount: number;
}

const PIN_PATTERN = /^\d{4}$/;

export function slugify(value: string): string {
  const base = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'local';
}

export function hasInstalledData(db: AppDatabase): boolean {
  return Boolean(db.select({ id: tenants.id }).from(tenants).limit(1).get());
}

export function initializeFirstLocation(db: AppDatabase, input: FirstRunInput): FirstRunResult {
  if (hasInstalledData(db)) {
    throw new HttpError(
      409,
      'ALREADY_INITIALIZED',
      'Ya hay datos instalados. Usá esta base o hacé un backup y empezá de cero.',
    );
  }
  if (!PIN_PATTERN.test(input.ownerPin)) {
    throw new HttpError(400, 'INVALID_PIN', 'El PIN del dueño debe tener 4 dígitos');
  }
  if (input.waiterName && (!input.waiterPin || !PIN_PATTERN.test(input.waiterPin))) {
    throw new HttpError(400, 'INVALID_PIN', 'El PIN del mozo debe tener 4 dígitos');
  }

  const tenantId = createId();
  const tenantSlug = slugify(input.restaurantName);
  const locationId = createId();
  const areaId = createId();
  const ownerId = createId();
  const waiterId = input.waiterName ? createId() : null;
  const tableCount = Math.max(1, Math.min(100, input.tableCount ?? 10));

  const ownerPin = hashPin(input.ownerPin);
  const waiterPin = waiterId && input.waiterPin ? hashPin(input.waiterPin) : null;

  db.transaction((tx) => {
    tx.insert(tenants).values({ id: tenantId, name: input.restaurantName, slug: tenantSlug }).run();
    tx.insert(locations).values({ id: locationId, tenantId, name: input.restaurantName }).run();
    tx.insert(areas)
      .values({ id: areaId, tenantId, locationId, name: 'Salón', sortOrder: 0 })
      .run();
    for (let index = 1; index <= tableCount; index += 1) {
      tx.insert(tables)
        .values({
          id: createId(),
          tenantId,
          locationId,
          areaId,
          name: `Mesa ${index}`,
          seats: 4,
        })
        .run();
    }

    tx.insert(users)
      .values({
        id: ownerId,
        tenantId,
        locationId,
        name: input.ownerName,
        username: slugify(input.ownerName),
        role: 'owner',
        pinHash: ownerPin.hash,
        pinSalt: ownerPin.salt,
        pinLength: input.ownerPin.length,
      })
      .run();

    if (waiterId && waiterPin && input.waiterName && input.waiterPin) {
      tx.insert(users)
        .values({
          id: waiterId,
          tenantId,
          locationId,
          name: input.waiterName,
          username: `${slugify(input.waiterName)}.mozo`,
          role: 'waiter',
          pinHash: waiterPin.hash,
          pinSalt: waiterPin.salt,
          pinLength: input.waiterPin.length,
        })
        .run();
    }
  });

  return { tenantId, tenantSlug, locationId, ownerId, waiterId, tableCount };
}
