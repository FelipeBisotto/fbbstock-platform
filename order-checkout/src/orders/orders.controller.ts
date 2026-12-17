import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQuery } from './dto/list-orders.query';
import { OrderPageResponse, OrderResponse } from './dto/order.response';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@Controller('api/v1/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Retrying with the same key returns the same order instead of creating another.',
  })
  @ApiCreatedResponse({
    type: OrderResponse,
    description:
      'Order placed as pending. It becomes confirmed or rejected once the inventory answers.',
  })
  @ApiOkResponse({
    type: OrderResponse,
    description: 'Replay of an earlier request with the same key.',
  })
  async place(
    @Body() dto: CreateOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OrderResponse> {
    const { order, replayed } = await this.orders.place(dto, idempotencyKey?.trim() || undefined);
    response.status(replayed ? 200 : 201);
    response.setHeader('Location', `/api/v1/orders/${order.id}`);
    if (replayed) response.setHeader('Idempotent-Replayed', 'true');
    return OrderResponse.of(order);
  }

  @Get()
  @ApiOkResponse({ type: OrderPageResponse })
  async list(@Query() query: ListOrdersQuery): Promise<OrderPageResponse> {
    const [orders, total] = await this.orders.list(query);
    return {
      items: orders.map((o) => OrderResponse.of(o)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  @Get(':id')
  @ApiOkResponse({ type: OrderResponse })
  @ApiNotFoundResponse()
  async get(@Param('id', new ParseUUIDPipe()) id: string): Promise<OrderResponse> {
    return OrderResponse.of(await this.orders.get(id));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOkResponse({ type: OrderResponse })
  async cancel(@Param('id', new ParseUUIDPipe()) id: string): Promise<OrderResponse> {
    return OrderResponse.of(await this.orders.cancel(id));
  }
}
