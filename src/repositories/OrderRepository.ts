import { In } from "typeorm";
import { AppDataSource } from "../infrastructure/datasource";
import { Order, OrderStatus } from "../entities/Order";

async function ds() {
  if (!AppDataSource.isInitialized)
    await AppDataSource.initialize();
  return AppDataSource;
}

/**
 * Toma los pedidos CREATED y los pasa a QUEUED en UNA sola sentencia atómica.
 * Si dos Lambda A corren a la vez, la segunda espera el bloqueo de fila, vuelve a
 * evaluar status='CREATED' y ya no ve los pedidos tomados: nunca se toman dos veces.
 */
export async function claimCreatedOrders(): Promise<any[]> {
  return (await ds()).query(`
      WITH claimed AS (
          UPDATE orders
             SET status = '${OrderStatus.QUEUED}', updated_at = now()
           WHERE status = '${OrderStatus.CREATED}'
       RETURNING id, customer_id, product_id, amount
      )
      SELECT
          cl.id,
          c.name customer_name,
          p.description product_description,
          cl.amount
      FROM claimed cl
      JOIN customers c ON c.id = cl.customer_id
      JOIN products  p ON p.id = cl.product_id
      ORDER BY cl.id
  `);
}

/** Lambda A no pudo enviar el lote a SQS: devuelve los pedidos a CREATED para el próximo intento. */
export async function releaseQueuedOrders(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await (await ds()).getRepository(Order).update(
    { id: In(ids), status: OrderStatus.QUEUED },
    { status: OrderStatus.CREATED }
  );
}
