import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import * as apigw from "aws-cdk-lib/aws-apigateway";
import * as path from "path";

const MAX_RECEIVE_COUNT = 3;

export class PenComunicacionStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Conexión a BD: en la PoC viene del host (Postgres en Docker); en real, usar Secrets Manager + VPC
    const dbHost = this.node.tryGetContext("dbHost") ?? "host.docker.internal";
    const dbPort = this.node.tryGetContext("dbPort") ?? "5433";

    const bucket = new s3.Bucket(this, "ExportBucket", {
      bucketName: "pen-export",
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: false,
    });

    const dlq = new sqs.Queue(this, "BatchDlq", { queueName: "pen-batches-dlq" });
    const queue = new sqs.Queue(this, "BatchQueue", {
      queueName: "pen-batches",
      visibilityTimeout: cdk.Duration.seconds(180), // >= timeout de Lambda B
      deadLetterQueue: { queue: dlq, maxReceiveCount: MAX_RECEIVE_COUNT },
    });

    const common = {
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      bundling: { minify: false, sourceMap: false },
    };

    const dbEnv = {
      DB_HOST: dbHost,
      DB_PORT: dbPort,
      DB_USER: "poc",
      DB_PASSWORD: "poc",
      DB_NAME: "pen",
    };

    const lambdaA = new NodejsFunction(this, "LambdaA", {
      ...common,
      functionName: "pen-lambda-a",
      entry: path.join(__dirname, "../src/lambda-a/handler.ts"),
      timeout: cdk.Duration.seconds(60),
      environment: {
        QUEUE_URL: queue.queueUrl,
        ...dbEnv,
      },
    });
    queue.grantSendMessages(lambdaA);

    const lambdaB = new NodejsFunction(this, "LambdaB", {
      ...common,
      functionName: "pen-lambda-b",
      entry: path.join(__dirname, "../src/lambda-b/handler.ts"),
      timeout: cdk.Duration.seconds(120),
      environment: { TARGET_BUCKET: bucket.bucketName, MAX_RECEIVE_COUNT: String(MAX_RECEIVE_COUNT), ...dbEnv },
    });
    bucket.grantPut(lambdaB);
    lambdaB.addEventSource(new SqsEventSource(queue, { batchSize: 1 }));

    // API REST: POST /batches dispara Lambda A. Protegida con API key + plan de uso.
    const api = new apigw.RestApi(this, "BatchApi", {
      restApiName: "pen-batch-api",
      deployOptions: { stageName: "v1" },
    });
    const batches = api.root.addResource("batches");
    batches.addMethod("POST", new apigw.LambdaIntegration(lambdaA), { apiKeyRequired: true });

    const apiKey = api.addApiKey("BatchApiKey", { apiKeyName: "pen-batch-key" });
    api
      .addUsagePlan("BatchUsagePlan", {
        name: "pen-batch-plan",
        throttle: { rateLimit: 5, burstLimit: 10 },
        apiStages: [{ api, stage: api.deploymentStage }],
      })
      .addApiKey(apiKey);

    new cdk.CfnOutput(this, "ApiUrl", { value: api.url });
    new cdk.CfnOutput(this, "ApiKeyId", { value: apiKey.keyId });
    new cdk.CfnOutput(this, "BucketName", { value: bucket.bucketName });
    new cdk.CfnOutput(this, "QueueUrl", { value: queue.queueUrl });
    new cdk.CfnOutput(this, "LambdaAName", { value: lambdaA.functionName });
  }
}
