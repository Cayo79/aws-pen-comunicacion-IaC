import { Client } from "pg";

export async function withDb<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  await db.connect();
  try { return await fn(db); } finally { await db.end(); }
}

// Deja la PoC repetible: los 3 pedidos de ejemplo vuelven a CREATED
export const resetOrders = () =>
  withDb((db) => db.query("UPDATE orders SET status='CREATED' WHERE id IN (1,2,3)"));
