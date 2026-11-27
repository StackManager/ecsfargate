import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CORRELATION_ID_HEADER,
  SIMULATE_ERROR_HEADER,
  resolveCorrelationId,
} from '@osecs/observability';
import { z } from 'zod';
import { TaskService } from '../../../application/task.service';
import { type Task } from '../../../domain/entities/task.entity';
import { ZodValidationPipe } from '../zod-validation.pipe';

const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Title cannot be empty').max(160),
});

type CreateTaskDto = z.infer<typeof createTaskSchema>;

@Controller('api/tasks')
export class TasksController {
  public constructor(@Inject(TaskService) private readonly taskService: TaskService) {}

  @Get()
  public async list(): Promise<{ items: Task[] }> {
    const items = await this.taskService.listTasks();
    return { items };
  }

  @Post()
  @HttpCode(201)
  public async create(
    @Body(new ZodValidationPipe(createTaskSchema)) body: CreateTaskDto,
    @Headers(CORRELATION_ID_HEADER) correlationHeader?: string,
    @Headers(SIMULATE_ERROR_HEADER) simulateError?: string,
  ): Promise<Task> {
    const correlationId = resolveCorrelationId(correlationHeader);
    return this.taskService.createTask({ title: body.title }, correlationId, simulateError);
  }

  @Patch(':id/toggle')
  public async toggle(
    @Param('id') id: string,
    @Headers(CORRELATION_ID_HEADER) correlationHeader?: string,
  ): Promise<Task> {
    const correlationId = resolveCorrelationId(correlationHeader);
    return this.taskService.toggleTask(id, correlationId);
  }

  @Delete(':id')
  @HttpCode(204)
  public async remove(
    @Param('id') id: string,
    @Headers(CORRELATION_ID_HEADER) correlationHeader?: string,
  ): Promise<void> {
    const correlationId = resolveCorrelationId(correlationHeader);
    await this.taskService.deleteTask(id, correlationId);
  }
}
