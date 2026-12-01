import { AppDataSource } from "../infrastructure/datasource";
import { sendBatch } from "../services/sqs.service";
import { claimCreatedOrders, releaseQueuedOrders } from "../repositories/OrderRepository";

const json = (body: object) => ({
  // Formato proxy de API Gateway (también válido para invocación directa)
  statusCode: 200,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

export const handler = async () => {

  if (!AppDataSource.isInitialized)
     await AppDataSource.initialize();

  // CREATED -> QUEUED (atómico): los pedidos tomados ya no los ve otra ejecución
  const orders = await claimCreatedOrders();

  // Nada por enviar: no se genera lote ni archivo
  if (orders.length === 0)
     return json({ batchId: null, records: 0 });

  const batch = {
      batchId: crypto.randomUUID(),
      createdAt: new Date(),
      records: orders
  };

  try {
     await sendBatch(batch);
  } catch (err) {
     // Si el envío falla, los pedidos vuelven a CREATED para no quedar atrapados en QUEUED
     await releaseQueuedOrders(orders.map((o: any) => o.id));
     throw err;
  }

  return json({ batchId: batch.batchId, records: orders.length });
};
