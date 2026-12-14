import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  canManageStock,
  INGREDIENT_UNIT_LABELS,
  pesosToCents,
  STOCK_MOVEMENT_LABELS,
  type Ingredient,
  type IngredientUnit,
  type Product,
  type Recipe,
  type StockMovement,
  type StockMovementKind,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../auth/useAuth';
import { formatTime } from '../../lib/format';
import { Modal } from '../../components/Modal';
import { AlertIcon, CheckIcon, PlusIcon, RefreshIcon, TrashIcon } from '../../components/icons';

type Notice = { kind: 'success' | 'error'; text: string };

const UNIT_OPTIONS: IngredientUnit[] = ['unit', 'g', 'ml'];
const MOVEMENT_OPTIONS: Array<Exclude<StockMovementKind, 'sale'>> = [
  'purchase',
  'adjustment',
  'count',
  'waste',
];

function parseInteger(value: string): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function parsePesos(value: string): number | null {
  if (!value.trim()) return 0;
  try {
    return pesosToCents(value);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Formulario de insumo                                               */
/* ------------------------------------------------------------------ */

function IngredientForm({
  ingredient,
  onSaved,
  onClose,
}: {
  ingredient: Ingredient | null;
  onSaved: (ingredient: Ingredient, created: boolean) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(ingredient?.name ?? '');
  const [unit, setUnit] = useState<IngredientUnit>(ingredient?.unit ?? 'unit');
  const [minQty, setMinQty] = useState(String(ingredient?.minQty ?? 0));
  const [cost, setCost] = useState(
    ingredient && ingredient.costCents > 0 ? (ingredient.costCents / 100).toFixed(2) : '',
  );
  const [active, setActive] = useState(ingredient?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const min = parseInteger(minQty);
    const costCents = parsePesos(cost);
    if (name.trim().length < 2) {
      setError('Poné un nombre de al menos 2 letras.');
      return;
    }
    if (min === null || min < 0) {
      setError('El stock mínimo debe ser un entero no negativo.');
      return;
    }
    if (costCents === null || costCents < 0) {
      setError('El costo no es válido.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (ingredient) {
        const updated = await api.ingredients.update(ingredient.id, {
          name: name.trim(),
          unit,
          minQty: min,
          costCents,
          active,
        });
        onSaved(updated, false);
      } else {
        const created = await api.ingredients.create({
          name: name.trim(),
          unit,
          minQty: min,
          costCents,
        });
        onSaved(created, true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos guardar el insumo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={ingredient ? 'Editar insumo' : 'Nuevo insumo'}
      subtitle="Se mide en unidades enteras: unidad, gramos o mililitros"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <div className="stock-form">
        {error && (
          <div className="alert alert-error">
            <AlertIcon size={17} /> <span>{error}</span>
          </div>
        )}
        <label>
          <span>Nombre</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej.: Carne picada"
            autoFocus
          />
        </label>
        <div className="stock-form-row">
          <label>
            <span>Unidad</span>
            <select
              value={unit}
              onChange={(event) => setUnit(event.target.value as IngredientUnit)}
            >
              {UNIT_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {INGREDIENT_UNIT_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Stock mínimo</span>
            <input
              type="number"
              min={0}
              value={minQty}
              onChange={(event) => setMinQty(event.target.value)}
            />
          </label>
          <label>
            <span>Costo por unidad</span>
            <input
              inputMode="decimal"
              value={cost}
              onChange={(event) => setCost(event.target.value)}
              placeholder="0,00"
            />
          </label>
        </div>
        {ingredient && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
            />
            <span>Activo (los inactivos no se ofrecen para nuevas recetas)</span>
          </label>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Movimiento de stock                                                */
/* ------------------------------------------------------------------ */

function MovementForm({
  ingredient,
  onSaved,
  onClose,
}: {
  ingredient: Ingredient;
  onSaved: (ingredient: Ingredient, movement: StockMovement) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<Exclude<StockMovementKind, 'sale'>>('purchase');
  const [quantity, setQuantity] = useState('');
  const [cost, setCost] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unitLabel = INGREDIENT_UNIT_LABELS[ingredient.unit];

  async function save() {
    const parsed = parseInteger(quantity);
    if (parsed === null || (kind !== 'adjustment' && parsed < 0)) {
      setError('Ingresá una cantidad entera.');
      return;
    }
    if ((kind === 'purchase' || kind === 'waste') && parsed <= 0) {
      setError('La cantidad debe ser mayor a cero.');
      return;
    }
    if (kind === 'adjustment' && parsed === 0) {
      setError('El ajuste no puede ser cero.');
      return;
    }
    const unitCostCents = cost.trim() ? parsePesos(cost) : undefined;
    if (unitCostCents === null) {
      setError('El costo no es válido.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await api.ingredients.addMovement(ingredient.id, {
        kind,
        quantity: parsed,
        unitCostCents,
        notes: notes.trim() || null,
      });
      onSaved(result.ingredient, result.movement);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos registrar el movimiento.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Movimiento de ${ingredient.name}`}
      subtitle={`Stock actual: ${ingredient.stockQty} ${unitLabel}`}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? 'Registrando…' : 'Registrar'}
          </button>
        </>
      }
    >
      <div className="stock-form">
        {error && (
          <div className="alert alert-error">
            <AlertIcon size={17} /> <span>{error}</span>
          </div>
        )}
        <label>
          <span>Tipo</span>
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as Exclude<StockMovementKind, 'sale'>)}
          >
            {MOVEMENT_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {STOCK_MOVEMENT_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <div className="stock-form-row">
          <label>
            <span>
              {kind === 'count'
                ? `Stock contado (${unitLabel})`
                : kind === 'adjustment'
                  ? `Diferencia (${unitLabel})`
                  : `Cantidad (${unitLabel})`}
            </span>
            <input
              type="number"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              placeholder={kind === 'count' ? String(ingredient.stockQty) : '0'}
            />
          </label>
          {kind === 'purchase' && (
            <label>
              <span>Costo por unidad</span>
              <input
                inputMode="decimal"
                value={cost}
                onChange={(event) => setCost(event.target.value)}
                placeholder="0,00"
              />
            </label>
          )}
        </div>
        <p className="muted stock-hint">
          {kind === 'purchase' && 'Suma stock al insumo (ingreso de compra).'}
          {kind === 'waste' && 'Resta stock y queda registrado como merma.'}
          {kind === 'adjustment' &&
            'Suma o resta una diferencia manual (usá negativo para restar).'}
          {kind === 'count' &&
            `Ajusta el stock a lo contado: hoy hay ${ingredient.stockQty} ${unitLabel}.`}
        </p>
        <label>
          <span>Notas (opcional)</span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Proveedor, motivo, etc."
          />
        </label>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Historial de movimientos                                           */
/* ------------------------------------------------------------------ */

function MovementHistory({ ingredient, onClose }: { ingredient: Ingredient; onClose: () => void }) {
  const [movements, setMovements] = useState<StockMovement[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.ingredients
      .movements(ingredient.id)
      .then((data) => {
        if (active) setMovements(data);
      })
      .catch((err) => {
        if (active)
          setError(err instanceof ApiError ? err.message : 'No pudimos cargar el historial.');
      });
    return () => {
      active = false;
    };
  }, [ingredient.id]);

  return (
    <Modal
      title={`Historial de ${ingredient.name}`}
      subtitle={INGREDIENT_UNIT_LABELS[ingredient.unit]}
      onClose={onClose}
    >
      {error && <div className="alert alert-error">{error}</div>}
      {movements === null ? (
        <div className="admin-loading">
          <span className="spinner" />
        </div>
      ) : movements.length === 0 ? (
        <p className="muted">Todavía no hay movimientos.</p>
      ) : (
        <ul className="stock-history">
          {movements.map((movement) => (
            <li key={movement.id}>
              <span className={`stock-kind is-${movement.kind}`}>
                {STOCK_MOVEMENT_LABELS[movement.kind]}
              </span>
              <strong className={movement.quantityDelta < 0 ? 'is-negative' : 'is-positive'}>
                {movement.quantityDelta > 0 ? '+' : ''}
                {movement.quantityDelta}
              </strong>
              <span className="stock-history-meta">
                {formatTime(movement.createdAt)}
                {movement.createdByName ? ` · ${movement.createdByName}` : ''}
                {movement.notes ? ` · ${movement.notes}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                             */
/* ------------------------------------------------------------------ */

export function StockPage() {
  const { user } = useAuth();
  const canWrite = Boolean(user && canManageStock(user.role));

  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [movementFor, setMovementFor] = useState<Ingredient | null>(null);
  const [historyFor, setHistoryFor] = useState<Ingredient | null>(null);

  const [recipeProductId, setRecipeProductId] = useState('');
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [recipeDraft, setRecipeDraft] = useState<Array<{ ingredientId: string; quantity: number }>>(
    [],
  );
  const [recipeBusy, setRecipeBusy] = useState(false);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const [addIngredientId, setAddIngredientId] = useState('');
  const [addQuantity, setAddQuantity] = useState('');

  const load = useCallback(
    async (showSpinner: boolean) => {
      if (showSpinner) setStatus('loading');
      try {
        const [ingredientData, productData] = await Promise.all([
          api.ingredients.list(),
          canWrite ? api.products.list() : Promise.resolve([]),
        ]);
        setIngredients(ingredientData);
        setProducts(productData.filter((product) => product.active));
        setStatus('ready');
      } catch (error) {
        setErrorMessage(error instanceof ApiError ? error.message : 'No pudimos cargar el stock.');
        setStatus('error');
      }
    },
    [canWrite],
  );

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!recipeProductId) {
      setRecipe(null);
      setRecipeDraft([]);
      return;
    }
    let active = true;
    setRecipeError(null);
    api.recipes
      .get(recipeProductId)
      .then((data) => {
        if (!active) return;
        setRecipe(data);
        setRecipeDraft(
          data.items.map((item) => ({ ingredientId: item.ingredientId, quantity: item.quantity })),
        );
      })
      .catch((error) => {
        if (active)
          setRecipeError(
            error instanceof ApiError ? error.message : 'No pudimos cargar la receta.',
          );
      });
    return () => {
      active = false;
    };
  }, [recipeProductId]);

  const lowStock = useMemo(() => ingredients.filter((item) => item.lowStock), [ingredients]);

  const ingredientById = useMemo(
    () => new Map(ingredients.map((item) => [item.id, item])),
    [ingredients],
  );

  function upsertIngredient(updated: Ingredient) {
    setIngredients((current) => {
      const exists = current.some((item) => item.id === updated.id);
      const next = exists
        ? current.map((item) => (item.id === updated.id ? updated : item))
        : [...current, updated];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  async function removeIngredient(ingredient: Ingredient) {
    if (!window.confirm(`¿Borrar el insumo "${ingredient.name}"?`)) return;
    try {
      await api.ingredients.remove(ingredient.id);
      setIngredients((current) => current.filter((item) => item.id !== ingredient.id));
      setNotice({ kind: 'success', text: `Borramos "${ingredient.name}".` });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos borrar el insumo.',
      });
    }
  }

  async function saveRecipe() {
    if (!recipeProductId) return;
    setRecipeBusy(true);
    setRecipeError(null);
    try {
      const updated = await api.recipes.save(recipeProductId, { items: recipeDraft });
      setRecipe(updated);
      setRecipeDraft(
        updated.items.map((item) => ({ ingredientId: item.ingredientId, quantity: item.quantity })),
      );
      setNotice({ kind: 'success', text: 'Receta guardada.' });
    } catch (error) {
      setRecipeError(error instanceof ApiError ? error.message : 'No pudimos guardar la receta.');
    } finally {
      setRecipeBusy(false);
    }
  }

  function addRecipeLine() {
    const ingredient = ingredientById.get(addIngredientId);
    const quantity = parseInteger(addQuantity);
    if (!ingredient || quantity === null || quantity <= 0) return;
    if (recipeDraft.some((item) => item.ingredientId === ingredient.id)) return;
    setRecipeDraft((current) => [...current, { ingredientId: ingredient.id, quantity }]);
    setAddIngredientId('');
    setAddQuantity('');
  }

  const recipeDirty = useMemo(() => {
    if (!recipe) return recipeDraft.length > 0;
    const current = recipe.items
      .map((item) => `${item.ingredientId}:${item.quantity}`)
      .sort()
      .join('|');
    const draft = recipeDraft
      .map((item) => `${item.ingredientId}:${item.quantity}`)
      .sort()
      .join('|');
    return current !== draft;
  }, [recipe, recipeDraft]);

  return (
    <div className="page stock-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Stock y recetas · Fase 5</p>
          <h1>Insumos bajo control.</h1>
          <p className="page-lead">
            Cada venta descuenta los insumos de la receta del producto. Los mínimos disparan la
            alerta y la reposición sugerida sale de las ventas de los últimos 14 días.
          </p>
        </div>
        <div className="head-badges">
          {canWrite && (
            <button
              type="button"
              className="button-primary button-compact"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <PlusIcon size={16} /> Nuevo insumo
            </button>
          )}
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void load(false)}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
        </div>
      </header>

      {notice && (
        <div
          className={`alert ${notice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
          role="status"
        >
          {notice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
          <span>{notice.text}</span>
        </div>
      )}

      {lowStock.length > 0 && (
        <div className="stock-alert" role="alert">
          <AlertIcon size={18} />
          <div>
            <strong>
              Stock bajo en {lowStock.length} insumo{lowStock.length === 1 ? '' : 's'}
            </strong>
            <p>
              {lowStock
                .slice(0, 4)
                .map(
                  (item) =>
                    `${item.name}: ${item.stockQty} ${INGREDIENT_UNIT_LABELS[item.unit]} (reponer ${item.suggestedQty})`,
                )
                .join(' · ')}
              {lowStock.length > 4 ? ' …' : ''}
            </p>
          </div>
        </div>
      )}

      {status === 'loading' && (
        <div className="panel admin-loading">
          <span className="spinner" />
          <p>Cargando el stock…</p>
        </div>
      )}

      {status === 'error' && (
        <div className="empty-state">
          <h2>No pudimos cargar el stock</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void load(true)}>
            Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && (
        <>
          <section className="panel">
            <div className="section-head">
              <h2>Insumos</h2>
              <span className="section-count">{ingredients.length}</span>
            </div>
            {ingredients.length === 0 ? (
              <p className="muted">
                Todavía no hay insumos. Creá el primero para armar recetas y controlar stock.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table stock-table">
                  <thead>
                    <tr>
                      <th>Insumo</th>
                      <th>Stock</th>
                      <th>Mínimo</th>
                      <th>Consumo 14 días</th>
                      <th>Reponer</th>
                      <th aria-label="Acciones" />
                    </tr>
                  </thead>
                  <tbody>
                    {ingredients.map((ingredient) => {
                      const unitLabel = INGREDIENT_UNIT_LABELS[ingredient.unit];
                      return (
                        <tr key={ingredient.id} className={ingredient.lowStock ? 'is-low' : ''}>
                          <td>
                            <strong>{ingredient.name}</strong>
                            <span className="stock-unit">{unitLabel}</span>
                            {!ingredient.active && <span className="stock-unit">inactivo</span>}
                            {ingredient.lowStock && (
                              <span className="stock-low-badge">Stock bajo</span>
                            )}
                          </td>
                          <td className="stock-number">
                            {ingredient.stockQty} {unitLabel}
                          </td>
                          <td className="stock-number">{ingredient.minQty}</td>
                          <td className="stock-number">
                            {ingredient.consumed14d} {unitLabel}
                          </td>
                          <td className="stock-number">
                            {ingredient.lowStock ? `${ingredient.suggestedQty} ${unitLabel}` : '—'}
                          </td>
                          <td>
                            <div className="row-actions">
                              {canWrite && (
                                <>
                                  <button
                                    type="button"
                                    className="button-small"
                                    onClick={() => setMovementFor(ingredient)}
                                  >
                                    Movimiento
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={`Editar ${ingredient.name}`}
                                    onClick={() => {
                                      setEditing(ingredient);
                                      setFormOpen(true);
                                    }}
                                  >
                                    ✎
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={`Borrar ${ingredient.name}`}
                                    onClick={() => void removeIngredient(ingredient)}
                                  >
                                    <TrashIcon size={15} />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className="button-small"
                                onClick={() => setHistoryFor(ingredient)}
                              >
                                Historial
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {canWrite && (
            <section className="panel stock-recipe">
              <div className="section-head">
                <h2>Receta de un producto</h2>
              </div>
              <p className="muted">
                Elegí un producto y definí qué insumos consume por unidad vendida.
              </p>
              <select
                className="stock-recipe-select"
                value={recipeProductId}
                onChange={(event) => setRecipeProductId(event.target.value)}
                aria-label="Producto"
              >
                <option value="">Elegí un producto…</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>

              {recipeError && (
                <div className="alert alert-error">
                  <AlertIcon size={17} /> <span>{recipeError}</span>
                </div>
              )}

              {recipeProductId && (
                <>
                  {recipeDraft.length === 0 ? (
                    <p className="muted">Esta receta no consume insumos todavía.</p>
                  ) : (
                    <ul className="recipe-lines">
                      {recipeDraft.map((line) => {
                        const ingredient = ingredientById.get(line.ingredientId);
                        return (
                          <li key={line.ingredientId}>
                            <span className="recipe-name">{ingredient?.name ?? 'Insumo'}</span>
                            <input
                              type="number"
                              min={1}
                              value={line.quantity}
                              onChange={(event) => {
                                const value = parseInteger(event.target.value);
                                if (value === null || value <= 0) return;
                                setRecipeDraft((current) =>
                                  current.map((item) =>
                                    item.ingredientId === line.ingredientId
                                      ? { ...item, quantity: value }
                                      : item,
                                  ),
                                );
                              }}
                              aria-label={`Cantidad de ${ingredient?.name ?? 'insumo'}`}
                            />
                            <span className="stock-unit">
                              {ingredient ? INGREDIENT_UNIT_LABELS[ingredient.unit] : ''}
                            </span>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label="Quitar insumo"
                              onClick={() =>
                                setRecipeDraft((current) =>
                                  current.filter((item) => item.ingredientId !== line.ingredientId),
                                )
                              }
                            >
                              <TrashIcon size={15} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <div className="recipe-add">
                    <select
                      value={addIngredientId}
                      onChange={(event) => setAddIngredientId(event.target.value)}
                      aria-label="Insumo para agregar"
                    >
                      <option value="">Agregar insumo…</option>
                      {ingredients
                        .filter(
                          (ingredient) =>
                            ingredient.active &&
                            !recipeDraft.some((line) => line.ingredientId === ingredient.id),
                        )
                        .map((ingredient) => (
                          <option key={ingredient.id} value={ingredient.id}>
                            {ingredient.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      placeholder="Cantidad"
                      value={addQuantity}
                      onChange={(event) => setAddQuantity(event.target.value)}
                      aria-label="Cantidad"
                    />
                    <button
                      type="button"
                      className="button-small"
                      onClick={addRecipeLine}
                      disabled={!addIngredientId || !addQuantity}
                    >
                      Agregar
                    </button>
                  </div>

                  <button
                    type="button"
                    className="button-primary"
                    onClick={() => void saveRecipe()}
                    disabled={recipeBusy || !recipeDirty}
                  >
                    {recipeBusy ? 'Guardando…' : 'Guardar receta'}
                  </button>
                </>
              )}
            </section>
          )}
        </>
      )}

      {formOpen && (
        <IngredientForm
          ingredient={editing}
          onClose={() => setFormOpen(false)}
          onSaved={(saved, created) => {
            upsertIngredient(saved);
            setFormOpen(false);
            setNotice({
              kind: 'success',
              text: created ? `Creamos "${saved.name}".` : `Actualizamos "${saved.name}".`,
            });
          }}
        />
      )}

      {movementFor && (
        <MovementForm
          ingredient={movementFor}
          onClose={() => setMovementFor(null)}
          onSaved={(updated, movement) => {
            upsertIngredient(updated);
            setMovementFor(null);
            setNotice({
              kind: 'success',
              text: `${STOCK_MOVEMENT_LABELS[movement.kind]}: ${
                movement.quantityDelta > 0 ? '+' : ''
              }${movement.quantityDelta} ${INGREDIENT_UNIT_LABELS[updated.unit]} de ${updated.name}.`,
            });
          }}
        />
      )}

      {historyFor && (
        <MovementHistory ingredient={historyFor} onClose={() => setHistoryFor(null)} />
      )}
    </div>
  );
}
