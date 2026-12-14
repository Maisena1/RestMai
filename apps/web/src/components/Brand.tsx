import { Link } from 'react-router-dom';

export function Brand({ to = '/menu', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link className="brand" to={to} aria-label="RestMai, inicio">
      <span className="brand-mark" aria-hidden="true">
        R
      </span>
      {!compact && (
        <span className="brand-name">
          Rest<span>Mai</span>
        </span>
      )}
    </Link>
  );
}
