import {
 PutObjectCommand,
 S3Client
}
from "@aws-sdk/client-s3";

import fs from "fs";

const s3 = new S3Client({ forcePathStyle: !!process.env.AWS_ENDPOINT_URL });

export async function uploadFile(
 bucket:string,
 key:string,
 path:string
){

 await s3.send(
   new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fs.createReadStream(path)
   })
 );
}