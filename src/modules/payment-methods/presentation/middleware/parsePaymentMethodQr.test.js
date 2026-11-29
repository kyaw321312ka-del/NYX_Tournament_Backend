const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const parsePaymentMethodQr = require('./parsePaymentMethodQr');

test('parses payment method form fields and the optional QR image upload', async (t) => {
    const app = express();
    app.use(express.json());
    app.post('/payment-methods', parsePaymentMethodQr, (req, res) => res.json({
        body: req.body,
        fileName: req.file?.originalname,
        fileBytes: req.file?.buffer.toString('hex'),
    }));
    app.use((error, req, res, next) => {
        res.status(error.statusCode ?? 500).json({ message: error.message });
    });

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const form = new FormData();
    form.set('paymentMethodName', 'K Pay');
    form.set('accountName', 'NYX');
    form.set('accountNumber', '09XXXX');
    form.set('qrImage', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47])], {
        type: 'image/png',
    }), 'qr.png');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/payment-methods`, {
        method: 'POST',
        body: form,
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        body: {
            paymentMethodName: 'K Pay',
            accountName: 'NYX',
            accountNumber: '09XXXX',
            qrImage: true,
        },
        fileName: 'qr.png',
        fileBytes: '89504e47',
    });
});
