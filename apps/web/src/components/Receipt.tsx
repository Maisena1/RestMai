import { formatCents, PAYMENT_METHOD_LABELS, type BillSummary } from '@restmai/shared';
import { formatTime } from '../lib/format';

/**
 * Comprobante NO fiscal reutilizable (cobro y reimpresión desde Caja).
 * Queda siempre en blanco y negro: es papel/PDF, también en modo oscuro.
 */
export function Receipt({ bill }: { bill: BillSummary }) {
  return (
    <div className="receipt-print-area">
      <div className="receipt">
        <header className="receipt-head">
          <strong>{bill.locationName}</strong>
          <span>Comprobante NO fiscal</span>
        </header>
        <div className="receipt-meta">
          <span>{bill.tableName}</span>
          <span>{formatTime(bill.openedAt)}</span>
          <span>{bill.guestCount} personas</span>
        </div>
        <ul className="receipt-lines">
          {bill.lines.map((line) => (
            <li key={line.id}>
              <span>
                {line.quantity}× {line.productName}
              </span>
              <span>{formatCents(line.totalCents)}</span>
            </li>
          ))}
        </ul>
        <div className="receipt-total">
          <span>Total</span>
          <strong>{formatCents(bill.totalCents)}</strong>
        </div>
        <ul className="receipt-payments">
          {bill.payments.map((payment) => (
            <li key={payment.id}>
              <span>{PAYMENT_METHOD_LABELS[payment.method]}</span>
              <span>{formatCents(payment.amountCents)}</span>
            </li>
          ))}
          {bill.tipCents > 0 && (
            <li>
              <span>Propina</span>
              <span>{formatCents(bill.tipCents)}</span>
            </li>
          )}
        </ul>
        <p className="receipt-foot">
          Documento no fiscal · No válido como factura
          <br />
          ¡Gracias por su visita!
        </p>
      </div>
    </div>
  );
}
