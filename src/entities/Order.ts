import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn
} from 'typeorm';
import { Customer } from './Customer';
import { Product } from './Product';

// Ciclo de vida: CREATED -> QUEUED (Lambda A) -> SENT (Lambda B, archivo en S3)
//                -> PROCESSED | ERROR (proceso externo, o Lambda B si agota reintentos)
export enum OrderStatus {
  CREATED = 'CREATED',
  QUEUED = 'QUEUED',
  SENT = 'SENT',
  PROCESSED = 'PROCESSED',
  ERROR = 'ERROR'
}

@Entity('orders')
export class Order {

  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'customer_id', type: 'integer' })
  customerId: number;

  @Column({ name: 'product_id', type: 'integer' })
  productId: number;

  @Column({ type: 'integer', default: 1 })
  quantity: number;

  // numeric -> pg lo entrega como string para no perder precisión
  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount: string;

  @Column({ type: 'varchar', length: 3, default: 'CLP' })
  currency: string;

  @Column({ type: 'varchar', length: 30, default: OrderStatus.CREATED })
  status: OrderStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;

  @ManyToOne(() => Customer, (customer) => customer.orders)
  @JoinColumn({ name: 'customer_id' })
  customer: Customer;

  @ManyToOne(() => Product, (product) => product.orders)
  @JoinColumn({ name: 'product_id' })
  product: Product;
}
