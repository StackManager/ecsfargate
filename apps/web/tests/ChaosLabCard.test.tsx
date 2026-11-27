import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChaosLabCard } from '../src/components/ChaosLabCard';

describe('ChaosLabCard', () => {
  it('triggers fault scenarios and renders correlationId banner', async () => {
    const user = userEvent.setup();
    const onTrigger = vi.fn().mockResolvedValue(undefined);
    const onClear = vi.fn();

    render(
      <ChaosLabCard
        enabled={true}
        lastError={{
          errorCode: 'UPSTREAM_AUDIT_FAILED',
          message: 'audit-service failed with HTTP 500',
          statusCode: 502,
          correlationId: 'cid-cloudwatch-123',
          service: 'tasks-api',
        }}
        onTriggerScenario={onTrigger}
        onClearError={onClear}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Error en Audit Service/i }));
    expect(onTrigger).toHaveBeenCalledWith('audit-error');

    expect(screen.getByText(/UPSTREAM_AUDIT_FAILED/i)).toBeInTheDocument();
    expect(screen.getByText('cid-cloudwatch-123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copiar Correlation ID/i })).toBeInTheDocument();
  });
});
