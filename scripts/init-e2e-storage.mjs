#!/usr/bin/env node
/**
 * Инициализация одноразового S3-бакета для E2E в CI (RustFS / MinIO):
 * создаёт бакет, открывает публичное чтение объектов и CORS для presigned PUT из браузера.
 * Использует зависимости уже установленного @escort/api — ничего дополнительно ставить не нужно.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'apps/api/package.json'));
const { S3Client, CreateBucketCommand, PutBucketPolicyCommand } = require('@aws-sdk/client-s3');
const { SignatureV4 } = require('@smithy/signature-v4');
const { Sha256 } = require('@aws-crypto/sha256-js');

const endpoint = process.env.MINIO_ENDPOINT || '127.0.0.1:19004';
const bucket = process.env.MINIO_BUCKET || 'escort-media';
const accessKeyId = process.env.MINIO_ACCESS_KEY;
const secretAccessKey = process.env.MINIO_SECRET_KEY;
if (!accessKeyId || !secretAccessKey) throw new Error('MINIO_ACCESS_KEY and MINIO_SECRET_KEY are required');

const credentials = { accessKeyId, secretAccessKey };
const s3 = new S3Client({ endpoint: `http://${endpoint}`, region: 'us-east-1', forcePathStyle: true, credentials });

try {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
} catch (error) {
  if (!['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(error.name)) throw error;
}
await s3.send(new PutBucketPolicyCommand({
  Bucket: bucket,
  Policy: JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: '*', Action: ['s3:GetObject'], Resource: [`arn:aws:s3:::${bucket}/*`] }],
  }),
}));
s3.destroy();

// Явный XML + Content-MD5 принимается и RustFS (строгая проверка тела PutBucketCors), и MinIO.
const corsXml = '<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>'
  + '<AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod>'
  + '<AllowedMethod>POST</AllowedMethod><AllowedMethod>DELETE</AllowedMethod><AllowedMethod>HEAD</AllowedMethod>'
  + '<AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>';
const corsBody = Buffer.from(corsXml);
const signer = new SignatureV4({ service: 's3', region: 'us-east-1', sha256: Sha256, credentials });
const signedCors = await signer.sign({
  method: 'PUT',
  hostname: endpoint,
  path: `/${bucket}`,
  query: { cors: '' },
  headers: { host: endpoint, 'content-type': 'application/xml', 'content-md5': crypto.createHash('md5').update(corsBody).digest('base64') },
  body: corsBody,
});
const corsRes = await fetch(`http://${endpoint}/${bucket}?cors`, { method: 'PUT', headers: signedCors.headers, body: corsBody });
if (!corsRes.ok) throw new Error(`PutBucketCors failed: HTTP ${corsRes.status}`);
console.log(`E2E bucket "${bucket}" and CORS are ready at ${endpoint}`);
