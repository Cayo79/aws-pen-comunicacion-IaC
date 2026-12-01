import { In } from "typeorm";
import { AppDataSource } from "../infrastructure/datasource";
import { Batch, BatchStatus } from "../entities/Batch";
import { Order, OrderStatus } from "../entities/Order";

export interface SentBatch {
  batchId: string;
  createdAt: string | Date;
  records: number;
  fileName: string | null;
  orderIds: number[];
}

async function record(b: SentBatch, batchStatus: BatchStatus, from: OrderStatus, to: OrderStatus) {
  if (!AppDataSource.isInitialized)
    await AppDataSource.initialize();

  await AppDataSource.transaction(async (em) => {
    await em.getRepository(Batch).save({
      id: b.batchId,
      fileName: b.fileName,
      status: batchStatus,
      records: b.records,
      createdAt: new Date(b.createdAt),
      processedAt: null   // lo informa el proceso externo al pasar a PROCESSED
    });

    if (b.orderIds.length > 0)
      await em.getRepository(Order).update(
        { id: In(b.orderIds), status: from },
        { status: to }
      );
  });
}

/**
 * Tras subir el archivo a S3, en UNA transacción: batch_control -> SENT y pedidos QUEUED -> SENT.
 * Idempotente ante reintentos de SQS (upsert por id; el UPDATE solo toca pedidos aún en QUEUED).
 * PROCESSED lo informa después el proceso externo que consume el archivo.
 */
export const registerSentBatch = (b: SentBatch) =>
  record(b, BatchStatus.SENT, OrderStatus.QUEUED, OrderStatus.SENT);

/** Lambda B agotó sus reintentos: lote y pedidos quedan en ERROR para revisión. */
export const registerFailedBatch = (b: SentBatch) =>
  record(b, BatchStatus.ERROR, OrderStatus.QUEUED, OrderStatus.ERROR);
