import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Order } from '../order.entity';
import { OrderStatus } from '../order-status';

export class OrderItemResponse {
  @ApiProperty() productId!: number;
  @ApiProperty() quantity!: number;
  @ApiPropertyOptional({ type: String, nullable: true, example: '100.00' }) unitPrice!:
    string | null;
}

export class RejectionResponse {
  @ApiProperty({ example: 'insufficient_stock' }) code!: string;
  @ApiProperty() reason!: string;
}

export class OrderResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: OrderStatus }) status!: OrderStatus;
  @ApiProperty({ type: [OrderItemResponse] }) items!: OrderItemResponse[];
  @ApiPropertyOptional({ type: String, nullable: true, example: '240.00' }) total!: string | null;
  @ApiPropertyOptional({ type: RejectionResponse, nullable: true })
  rejection!: RejectionResponse | null;
  @ApiProperty() createdAt!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) confirmedAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) cancelledAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) stockReleasedAt!: string | null;

  static of(order: Order): OrderResponse {
    return {
      id: order.id,
      status: order.status,
      items: [...order.items]
        .sort((a, b) => a.productId - b.productId)
        .map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice })),
      total: order.total,
      rejection:
        order.rejectionCode !== null
          ? { code: order.rejectionCode, reason: order.rejectionReason ?? '' }
          : null,
      createdAt: order.createdAt.toISOString(),
      confirmedAt: order.confirmedAt?.toISOString() ?? null,
      cancelledAt: order.cancelledAt?.toISOString() ?? null,
      stockReleasedAt: order.stockReleasedAt?.toISOString() ?? null,
    };
  }
}

export class OrderPageResponse {
  @ApiProperty({ type: [OrderResponse] }) items!: OrderResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() offset!: number;
}
