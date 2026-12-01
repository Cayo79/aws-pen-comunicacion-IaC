import { Entity, Column, PrimaryColumn } from 'typeorm';

// Estados definidos en src/infrastructure/sql/estados
export enum BatchStatus {
  CREATED = 'CREATED',
  SENT = 'SENT',
  PROCESSED = 'PROCESSED',
  ERROR = 'ERROR'
}

@Entity('batch_control')
export class Batch {

  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255, nullable: true })
  fileName: string | null;

  @Column({ type: 'varchar', length: 30 })
  status: BatchStatus;

  @Column({ type: 'integer', default: 0 })
  records: number;

  @Column({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @Column({ name: 'processed_at', type: 'timestamp', nullable: true })
  processedAt: Date | null;
}
