/** Datos de ejemplo del local demo: 7 categorías, 20 productos y 10 mesas. */

const seedUuid = (prefix: string, index: number): string =>
  `${prefix}-0000-4000-8000-${String(index).padStart(12, '0')}`;

export const DEMO_TENANT_ID = '7e574a00-0000-4000-8000-000000000001';
export const DEMO_LOCATION_ID = '10ca7100-0000-4000-8000-000000000001';

export const DEMO_TENANT = {
  id: DEMO_TENANT_ID,
  name: 'RestMai Demo',
  slug: 'restmai-demo',
};

export const DEMO_LOCATION = {
  id: DEMO_LOCATION_ID,
  tenantId: DEMO_TENANT_ID,
  name: 'Casa Central',
  address: 'Av. Siempre Viva 742, Buenos Aires',
  timezone: 'America/Argentina/Buenos_Aires',
};

export const DEMO_AREAS = [
  { id: 'a4ea0000-0000-4000-8000-000000000001', name: 'Salón principal', sortOrder: 10 },
  { id: 'a4ea0000-0000-4000-8000-000000000002', name: 'Terraza', sortOrder: 20 },
] as const;

export const DEMO_CATEGORIES = [
  { key: 'entradas', name: 'Entradas', sortOrder: 10 },
  { key: 'principales', name: 'Principales', sortOrder: 20 },
  { key: 'pastas', name: 'Pastas', sortOrder: 30 },
  { key: 'pizzas', name: 'Pizzas', sortOrder: 40 },
  { key: 'postres', name: 'Postres', sortOrder: 50 },
  { key: 'bebidas', name: 'Bebidas', sortOrder: 60 },
  { key: 'cervezas', name: 'Cervezas', sortOrder: 70 },
] as const;

export type DemoCategoryKey = (typeof DEMO_CATEGORIES)[number]['key'];

export interface DemoProduct {
  name: string;
  description: string;
  category: DemoCategoryKey;
  priceCents: number;
  station: 'kitchen' | 'bar';
}

export const DEMO_PRODUCTS: readonly DemoProduct[] = [
  {
    name: 'Empanadas de carne (3 unidades)',
    description: 'Masa casera, relleno de carne cortada a cuchillo.',
    category: 'entradas',
    priceCents: 690000,
    station: 'kitchen',
  },
  {
    name: 'Provoleta a la parrilla',
    description: 'Con orégano y aceite de oliva.',
    category: 'entradas',
    priceCents: 850000,
    station: 'kitchen',
  },
  {
    name: 'Rabas con limón',
    description: 'Anillos de calamar rebozados, alioli de la casa.',
    category: 'entradas',
    priceCents: 1290000,
    station: 'kitchen',
  },
  {
    name: 'Bife de chorizo 450 g',
    description: 'A la parrilla, con guarnición a elección.',
    category: 'principales',
    priceCents: 2490000,
    station: 'kitchen',
  },
  {
    name: 'Milanesa napolitana',
    description: 'Con jamón, muzzarella y salsa de tomate.',
    category: 'principales',
    priceCents: 1650000,
    station: 'kitchen',
  },
  {
    name: 'Milanesa a caballo',
    description: 'Con dos huevos fritos y papas fritas.',
    category: 'principales',
    priceCents: 1720000,
    station: 'kitchen',
  },
  {
    name: 'Pollo al ajillo',
    description: 'Pollo deshuesado con papas rústicas.',
    category: 'principales',
    priceCents: 1580000,
    station: 'kitchen',
  },
  {
    name: 'Fetuccini a la bolognesa',
    description: 'Pasta fresca con salsa de carne y parmesano.',
    category: 'pastas',
    priceCents: 1420000,
    station: 'kitchen',
  },
  {
    name: 'Sorrentinos de jamón y queso',
    description: 'Con salsa fileto y albahaca fresca.',
    category: 'pastas',
    priceCents: 1560000,
    station: 'kitchen',
  },
  {
    name: 'Ñoquis con pesto',
    description: 'Ñoquis de papa, pesto de albahaca y nueces.',
    category: 'pastas',
    priceCents: 1380000,
    station: 'kitchen',
  },
  {
    name: 'Pizza muzzarella',
    description: 'Masa madre, muzzarella y orégano.',
    category: 'pizzas',
    priceCents: 1250000,
    station: 'kitchen',
  },
  {
    name: 'Pizza napolitana',
    description: 'Tomate en rodajas, muzzarella y ajo.',
    category: 'pizzas',
    priceCents: 1480000,
    station: 'kitchen',
  },
  {
    name: 'Pizza de rúcula y jamón crudo',
    description: 'Muzzarella, rúcula fresca y jamón crudo.',
    category: 'pizzas',
    priceCents: 1690000,
    station: 'kitchen',
  },
  {
    name: 'Flan casero con dulce de leche',
    description: 'Con crema batida.',
    category: 'postres',
    priceCents: 650000,
    station: 'kitchen',
  },
  {
    name: 'Panqueque de dulce de leche',
    description: 'Flameado a la vista.',
    category: 'postres',
    priceCents: 690000,
    station: 'kitchen',
  },
  {
    name: 'Helado artesanal (2 bochas)',
    description: 'Sabores a elección.',
    category: 'postres',
    priceCents: 580000,
    station: 'kitchen',
  },
  {
    name: 'Agua mineral 500 ml',
    description: 'Con o sin gas.',
    category: 'bebidas',
    priceCents: 280000,
    station: 'bar',
  },
  {
    name: 'Coca-Cola 500 ml',
    description: 'Bien fría.',
    category: 'bebidas',
    priceCents: 420000,
    station: 'bar',
  },
  {
    name: 'Limonada casera',
    description: 'Limón, menta y jengibre.',
    category: 'bebidas',
    priceCents: 560000,
    station: 'bar',
  },
  {
    name: 'IPA artesanal (pinta)',
    description: 'Cerveza de la casa, bien lupulada.',
    category: 'cervezas',
    priceCents: 750000,
    station: 'bar',
  },
];

