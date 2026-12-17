import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RabbitMqService } from '../messaging/rabbitmq.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly rabbit: RabbitMqService,
  ) {}

  /** The process is up. */
  @Get('live')
  live(): { status: string } {
    return { status: 'ok' };
  }

  /** The database answers and the broker is connected, so orders can be taken and confirmed. */
  @Get('ready')
  async ready(): Promise<{ status: string; database: string; broker: string }> {
    const database = await this.dataSource
      .query('SELECT 1')
      .then(() => 'ok')
      .catch(() => 'down');
    const broker = this.rabbit.connected ? 'ok' : 'down';
    const body = { status: database === 'ok' && broker === 'ok' ? 'ok' : 'down', database, broker };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }
}
