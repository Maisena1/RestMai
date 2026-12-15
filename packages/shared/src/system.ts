/** Información de red para conectar celulares al servidor local. */
export interface NetworkAddress {
  /** IPv4, por ejemplo 192.168.0.93. */
  address: string;
  /** Nombre de la interfaz, por ejemplo Wi-Fi o Ethernet. */
  iface: string;
}

export interface NetworkInfo {
  addresses: NetworkAddress[];
  /** Puerto donde escucha la API (y la web en producción). */
  port: number;
}