export interface DemoTable {
  name: string;
  areaId: string;
  seats: number;
}

export const DEMO_TABLES: readonly DemoTable[] = [
  { name: 'Mesa 1', areaId: DEMO_AREAS[0].id, seats: 2 },
  { name: 'Mesa 2', areaId: DEMO_AREAS[0].id, seats: 2 },
  { name: 'Mesa 3', areaId: DEMO_AREAS[0].id, seats: 4 },
  { name: 'Mesa 4', areaId: DEMO_AREAS[0].id, seats: 4 },
  { name: 'Mesa 5', areaId: DEMO_AREAS[0].id, seats: 4 },
  { name: 'Mesa 6', areaId: DEMO_AREAS[0].id, seats: 4 },
  { name: 'Mesa 7', areaId: DEMO_AREAS[0].id, seats: 6 },
  { name: 'Mesa 8', areaId: DEMO_AREAS[0].id, seats: 6 },
  { name: 'Mesa 9', areaId: DEMO_AREAS[1].id, seats: 2 },
  { name: 'Mesa 10', areaId: DEMO_AREAS[1].id, seats: 2 },
];

export const categoryId = (index: number): string => seedUuid('ca7e0000', index + 1);
export const productId = (index: number): string => seedUuid('b0b00000', index + 1);
export const tableId = (index: number): string => seedUuid('ab1e0000', index + 1);
export const userId = (index: number): string => seedUuid('05e00000', index + 1);
export const modifierGroupId = (index: number): string => seedUuid('6d000000', index + 1);
export const modifierId = (index: number): string => seedUuid('6d0f0000', index + 1);

/* ------------------------------------------------------------------ */
/* Usuarios demo                                                       */
/* ------------------------------------------------------------------ */

export type DemoUserRole = 'owner' | 'manager' | 'waiter' | 'kitchen' | 'cashier' | 'programmer';

export interface DemoUser {
  name: string;
  username: string;
  role: DemoUserRole;
  /** PIN de demo en claro; el seed lo guarda hasheado con scrypt. */
  pin: string;
}

export const DEMO_USERS: readonly DemoUser[] = [
  { name: 'Valentina Rossi', username: 'valentina', role: 'owner', pin: '1234' },
  { name: 'Martín Gómez', username: 'martin', role: 'manager', pin: '2345' },
  { name: 'Lucía Fernández', username: 'lucia', role: 'waiter', pin: '3456' },
  { name: 'Diego Sosa', username: 'diego', role: 'kitchen', pin: '4567' },
  { name: 'Carolina Paz', username: 'carolina', role: 'cashier', pin: '5678' },
  { name: 'Sofía Ruiz', username: 'sofia', role: 'programmer', pin: '9999' },
];

/* ------------------------------------------------------------------ */
/* Modificadores demo                                                  */
/* ------------------------------------------------------------------ */

export interface DemoModifier {
  name: string;
  priceCents: number;
}

export interface DemoModifierGroup {
  key: 'cooking' | 'removals' | 'extras';
  name: string;
  minSelect: number;
  maxSelect: number;
  required: boolean;
  sortOrder: number;
  modifiers: readonly DemoModifier[];
}

export const DEMO_MODIFIER_GROUPS: readonly DemoModifierGroup[] = [
  {
    key: 'cooking',
    name: 'Punto de cocción',
    minSelect: 1,
    maxSelect: 1,
    required: true,
    sortOrder: 10,
    modifiers: [
      { name: 'Jugoso', priceCents: 0 },
      { name: 'A punto', priceCents: 0 },
      { name: 'Cocido', priceCents: 0 },
    ],
  },
  {
    key: 'removals',
    name: 'Sin ingredientes',
    minSelect: 0,
    maxSelect: 3,
    required: false,
    sortOrder: 20,
    modifiers: [
      { name: 'Sin cebolla', priceCents: 0 },
      { name: 'Sin queso', priceCents: 0 },
      { name: 'Sin tomate', priceCents: 0 },
    ],
  },
  {
    key: 'extras',
    name: 'Extras',
    minSelect: 0,
    maxSelect: 3,
    required: false,
    sortOrder: 30,
    modifiers: [
      { name: 'Huevo frito', priceCents: 150000 },
      { name: 'Queso extra', priceCents: 120000 },
      { name: 'Papas extra', priceCents: 250000 },
    ],
  },
];

/**
 * Grupos de modificadores que se asignan a cada producto del menú demo.
 * Se indexa por el nombre del producto para que sea legible.
 */
export const DEMO_PRODUCT_MODIFIER_GROUPS: Readonly<
  Record<string, readonly DemoModifierGroup['key'][]>
> = {
  'Bife de chorizo 450 g': ['cooking', 'extras'],
  'Milanesa napolitana': ['cooking', 'removals', 'extras'],
  'Milanesa a caballo': ['cooking', 'extras'],
  'Pollo al ajillo': ['cooking', 'removals'],
  'Fetuccini a la bolognesa': ['removals'],
  'Sorrentinos de jamón y queso': ['removals'],
  'Ñoquis con pesto': ['removals'],
  'Pizza muzzarella': ['removals', 'extras'],
  'Pizza napolitana': ['removals', 'extras'],
  'Pizza de rúcula y jamón crudo': ['removals', 'extras'],
};
