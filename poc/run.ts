// PoC end-to-end sobre LocalStack: Postgres -> Lambda A -> SQS -> Lambda B -> Parquet -> S3
import {
  S3Client, CreateBucketCommand, ListObjectsV2Command, GetObjectCommand,
} from "@aws-sdk/client-s3";
import {
  SQSClient, CreateQueueCommand, ReceiveMessageCommand, DeleteMessageCommand,
} from "@aws-sdk/client-sqs";
import fs from "fs";
import os from "os";
import path from "path";
import parquet from "parquetjs-lite";
import { withDb, resetOrders } from "./db";

async function main() {
  await resetOrders();
  const s3 = new S3Client({ forcePathStyle: true });
  const sqs = new SQSClient({});

  // 1. "Despliegue" mínimo de la infraestructura en LocalStack
  await s3.send(new CreateBucketCommand({ Bucket: process.env.TARGET_BUCKET! }));
  const { QueueUrl } = await sqs.send(new CreateQueueCommand({ QueueName: "pen-batches" }));
  process.env.QUEUE_URL = QueueUrl;
  console.log("Infra lista:", process.env.TARGET_BUCKET, QueueUrl);

  // Import dinámico: los handlers leen process.env al cargarse
  const { handler: lambdaA } = await import("../src/lambda-a/handler.js");
  const { handler: lambdaB } = await import("../src/lambda-b/handler.js");

  // 2. Lambda A: Postgres -> SQS
  const resA = await lambdaA();
  console.log("Lambda A:", resA);

  // 3. SQS dispara Lambda B (se simula el event source mapping)
  const msgs = await sqs.send(new ReceiveMessageCommand({
    QueueUrl, MaxNumberOfMessages: 10, WaitTimeSeconds: 5,
  }));
  if (!msgs.Messages?.length) throw new Error("No llegó ningún mensaje a SQS");
  await lambdaB({ Records: msgs.Messages.map((m) => ({ body: m.Body })) });
  for (const m of msgs.Messages)
    await sqs.send(new DeleteMessageCommand({ QueueUrl, ReceiptHandle: m.ReceiptHandle! }));

  // 4. Verificar S3 y leer el parquet de vuelta
  const list = await s3.send(new ListObjectsV2Command({
    Bucket: process.env.TARGET_BUCKET!, Prefix: "exports/",
  }));
  const key = list.Contents?.[0]?.Key;
  if (!key) throw new Error("No se encontró el parquet en S3");
  const obj = await s3.send(new GetObjectCommand({ Bucket: process.env.TARGET_BUCKET!, Key: key }));
  const tmp = path.join(os.tmpdir(), "poc-readback.parquet");
  fs.writeFileSync(tmp, Buffer.from(await obj.Body!.transformToByteArray()));

  const reader = await parquet.ParquetReader.openFile(tmp);
  const cursor = reader.getCursor();
  const rows: any[] = [];
  for (let r = await cursor.next(); r; r = await cursor.next()) rows.push(r);
  await reader.close();

  console.log(`s3://${process.env.TARGET_BUCKET}/${key} ->`, rows);
  if (rows.length !== JSON.parse(resA.body).records) throw new Error("Cantidad de filas no coincide");
  const notSent = await withDb(async (db) =>
    Number((await db.query("SELECT count(*) FROM orders WHERE id IN (1,2,3) AND status <> 'SENT'")).rows[0].count));
  if (notSent !== 0) throw new Error(`${notSent} pedidos no quedaron en SENT`);

  console.log("\nPoC OK");
  process.exit(0);
}

main().catch((e) => { console.error("PoC FALLÓ:", e); process.exit(1); });
