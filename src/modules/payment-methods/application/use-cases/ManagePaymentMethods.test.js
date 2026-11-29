const test = require('node:test');
const assert = require('node:assert/strict');
const ManagePaymentMethods = require('./ManagePaymentMethods');

test('creates a payment method with an uploaded QR image URL', async () => {
    const calls = [];
    const manage = new ManagePaymentMethods({
        paymentMethodRepository: {
            create: async (input) => {
                calls.push(input);
                return input;
            },
        },
        qrStorage: {
            save: async (buffer) => {
                assert.deepEqual(buffer, Buffer.from('qr'));
                return '/uploads/payment-method-qrs/qr.png';
            },
            remove: async () => {},
        },
    });

    const method = await manage.create({
        paymentMethodName: 'K Pay',
        accountName: 'NYX',
        accountNumber: '09XXXX',
    }, { buffer: Buffer.from('qr') });

    assert.equal(method.qrImageUrl, '/uploads/payment-method-qrs/qr.png');
    assert.equal(calls.length, 1);
});

test('removes a newly uploaded QR image if creating the method fails', async () => {
    const removed = [];
    const manage = new ManagePaymentMethods({
        paymentMethodRepository: { create: async () => { throw new Error('database unavailable'); } },
        qrStorage: {
            save: async () => '/uploads/payment-method-qrs/new.png',
            remove: async (url) => removed.push(url),
        },
    });

    await assert.rejects(manage.create({}, { buffer: Buffer.from('qr') }), /database unavailable/);
    assert.deepEqual(removed, ['/uploads/payment-method-qrs/new.png']);
});

test('replaces an existing QR image and removes the old file after update', async () => {
    const removed = [];
    const manage = new ManagePaymentMethods({
        paymentMethodRepository: {
            findById: async () => ({ qrImageUrl: '/uploads/payment-method-qrs/old.png' }),
            update: async (_id, input) => input,
        },
        qrStorage: {
            save: async () => '/uploads/payment-method-qrs/new.png',
            remove: async (url) => removed.push(url),
        },
    });

    const method = await manage.update(4, { accountName: 'New name' }, {
        buffer: Buffer.from('qr'),
    });

    assert.equal(method.qrImageUrl, '/uploads/payment-method-qrs/new.png');
    assert.deepEqual(removed, ['/uploads/payment-method-qrs/old.png']);
});

test('keeps the existing QR image when an update has no uploaded file', async () => {
    let updatedInput;
    const manage = new ManagePaymentMethods({
        paymentMethodRepository: {
            update: async (_id, input) => {
                updatedInput = input;
                return { ...input, qrImageUrl: '/uploads/payment-method-qrs/current.png' };
            },
        },
        qrStorage: {
            save: async () => assert.fail('No QR image should be saved.'),
            remove: async () => assert.fail('The current QR image should be preserved.'),
        },
    });

    const method = await manage.update(4, { accountNumber: '09YYYY' });

    assert.deepEqual(updatedInput, { accountNumber: '09YYYY' });
    assert.equal(method.qrImageUrl, '/uploads/payment-method-qrs/current.png');
});
