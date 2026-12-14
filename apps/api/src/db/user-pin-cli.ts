import { eq } from 'drizzle-orm';
import { hashPin } from '../auth/pin';
import { closeDatabase, getDatabase } from './client';
import { users } from './schema';

/**
 * Rescate por consola: cambia el PIN de un usuario aunque nadie pueda entrar.
 * Uso: npm run user:reset-pin -- <usuario|id> <pin de 4 dígitos>
 */
const [identifier, pin] = process.argv.slice(2);

if (!identifier || !pin || !/^\d{4}$/.test(pin)) {
  console.error('Uso: npm run user:reset-pin -- <usuario|id> <pin de 4 dígitos>');
  process.exit(1);
}

const connection = getDatabase();
try {
  const user =
    connection.db.select().from(users).where(eq(users.id, identifier)).get() ??
    connection.db.select().from(users).where(eq(users.username, identifier)).get();

  if (!user) {
    console.error(`[user:reset-pin] No encontré el usuario "${identifier}"`);
    process.exitCode = 1;
  } else {
    const { hash, salt } = hashPin(pin);
    connection.db
      .update(users)
      .set({
        pinHash: hash,
        pinSalt: salt,
        pinLength: pin.length,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, user.id))
      .run();
    console.log(`[user:reset-pin] PIN actualizado para ${user.name} (${user.username})`);
  }
} finally {
  closeDatabase();
}
