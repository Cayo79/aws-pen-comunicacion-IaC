import os from "os";
import { join } from "path";
import { generateParquet } from "../services/parquet.service";
import { uploadFile } from "../services/s3.service";
import {
  registerSentBatch,
  registerFailedBatch,
  SentBatch
} from "../repositories/BatchRepository";

// Debe coincidir con maxReceiveCount de la cola (ver stack CDK)
const MAX_RECEIVE_COUNT = Number(process.env.MAX_RECEIVE_COUNT ?? 3);

function toRecord(batch:any, fileName:string|null): SentBatch {
 return {
     batchId: batch.batchId,
     createdAt: batch.createdAt,
     records: batch.records.length,
     fileName,
     orderIds: batch.records.map((r:any) => r.id)
 };
}

async function processBatch(batch:any){

 const path=
   join(os.tmpdir(), `${batch.batchId}.parquet`);

 await generateParquet(
     batch.records,
     path
 );

 const key = `exports/${batch.batchId}.parquet`;

 await uploadFile(
     process.env.TARGET_BUCKET!,
     key,
     path
 );

 // Solo tras subir a S3: batch_control -> SENT y pedidos QUEUED -> SENT
 await registerSentBatch(toRecord(batch, key));
}

export const handler = async(event:any)=>{

   for(const record of event.Records){

      const payload =
         JSON.parse(record.body);

      try {
         await processBatch(payload);
      } catch (err) {
         // En el último intento (el siguiente fallo iría a la DLQ) se deja el lote en ERROR
         const attempt = Number(record.attributes?.ApproximateReceiveCount ?? 1);
         if (attempt >= MAX_RECEIVE_COUNT) {
            try { await registerFailedBatch(toRecord(payload, null)); }
            catch (e) { console.error("No se pudo registrar el ERROR del lote", e); }
         }
         throw err;   // SQS reintenta o envía a la DLQ
      }
   }
}
