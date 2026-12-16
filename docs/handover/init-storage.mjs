import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const repo = path.resolve(process.argv[2] || '.');
const env = Object.fromEntries(fs.readFileSync(path.join(repo, '.env'), 'utf8').split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => { const i = line.indexOf('='); return [line.slice(0,i), line.slice(i+1)]; }));
const db = new URL(env.DATABASE_URL);
if (db.hostname !== '127.0.0.1' || db.port !== '15434' || db.pathname !== '/mymuse_dev'
  || env.MINIO_ENDPOINT !== '127.0.0.1:19004' || env.MINIO_BUCKET !== 'escort-media') throw Error('Only the local handover stack is accepted');
const req = createRequire(path.join(repo, 'apps/api/package.json'));
const {S3Client, CreateBucketCommand, PutBucketPolicyCommand} = req('@aws-sdk/client-s3');
const s3 = new S3Client({endpoint: 'http://127.0.0.1:19004', region: 'us-east-1', forcePathStyle: true,
  credentials: {accessKeyId: env.MINIO_ACCESS_KEY, secretAccessKey: env.MINIO_SECRET_KEY}});
try { await s3.send(new CreateBucketCommand({Bucket: 'escort-media'})); }
catch (error) { if (!['BucketAlreadyOwnedByYou','BucketAlreadyExists'].includes(error.name)) throw error; }
await s3.send(new PutBucketPolicyCommand({Bucket: 'escort-media', Policy: JSON.stringify({Version: '2012-10-17', Statement: [
  {Effect: 'Allow', Principal: '*', Action: ['s3:GetObject'], Resource: ['arn:aws:s3:::escort-media/*']},
]})}));
s3.destroy();

// CORS для прямой загрузки из браузера (presigned PUT). Отправляем явный XML + Content-MD5,
// чтобы конфигурация принималась и MinIO, и RustFS (который строго проверяет тело PutBucketCors).
const crypto = req('node:crypto');
const {SignatureV4} = req('@smithy/signature-v4');
const {Sha256} = req('@aws-crypto/sha256-js');
const corsXml = '<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>'
  + '<AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod>'
  + '<AllowedMethod>POST</AllowedMethod><AllowedMethod>DELETE</AllowedMethod><AllowedMethod>HEAD</AllowedMethod>'
  + '<AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>';
const corsBody = Buffer.from(corsXml);
const signer = new SignatureV4({
  service: 's3', region: 'us-east-1', sha256: Sha256,
  credentials: {accessKeyId: env.MINIO_ACCESS_KEY, secretAccessKey: env.MINIO_SECRET_KEY},
});
const signedCors = await signer.sign({
  method: 'PUT', hostname: env.MINIO_ENDPOINT, path: `/${env.MINIO_BUCKET}`, query: {cors: ''},
  headers: {host: env.MINIO_ENDPOINT, 'content-type': 'application/xml', 'content-md5': crypto.createHash('md5').update(corsBody).digest('base64')},
  body: corsBody,
});
const corsRes = await fetch(`http://${env.MINIO_ENDPOINT}/${env.MINIO_BUCKET}?cors`, {method: 'PUT', headers: signedCors.headers, body: corsBody});
if (!corsRes.ok) throw Error(`PutBucketCors failed: HTTP ${corsRes.status}`);
console.log('Local upload bucket CORS is ready.');
console.log('Local upload bucket is ready. No production object store was contacted.');
