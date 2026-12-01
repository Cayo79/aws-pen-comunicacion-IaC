import parquet from "parquetjs-lite";

export async function generateParquet(
 records:any[],
 path:string
){

 const schema =
 new parquet.ParquetSchema({

   id:{
     type:"INT64"
   },

   customer_name:{
     type:"UTF8"
   },

   product_description:{
     type:"UTF8"
   },

   amount:{
     type:"DOUBLE"
   }
 });

 const writer =
   await parquet.ParquetWriter
     .openFile(schema,path);

 for (const row of records)
    await writer.appendRow(row);

 await writer.close();
}