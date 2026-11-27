import { useState } from 'react';
import { type ApiErrorDetail, type ChaosScenario } from '../types/api';

interface ChaosLabCardProps {
  enabled: boolean;
  lastError: ApiErrorDetail | null;
  onTriggerScenario: (scenario: ChaosScenario) => Promise<void>;
  onClearError: () => void;
}

const SCENARIOS: Array<{ id: ChaosScenario; label: string; hint: string }> = [
  { id: 'api-error', label: 'Error en API (500)', hint: 'Falla solo en tasks-api' },
  {
    id: 'audit-error',
    label: 'Error en Audit Service (502)',
    hint: 'audit-service falla 500 y api propaga 502',
  },
  {
    id: 'audit-timeout',
    label: 'Timeout hacia Audit (504)',
    hint: 'audit tarda 3s y api corta a 1.5s',
  },
  { id: 'db-failure', label: 'Fallo de BD (503)', hint: 'Error de conectividad PostgreSQL' },
];

export function ChaosLabCard({
  enabled,
  lastError,
  onTriggerScenario,
  onClearError,
}: ChaosLabCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (correlationId: string) => {
    try {
      await navigator.clipboard.writeText(correlationId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  if (!enabled) {
    return null;
  }

  return (
    <section className="card" aria-label="Laboratorio de Errores y Trazabilidad">
      <div className="card-header">
        <div>
          <h2>Laboratorio de Errores y Trazabilidad</h2>
          <p className="muted">
            Dispara fallos controlados y usa el <code>correlationId</code> en CloudWatch Logs
            Insights o <code>docker compose logs</code>.
          </p>
        </div>
      </div>

      <div className="chaos-buttons">
        {SCENARIOS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="warning"
            title={item.hint}
            onClick={() => void onTriggerScenario(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {lastError && (
        <div className="banner error" role="alert">
          <div className="error-top">
            <div>
              <strong>
                HTTP {lastError.statusCode} · {lastError.errorCode}
              </strong>
              {lastError.service ? ` (${lastError.service})` : ''}
              <p>{lastError.message}</p>
            </div>
            <button type="button" className="secondary" onClick={onClearError}>
              Cerrar
            </button>
          </div>
          <div className="cid-box">
            <span>Correlation ID:</span>
            <code>{lastError.correlationId}</code>
            <button
              type="button"
              className="secondary"
              onClick={() => void handleCopy(lastError.correlationId)}
            >
              {copied ? 'Copiado' : 'Copiar Correlation ID'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
