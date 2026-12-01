# aws-pen-comunicacion-IaC

Flujo batch de pedidos sobre AWS, definido con **AWS CDK** (TypeScript):

```
Cliente ──POST /v1/batches──▶ API Gateway ──▶ Lambda A ──▶ SQS ──▶ Lambda B ──▶ S3 (Parquet)
                                               │                                  
                                               └─ toma pedidos CREATED de PostgreSQL (→ QUEUED)
```

| Componente | Descripción |
|---|---|
| `src/lambda-a` | Toma los pedidos `CREATED` (los marca `QUEUED`, join con clientes y productos) y envía un lote a SQS. |
| `src/lambda-b` | Consume el lote de SQS, genera un Parquet, lo sube a `s3://<bucket>/exports/<batchId>.parquet` y marca los pedidos `SENT`. |
| `cdk/` | Stack: bucket S3, cola SQS + DLQ, ambas Lambdas, mapeo SQS→Lambda B y API REST con API key. |
| `src/entities` | Entidades TypeORM: `Customer`, `Product`, `Order`, `Batch` (`batch_control`). |
| `poc/` | Semilla SQL y scripts de prueba contra LocalStack. |

---

## 1. Prueba de concepto local (LocalStack)

### Requisitos
- Node.js 20+ (probado con 24)
- Docker Desktop en ejecución
- AWS CLI (opcional, solo para inspeccionar recursos y obtener la API key)

### Pasos

```bash
npm install

npm run infra:up        # LocalStack (puerto 4566) + PostgreSQL (puerto 5433) con datos de ejemplo
```

Las credenciales de LocalStack son ficticias, pero CDK las exige en el entorno.

PowerShell:
```powershell
$env:AWS_ACCESS_KEY_ID="test"; $env:AWS_SECRET_ACCESS_KEY="test"
$env:AWS_REGION="us-east-1"; $env:AWS_DEFAULT_REGION="us-east-1"
```
Bash:
```bash
export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
```

```bash
npm run cdk:bootstrap   # solo la primera vez por cada LocalStack nuevo
npm run cdk:deploy      # empaqueta con esbuild y despliega el stack
npm run poc:e2e         # invoca Lambda A y verifica el Parquet en S3
```

Salida esperada: `E2E OK` con las 3 filas de los pedidos `CREATED`.

### Probar la API

```bash
EP=http://localhost:4566
KEY=$(aws --endpoint-url $EP apigateway get-api-keys --include-values \
      --query "items[?name=='pen-batch-key'].value|[0]" --output text)
API=$(aws --endpoint-url $EP apigateway get-rest-apis \
      --query "items[?name=='pen-batch-api'].id|[0]" --output text)

curl -X POST -H "x-api-key: $KEY" \
  "http://$API.execute-api.localhost.localstack.cloud:4566/v1/batches"
# {"batchId":"...","records":3}

aws --endpoint-url $EP s3 ls s3://pen-export/exports/
```
Sin el header `x-api-key` la API responde `403`.

### Otros scripts

| Script | Uso |
|---|---|
| `npm run poc:e2e` / `poc:local` | Ambos dejan los 3 pedidos de ejemplo de nuevo en `CREATED` antes de ejecutar, para ser repetibles. |
| `npm run poc:error` | Simula el fallo de Lambda B: con intentos pendientes los pedidos siguen `QUEUED`; en el último intento quedan `ERROR`. |
| `npm run poc:concurrency` | Lanza 3 Lambda A en paralelo y verifica que ningún pedido se tome dos veces. |
| `npm run poc:local` | Ejecuta los handlers como funciones Node locales (sin desplegar Lambdas), solo contra S3/SQS/Postgres de LocalStack. Útil para depurar. |
| `npm run cdk:synth` | Genera la plantilla CloudFormation. |
| `npm run infra:down` | Elimina contenedores y datos. |

