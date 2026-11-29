const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const LocalPaymentMethodQrStorage = require('./LocalPaymentMethodQrStorage');

async function createStorage(t) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nyx-payment-method-qrs-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    return new LocalPaymentMethodQrStorage({ directory });
}

test('stores valid QR images with generated public URLs', async (t) => {
    const storage = await createStorage(t);
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const url = await storage.save(image);

    assert.match(url, /^\/uploads\/payment-method-qrs\/[\da-f-]+\.png$/i);
    assert.deepEqual(await fs.readFile(path.join(storage.directory, path.basename(url))), image);
});

test('rejects empty or unsupported QR image data', async (t) => {
    const storage = await createStorage(t);

    await assert.rejects(storage.save(Buffer.alloc(0)), { statusCode: 400 });
    await assert.rejects(storage.save(Buffer.from('not an image')), { statusCode: 415 });
});

test('removes only generated files in the QR image directory', async (t) => {
    const storage = await createStorage(t);
    const url = await storage.save(Buffer.from([0xff, 0xd8, 0xff, 0x00]));
    const filePath = path.join(storage.directory, path.basename(url));

    await storage.remove('/uploads/payment-method-qrs/../../private.jpg');
    assert.equal(await fs.access(filePath).then(() => true), true);

    await storage.remove(url);
    await assert.rejects(fs.access(filePath), { code: 'ENOENT' });
});
