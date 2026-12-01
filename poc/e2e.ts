// E2E contra el stack CDK desplegado en LocalStack:
// invoca Lambda A (real) -> SQS -> Lambda B (event source mapping real) -> S3 + batch_control
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { S3Client, HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import fs from "fs";
import os from "os";
import path from "path";
import parquet from "parquetjs-lite";
import { withDb, resetOrders } from "./db";

const bucket = "pen-export";
const s3 = new S3Client({ forcePathStyle: true });
const lambda = new LambdaClient({});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function invokeA(): Promise<{ batchId: string | null; records: number }> {
  const res = await lambda.send(new InvokeCommand({ FunctionName: "pen-lambda-a" }));
  const body = Buffer.from(res.Payload!).toString();
  if (res.FunctionError) throw new Error(`Lambda A falló: ${body}`);
  return JSON.parse(JSON.parse(body).body);
}

const batchCount = () =>
  withDb(async (db) => Number((await db.query("SELECT count(*) FROM batch_control")).rows[0].count));

async function main() {
  await resetOrders();
  const before = await batchCount();

  // 1. Primera invocación: exporta los pedidos PENDING
  const { batchId, records } = await invokeA();
  console.log("Lambda A:", { batchId, records });
  if (!batchId || records === 0) throw new Error("Lambda A no encontró pedidos CREATED");

  const key = `exports/${batchId}.parquet`;
  let found = false;
  for (let i = 0; i < 30 && !found; i++) {
    try { await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); found = true; }
    catch { await sleep(2000); }
  }
  if (!found) throw new Error("Lambda B no dejó el parquet en S3 (revisar logs / DLQ)");

  const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const tmp = path.join(os.tmpdir(), "poc-e2e.parquet");
  fs.writeFileSync(tmp, Buffer.from(await obj.Body!.transformToByteArray()));
  const reader = await parquet.ParquetReader.openFile(tmp);
  const cursor = reader.getCursor();
  const rows: any[] = [];
  for (let r = await cursor.next(); r; r = await cursor.next()) rows.push(r);
  await reader.close();
  console.log(`s3://${bucket}/${key} ->`, rows);
  if (rows.length !== records) throw new Error("Cantidad de filas no coincide");

  // 2. batch_control y pedidos (Lambda B los escribe en una transacción tras subir a S3)
  let bc: any[] = [];
  for (let i = 0; i < 15 && bc.length === 0; i++) {
    bc = await withDb(async (db) => (await db.query("SELECT * FROM batch_control WHERE id = $1", [batchId])).rows);
    if (bc.length === 0) await sleep(1000);
  }
  console.log("batch_control:", bc);
  if (bc.length !== 1 || bc[0].status !== "SENT" || bc[0].file_name !== key ||
      bc[0].records !== records || bc[0].processed_at !== null)
    throw new Error("batch_control no refleja el lote procesado");

  const states = await withDb(async (db) =>
    (await db.query("SELECT status, count(*)::int n FROM orders WHERE id IN (1,2,3) GROUP BY status")).rows);
  console.log("Estado de los pedidos:", states);
  if (states.length !== 1 || states[0].status !== "SENT" || states[0].n !== records)
    throw new Error("Los pedidos exportados deberían estar en SENT");

  // 3. Segunda invocación: ya no hay nada pendiente, no debe generar lote ni archivo
  const second = await invokeA();
  console.log("Lambda A (2ª invocación):", second);
  await sleep(4000);
  if (second.records !== 0 || second.batchId !== null) throw new Error("La 2ª invocación volvió a exportar pedidos");
  if ((await batchCount()) !== before + 1) throw new Error("Se creó un lote duplicado");

  console.log("\nE2E OK");
}
main().catch((e) => { console.error("E2E FALLÓ:", e); process.exit(1); });
