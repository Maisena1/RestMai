import { Link } from 'react-router-dom';
import { Brand } from '../components/Brand';

export function NotFoundPage() {
  return (
    <div className="notfound">
      <Brand to="/menu" />
      <p className="eyebrow">Error 404</p>
      <h1>Esta página no existe.</h1>
      <p>Puede que hayas tocado un link viejo o que la dirección esté mal escrita.</p>
      <Link className="button-primary" to="/menu">
        Volver al menú
      </Link>
    </div>
  );
}
