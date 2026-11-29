const multer = require('multer');
const HttpError = require('../../../../shared/errors/HttpError');

const parseMultipart = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
    },
}).single('qrImage');

function parsePaymentMethodQr(req, res, next) {
    if (!req.is('multipart/form-data')) {
        return next();
    }

    return parseMultipart(req, res, (error) => {
        if (error) {
            if (error instanceof multer.MulterError) {
                const statusCode = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
                const message = error.code === 'LIMIT_FILE_SIZE'
                    ? 'QR image must be 5 MB or smaller.'
                    : 'Invalid QR image upload.';
                return next(new HttpError(statusCode, message));
            }
            return next(error);
        }

        if (req.file) {
            req.body = req.body || {};
            req.body.qrImage = true;
        }
        return next();
    });
}

module.exports = parsePaymentMethodQr;
