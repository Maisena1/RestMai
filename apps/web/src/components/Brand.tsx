import { Link } from 'react-router-dom';

export function Brand({ to = '/menu', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link className="brand" to={to} aria-label="RestMai, inicio">
      <span className="brand-mark" aria-hidden="true">
        M
      </span>
      {!compact && (
        <span className="brand-name">
          Cafe<span>Mercado</span>
        </span>
      )}
    </Link>
  );
}
