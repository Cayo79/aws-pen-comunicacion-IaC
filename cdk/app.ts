import * as cdk from "aws-cdk-lib";
import { PenComunicacionStack } from "./pen-comunicacion-stack";

const app = new cdk.App();
new PenComunicacionStack(app, "PenComunicacionStack", {
  // Con cdklocal estas variables apuntan a LocalStack; en AWS real se usan las del perfil
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "us-east-1",
  },
});
