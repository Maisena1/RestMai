import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { NetworkInfo } from '@restmai/shared';
import { api } from '../../lib/api';
import { AlertIcon, CheckIcon } from '../../components/icons';

function isPrivateAddress(address: string): boolean {
  return (
    /^10\./.test(address) ||
    /^192\.168\./.test(address) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(address)
  );
}

/** QR con la URL para que los celulares de los mozos abran el sistema. */
export function ConnectionPanel() {
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    api.system
      .network()
      .then((data) => {
        if (!active) return;
        setInfo(data);
        const sorted = [...data.addresses].sort(
          (a, b) => Number(isPrivateAddress(b.address)) - Number(isPrivateAddress(a.address)),
        );
        setSelected(sorted[0]?.address ?? '');
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const addresses = useMemo(() => {
    if (!info) return [];
    return [...info.addresses].sort(
      (a, b) =>
        Number(isPrivateAddress(b.address)) - Number(isPrivateAddress(a.address)) ||
        a.iface.localeCompare(b.iface),
    );
  }, [info]);

  const url = useMemo(() => {
    if (!selected) return '';
    const port = window.location.port;
    return `http://${selected}${port ? `:${port}` : ''}`;
  }, [selected]);

  async function copyUrl() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Sin permiso de portapapeles: queda la URL visible.
    }
  }

  return (
    <section className="panel settings-panel">
      <div className="section-head">
        <h2>Conexión</h2>
      </div>
      <p className="muted">
        Escaneá el QR desde el celular del mozo. Tiene que estar en la misma red Wi-Fi que esta
        compu.
      </p>

      {error ? (
        <div className="alert alert-error">
          <AlertIcon size={17} /> <span>No pudimos leer las direcciones de red.</span>
        </div>
      ) : addresses.length === 0 ? (
        <div className="alert alert-error">
          <AlertIcon size={17} />
          <span>
            Esta compu no tiene una IP de red local. Conectala al Wi-Fi o a la red del local.
          </span>
        </div>
      ) : (
        <div className="connection-grid">
          <div className="connection-qr">
            {url && <QRCodeSVG value={url} size={190} marginSize={2} level="M" />}
            <span>{url || 'Elegí una dirección…'}</span>
          </div>

          <div className="connection-side">
            {addresses.length > 1 && (
              <>
                <span className="bill-label">Dirección de red</span>
                <div className="connection-chips">
                  {addresses.map((item) => (
                    <button
                      key={item.address}
                      type="button"
                      className={`chip ${selected === item.address ? 'is-active' : ''}`}
                      onClick={() => setSelected(item.address)}
                    >
                      {item.address} · {item.iface}
                    </button>
                  ))}
                </div>
              </>
            )}

            <button
              type="button"
              className="button-secondary"
              onClick={() => void copyUrl()}
              disabled={!url}
            >
              {copied ? <CheckIcon size={16} /> : null}
              {copied ? 'Copiado' : 'Copiar URL'}
            </button>

            <ol className="connection-steps">
              <li>Escaneá el QR con la cámara del celular.</li>
              <li>Agregá la página a la pantalla de inicio.</li>
              <li>Entrá con tu usuario y PIN.</li>
            </ol>

            <p className="connection-hint">
              Si el celular no abre la página, revisá que esté en la misma red y que el firewall de
              la compu permita la conexión.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
