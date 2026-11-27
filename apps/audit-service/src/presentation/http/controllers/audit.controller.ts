import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  CORRELATION_ID_HEADER,
  SIMULATE_ERROR_HEADER,
  resolveCorrelationId,
} from '@osecs/observability';
import { z } from 'zod';
import { AuditService } from '../../../application/audit.service';
import { type AuditEvent } from '../../../domain/entities/audit-event.entity';
import { ZodValidationPipe } from '../zod-validation.pipe';

const recordAuditSchema = z.object({
  taskId: z.string().trim().min(1),
  action: z.enum(['TASK_CREATED', 'TASK_TOGGLED', 'TASK_DELETED', 'CHAOS_PROBE']),
  actorService: z.string().trim().min(1).default('tasks-api'),
});

type RecordAuditDto = z.infer<typeof recordAuditSchema>;

@Controller('internal/audit')
export class AuditController {
  public constructor(@Inject(AuditService) private readonly auditService: AuditService) {}

  @Post()
  @HttpCode(201)
  public async record(
    @Body(new ZodValidationPipe(recordAuditSchema)) body: RecordAuditDto,
    @Headers(CORRELATION_ID_HEADER) correlationHeader?: string,
    @Headers(SIMULATE_ERROR_HEADER) simulateError?: string,
  ): Promise<AuditEvent> {
    const correlationId = resolveCorrelationId(correlationHeader);
    return this.auditService.recordEvent(
      {
        taskId: body.taskId,
        action: body.action,
        actorService: body.actorService,
        correlationId,
      },
      simulateError,
    );
  }

  @Get(':taskId')
  public async listByTask(@Param('taskId') taskId: string): Promise<{ items: AuditEvent[] }> {
    const items = await this.auditService.listByTaskId(taskId);
    return { items };
  }
}
