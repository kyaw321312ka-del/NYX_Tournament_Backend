const { createHash } = require('node:crypto');
const HttpError = require('../errors/HttpError');

function stableStringify(value) {
    if (Array.isArray(value)) {
        return `[${value.map(stableStringify).join(',')}]`;
    }
    if (value && typeof value === 'object') {
        return `{${Object.keys(value).sort().map((key) => (
            `${JSON.stringify(key)}:${stableStringify(value[key])}`
        )).join(',')}}`;
    }
    return JSON.stringify(value);
}

function createIdempotencyMiddleware() {
    return (req, res, next) => {
        const key = req.get('Idempotency-Key');
        if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
            return next(new HttpError(400, 'A valid Idempotency-Key header is required.'));
        }

        const requestHash = createHash('sha256')
            .update(stableStringify({
                method: req.method,
                path: req.originalUrl.split('?')[0],
                body: req.validatedBody ?? req.body ?? {},
                file: req.file?.buffer
                    ? createHash('sha256').update(req.file.buffer).digest('hex')
                    : null,
            }))
            .digest('hex');
        req.idempotency = { key, requestHash };
        return next();
    };
}

module.exports = createIdempotencyMiddleware;
