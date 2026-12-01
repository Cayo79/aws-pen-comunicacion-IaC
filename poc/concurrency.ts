// Dos Lambda A simultáneas no deben tomar los mismos pedidos
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { resetOrders } from "./db";

const lambda = new LambdaClient({});
const invoke = async () => {
  const r = await lambda.send(new InvokeCommand({ FunctionName: "pen-lambda-a" }));
  return JSON.parse(JSON.parse(Buffer.from(r.Payload!).toString()).body).records as number;
};

async function main() {
  await resetOrders();
  const res = await Promise.all([invoke(), invoke(), invoke()]);
  const total = res.reduce((a, b) => a + b, 0);
  console.log("Registros tomados por invocación:", res, "total:", total);
  if (total !== 3) throw new Error("Hubo pedidos tomados dos veces o ninguno");
  console.log("Concurrencia OK");
}
main().catch((e) => { console.error(e); process.exit(1); });
