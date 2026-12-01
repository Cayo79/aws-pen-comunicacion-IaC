// Ruta de error de Lambda B (invocada localmente, sin pasar por SQS):
//  - intentos < máximo: relanza y deja los pedidos en QUEUED (SQS reintentará)
//  - último intento: lote y pedidos quedan en ERROR
// Se fuerza el fallo apuntando a un bucket que no existe.
import { withDb, resetOrders } from "./db";

process.env.TARGET_BUCKET = "bucket-que-no-existe";
process.env.MAX_RECEIVE_COUNT = "3";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const orderStates = () =>
  withDb(async (db) => (await db.query(
    "SELECT status, count(*)::int n FROM orders WHERE id IN (1,2,3) GROUP BY status")).rows);

async function main() {
  const { handler: lambdaB } = await import("../src/lambda-b/handler.js");
  await resetOrders();
  await withDb((db) => db.query("UPDATE orders SET status='QUEUED' WHERE id IN (1,2,3)"));

  const batchId = crypto.randomUUID();
  const body = JSON.stringify({
    batchId, createdAt: new Date(),
    records: [1, 2, 3].map((id) => ({ id, customer_name: "x", product_description: "y", amount: 1 })),
  });
  const call = (attempt: number) =>
    lambdaB({ Records: [{ body, attributes: { ApproximateReceiveCount: String(attempt) } }] })
      .then(() => "OK", () => "FALLÓ");

  if ((await call(1)) !== "FALLÓ") throw new Error("Lambda B debía fallar (intento 1)");
  let st = await orderStates();
  console.log("Tras intento 1:", st);
  if (st.length !== 1 || st[0].status !== "QUEUED") throw new Error("Debían seguir en QUEUED");

  if ((await call(3)) !== "FALLÓ") throw new Error("Lambda B debía fallar (intento 3)");
  await sleep(500);
  st = await orderStates();
  console.log("Tras intento 3:", st);
  if (st.length !== 1 || st[0].status !== "ERROR") throw new Error("Debían quedar en ERROR");

  const bc = await withDb(async (db) => (await db.query("SELECT status FROM batch_control WHERE id=$1", [batchId])).rows);
  if (bc[0]?.status !== "ERROR") throw new Error("batch_control debía quedar en ERROR");

  await resetOrders();
  console.log("\nError path OK");
  process.exit(0);
}
main().catch((e) => { console.error("ERROR-PATH FALLÓ:", e); process.exit(1); });
