'use strict';
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stubModule } = require('./helpers');

const backendDir = path.resolve(__dirname, '..');
const PUBLIC_URL = 'https://pub-test.r2.dev';

process.env.R2_ACCOUNT_ID = 'account';
process.env.R2_ACCESS_KEY_ID = 'key';
process.env.R2_SECRET_ACCESS_KEY = 'secret';
process.env.R2_BUCKET = 'bucket';
process.env.R2_PUBLIC_URL = PUBLIC_URL;

stubModule(path.join(backendDir, 'lib/logger.js'), { info() {}, warn() {}, error() {} });

const sent = [];
const sdkPath = require.resolve('@aws-sdk/client-s3', { paths: [backendDir] });
stubModule(sdkPath, {
  S3Client: class {
    async send(command) {
      sent.push(command);
      return {};
    }
  },
  PutObjectCommand: class {
    constructor(input) {
      this.input = input;
    }
  },
  DeleteObjectsCommand: class {
    constructor(input) {
      this.input = input;
    }
  },
});

delete require.cache[path.join(backendDir, 'lib/r2.js')];
const { deleteImageUrls } = require('../lib/r2');

function deletedKeys() {
  return sent.flatMap(command => command.input.Delete.Objects.map(object => object.Key));
}

test('deleteImageUrls ignora URLs cuyo dominio solo comparte el texto de R2_PUBLIC_URL', async () => {
  sent.length = 0;

  await deleteImageUrls([
    'https://pub-test.r2.dev.evil.com/products/x/800w.webp',
    'https://pub-test.r2.dev-other/products/x/800w.webp',
    'https://evil.com/https://pub-test.r2.dev/products/x/800w.webp',
    'https://pub-test.r2.dev/products/ok/400w.webp',
  ]);

  assert.deepEqual(deletedKeys(), ['products/ok/400w.webp']);
});

test('deleteImageUrls no envía borrados si ninguna URL pertenece al bucket', async () => {
  sent.length = 0;

  await deleteImageUrls([
    'https://pub-test.r2.dev.evil.com/products/x/800w.webp',
    'https://evil.com/products/x/800w.webp',
    'not-a-url',
  ]);

  assert.equal(sent.length, 0);
});

test('deleteImageUrls normaliza R2_PUBLIC_URL con barra final sin generar keys corruptas', async () => {
  sent.length = 0;
  const r2Path = path.join(backendDir, 'lib/r2.js');
  process.env.R2_PUBLIC_URL = `${PUBLIC_URL}/`;
  delete require.cache[r2Path];
  try {
    const { deleteImageUrls: deleteWithSlash } = require('../lib/r2');
    await deleteWithSlash([`${PUBLIC_URL}/products/ok/1200w.webp`]);
    assert.deepEqual(deletedKeys(), ['products/ok/1200w.webp']);
  } finally {
    process.env.R2_PUBLIC_URL = PUBLIC_URL;
    delete require.cache[r2Path];
  }
});
