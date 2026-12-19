'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stubModule } = require('./helpers');

stubModule(path.resolve(__dirname, '../middleware/auth.js'), (req, res, next) => next());
stubModule(path.resolve(__dirname, '../lib/logger.js'), { info() {}, warn() {}, error() {} });
stubModule(path.resolve(__dirname, '../lib/r2.js'), {
  uploadVariants: async () => ({ variants: [], primaryUrl: '' }),
  deleteImageUrls: async () => {},
});

const imagesPath = path.resolve(__dirname, '../routes/images.js');
delete require.cache[imagesPath];
const imagesRouter = require(imagesPath);

function postMultipart(buffer, { filename = 'test.jpg', contentType = 'image/jpeg' } = {}) {
  return new Promise((resolve, reject) => {
    const webApp = express();
    webApp.use('/api/images', imagesRouter);
    const server = webApp.listen(0, () => {
      const boundary = '----LCAppSecurityTestBoundary';
      const head = Buffer.from(
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
        `Content-Type: ${contentType}\r\n\r\n`
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      const body = Buffer.concat([head, buffer, tail]);

      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path: '/api/images',
          method: 'POST',
          headers: {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': body.length,
          },
        },
        res => {
          let raw = '';
          res.on('data', chunk => { raw += chunk; });
          res.on('end', () => {
            server.close();
            let json = null;
            try { json = JSON.parse(raw); } catch { /* no-op */ }
            resolve({ status: res.statusCode, body: json });
          });
        }
      );
      req.on('error', err => {
        server.close();
        reject(err);
      });
      req.end(body);
    });
  });
}

test('POST /api/images rechaza con 400 un archivo sin magic bytes de imagen', async () => {
  const res = await postMultipart(Buffer.from('esto no es una imagen'), { contentType: 'image/jpeg' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /Archivo de imagen inválido/i);
});

test('POST /api/images rechaza con 400 un MIME falsificado', async () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const res = await postMultipart(pngHeader, { contentType: 'image/jpeg' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /Archivo de imagen inválido/i);
});

test('POST /api/images rechaza con 400 una imagen corrupta con magic bytes válidos', async () => {
  const corruptJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0x02, 0x03]);
  const res = await postMultipart(corruptJpeg, { contentType: 'image/jpeg' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /No se pudo procesar la imagen|inválido/i);
});