### Notas de la PoC
- Las Lambdas alcanzan Postgres por `host.docker.internal:5433`. En Linux, `docker-compose.yml` ya incluye el `extra_hosts` necesario.
- `cdklocal` está marcado como obsoleto por LocalStack (reemplazo: `lstk cdk`). Funciona, pero conviene migrarlo.
- `poc/seed.sql` solo corre al crear el volumen de Postgres; para reiniciar los datos usa `npm run infra:down`.
- Si algo falla, los mensajes que superan 3 reintentos quedan en la cola `pen-batches-dlq`.

---

## 2. Despliegue en AWS real

> El stack actual está pensado para la PoC. **Los puntos marcados con ⚠️ deben resolverse antes de desplegar en una cuenta real.**

### Requisitos previos
1. Cuenta AWS y credenciales con permisos para CloudFormation, IAM, S3, SQS, Lambda y API Gateway (perfil de AWS CLI o SSO).
2. Node.js 20+ y `npm install`.
3. Una base de datos PostgreSQL accesible desde las Lambdas (típicamente RDS en una VPC).

### Qué configurar

| # | Tema | Qué hacer |
|---|---|---|
| 1 | ⚠️ **Nombre del bucket** | `pen-export` está fijo en `cdk/pen-comunicacion-stack.ts` y los nombres de S3 son únicos a nivel global. Cambiarlo (p. ej. `pen-export-<cuenta>-<región>`) o quitar `bucketName` para que CDK genere uno. |
| 2 | ⚠️ **Credenciales de BD** | `DB_USER`/`DB_PASSWORD`/`DB_NAME` están en texto plano en el stack. Guardarlas en **Secrets Manager** y que Lambda A las lea (o inyectarlas con `secret.secretValueFromJson`). |
| 3 | ⚠️ **Red (VPC)** | Lambda A **y Lambda B** necesitan llegar a la BD (B registra el lote en `batch_control`): agregar `vpc`, `vpcSubnets` y `securityGroups` a `LambdaA` y permitir su acceso en el security group de RDS. Si queda en VPC privada, Lambda A necesita un VPC endpoint (o NAT) para llegar a SQS. |
| 4 | ⚠️ **SSL a RDS** | `src/infrastructure/datasource.ts` no define `ssl`. Si RDS exige SSL (`rds.force_ssl`), agregar `ssl: { rejectUnauthorized: true }` con el bundle de certificados de RDS. |
| 5 | **Host y puerto de BD** | Se pasan por contexto de CDK: `-c dbHost=<endpoint-rds> -c dbPort=5432`. Los valores por defecto (`host.docker.internal`, `5433`) solo sirven en local. |
| 6 | **Región / cuenta** | `cdk/app.ts` usa `CDK_DEFAULT_ACCOUNT` y `CDK_DEFAULT_REGION`, que toma del perfil activo. |
| 7 | **Autenticación de la API** | Hoy usa API key + plan de uso (5 req/s). Para producción considerar IAM, Cognito o un authorizer Lambda; la API key sola no es una autenticación fuerte. |
| 8 | **Esquema de BD** | Crear las tablas (`customers`, `products`, `orders`, `batch_control`); la referencia está en `poc/seed.sql` y `src/infrastructure/sql/create-table.sql`. No incluir los datos de ejemplo. |
| 9 | **Políticas de borrado** | El bucket tiene `RemovalPolicy.DESTROY`. En producción usar `RETAIN`. |
| 10 | **Monitoreo** | No hay alarmas. Se recomienda alarma sobre mensajes en la DLQ y errores de Lambda. |

### Comandos

```bash
# Autenticarse (ejemplo con SSO)
aws sso login --profile <perfil>
export AWS_PROFILE=<perfil>

# Una sola vez por cuenta/región
npx cdk bootstrap

# Revisar y desplegar
npx cdk synth
npx cdk deploy -c dbHost=<endpoint-rds> -c dbPort=5432
```

Los *outputs* del despliegue incluyen `ApiUrl`, `ApiKeyId`, `BucketName`, `QueueUrl` y `LambdaAName`. El valor de la API key se obtiene con:

```bash
aws apigateway get-api-key --api-key <ApiKeyId> --include-value --query value --output text
```

