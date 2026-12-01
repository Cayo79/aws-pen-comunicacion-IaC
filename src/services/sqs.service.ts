import {
 SQSClient,
 SendMessageCommand
}
from "@aws-sdk/client-sqs";

const sqs = new SQSClient({});

export async function sendBatch(batch:any){

 await sqs.send(
   new SendMessageCommand({
      QueueUrl: process.env.QUEUE_URL,
      MessageBody: JSON.stringify(batch)
   })
 );
}