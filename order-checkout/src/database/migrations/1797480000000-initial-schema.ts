import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1797480000000 implements MigrationInterface {
  name = 'InitialSchema1797480000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE orders (
        id uuid PRIMARY KEY,
        status varchar(20) NOT NULL
          CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled')),
        total numeric(12, 2) CHECK (total >= 0),
        rejection_code varchar(50),
        rejection_reason text,
        idempotency_key varchar(255) UNIQUE,
        request_hash varchar(64),
        confirmed_at timestamptz,
        cancelled_at timestamptz,
        stock_released_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        version integer NOT NULL
      )`);
    await queryRunner.query(
      'CREATE INDEX ix_orders_status_created_at ON orders (status, created_at DESC)',
    );
    await queryRunner.query('CREATE INDEX ix_orders_created_at ON orders (created_at DESC)');

    await queryRunner.query(`
      CREATE TABLE order_items (
        id serial PRIMARY KEY,
        order_id uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
        product_id integer NOT NULL CHECK (product_id > 0),
        quantity integer NOT NULL CHECK (quantity > 0),
        unit_price numeric(12, 2) CHECK (unit_price > 0)
      )`);
    await queryRunner.query('CREATE INDEX ix_order_items_order_id ON order_items (order_id)');

    await queryRunner.query(`
      CREATE TABLE outbox_events (
        id uuid PRIMARY KEY,
        type varchar(100) NOT NULL,
        payload jsonb NOT NULL,
        headers jsonb NOT NULL DEFAULT '{}',
        attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        published_at timestamptz
      )`);
    // Only unpublished rows are indexed: the relay's query stays fast however big the table gets.
    await queryRunner.query(
      'CREATE INDEX ix_outbox_events_unpublished ON outbox_events (created_at) WHERE published_at IS NULL',
    );

    await queryRunner.query(`
      CREATE TABLE processed_messages (
        message_id varchar(100) PRIMARY KEY,
        type varchar(100) NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT now()
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE processed_messages');
    await queryRunner.query('DROP TABLE outbox_events');
    await queryRunner.query('DROP TABLE order_items');
    await queryRunner.query('DROP TABLE orders');
  }
}
