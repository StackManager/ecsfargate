import { type ApiErrorDetail, type ClusterInfo, type ReadyStatus } from '../types/api';

interface ClusterStatusCardProps {
  info: ClusterInfo | null;
  ready: ReadyStatus | null;
  seenHostnames: string[];
  loading: boolean;
  error: ApiErrorDetail | null;
  onRefresh: () => void;
  onProbeBalancing: () => void;
}

export function ClusterStatusCard({
  info,
  ready,
  seenHostnames,
  loading,
  error,
  onRefresh,
  onProbeBalancing,
}: ClusterStatusCardProps) {
  return (
    <section className="card" aria-label="Cluster and Connection Status">
      <div className="card-header">
        <div>
          <h2>Cluster &amp; Connection Status</h2>
          <p className="muted">Estado de ECS Task, PostgreSQL y balanceo del ALB</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onRefresh} disabled={loading}>
            Refrescar
          </button>
          <button type="button" className="secondary" onClick={onProbeBalancing} disabled={loading}>
            Probar Balanceo (x5)
          </button>
        </div>
      </div>

      {error && (
        <div className="banner error" role="alert">
          <strong>{error.errorCode}</strong> ({error.statusCode}): {error.message} —{' '}
          <code>{error.correlationId}</code>
        </div>
      )}

      <div className="metrics-grid">
        <div className="metric">
          <span className="label">Entorno</span>
          <strong>{info?.env ?? '—'}</strong>
        </div>
        <div className="metric">
          <span className="label">Versión</span>
          <strong>{info?.version ?? '—'}</strong>
        </div>
        <div className="metric">
          <span className="label">Contenedor API (hostname)</span>
          <code>{info?.hostname ?? '—'}</code>
        </div>
        <div className="metric">
          <span className="label">Base de Datos (/ready)</span>
          <strong>
            {ready
              ? `${ready.status} (${ready.dbLatencyMs} ms)`
              : loading
                ? 'Consultando...'
                : 'No disponible'}
          </strong>
        </div>
      </div>

      {seenHostnames.length > 0 && (
        <div className="hostnames-row">
          <span className="label">Instancias observadas ({seenHostnames.length}): </span>
          {seenHostnames.map((host) => (
            <code key={host} className="pill">
              {host}
            </code>
          ))}
        </div>
      )}
    </section>
  );
}