Prueba:
```bash
curl -X POST -H "x-api-key: <valor>" "<ApiUrl>batches"
```

Para eliminar todo: `npx cdk destroy`.

## Ciclo de vida de los pedidos

Solo se exportan los pedidos en `CREATED`. Cada paso lo hace un actor distinto:

```
CREATED ──Lambda A──▶ QUEUED ──Lambda B (archivo en S3)──▶ SENT ──proceso externo──▶ PROCESSED
                         │                                   │                          └──▶ ERROR
                         └─ si falla el envío a SQS: vuelve a CREATED
                                  └─ si Lambda B agota reintentos: ERROR
```

| Transición | Quién | Detalle |
|---|---|---|
| `CREATED → QUEUED` | Lambda A | Una sola sentencia SQL atómica (`UPDATE … RETURNING`). Si hay varias Lambda A en paralelo, cada pedido lo toma solo una (probado con `npm run poc:concurrency`). |
| `QUEUED → CREATED` | Lambda A | Solo si falla el envío a SQS, para que el pedido no quede atrapado. |
| `QUEUED → SENT` | Lambda B | Después de subir el Parquet a S3, en la misma transacción que `batch_control`. |
| `QUEUED → ERROR` | Lambda B | En el último intento de SQS (`maxReceiveCount` = 3), antes de que el mensaje pase a la DLQ. |
| `SENT → PROCESSED` / `ERROR` | **Proceso externo** | No forma parte de este repositorio (ver contrato abajo). |

Si no hay pedidos en `CREATED`, Lambda A responde `{"batchId":null,"records":0}` y no genera lote ni archivo.

### Contrato con el proceso externo

El proceso que consume el Parquet de S3 debe informar el resultado actualizando la BD, usando el `batchId` del nombre del archivo y los ids de los pedidos:

```sql
-- Procesado correctamente
UPDATE orders       SET status = 'PROCESSED', updated_at = now() WHERE id IN (...) AND status = 'SENT';
UPDATE batch_control SET status = 'PROCESSED', processed_at = now() WHERE id = '<batchId>';

-- Falló
UPDATE orders       SET status = 'ERROR', updated_at = now() WHERE id IN (...) AND status = 'SENT';
UPDATE batch_control SET status = 'ERROR', processed_at = now() WHERE id = '<batchId>';
```

## Control de lotes (`batch_control`)

Lambda B registra (upsert por `id`) una fila cuando termina de subir el Parquet:

| Columna | Valor |
|---|---|
| `id` | `batchId` del mensaje |
| `file_name` | clave en S3, p. ej. `exports/<batchId>.parquet` (`NULL` si el lote terminó en `ERROR`) |
| `status` | `SENT` (archivo en S3), o `ERROR` si Lambda B agotó los reintentos |
| `records` | cantidad de filas del archivo |
| `created_at` | fecha de creación del lote (Lambda A) |
| `processed_at` | `NULL` hasta que el proceso externo informa `PROCESSED` o `ERROR` |

El registro es idempotente ante reintentos de SQS. Si falla, el mensaje se reintenta y, tras 3 intentos, pasa a la DLQ.

## Pendientes conocidos
- **Pedidos huérfanos en `QUEUED`:** si Lambda A se cae entre marcar `QUEUED` y enviar a SQS (timeout, corte), esos pedidos quedan en `QUEUED` sin lote. Conviene un job periódico que devuelva a `CREATED` los `QUEUED` con `updated_at` antiguo (p. ej. > 15 min) y sin fila en `batch_control`. Lo mismo para mensajes que llegan a la DLQ sin haber pasado por el estado `ERROR`.
- Lambda A envía todos los pedidos `CREATED` en un solo mensaje SQS (límite de 256 KB); con volúmenes altos habrá que paginar en varios lotes.
- `src/infrastructure/sql/estados` lista los estados del lote (`CREATED`, `SENT`, `PROCESSED`, `ERROR`); los estados de pedidos viven en el enum `OrderStatus` (incluye `QUEUED`).
