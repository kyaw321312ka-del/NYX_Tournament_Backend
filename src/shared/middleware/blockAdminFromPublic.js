const HttpError = require('../errors/HttpError');

function createBlockAdminFromPublic(prisma, authenticate) {
    return (req, res, next) => {
        if (!req.get('authorization')) {
            return next();
        }

        return authenticate(req, res, async (error) => {
            if (error) return next(error);

            try {
                const user = await prisma.user.findUnique({
                    where: { id: req.auth.userId },
                    select: { role: { select: { name: true } } },
                });
                if (user?.role.name === 'admin') {
                    return next(new HttpError(
                        403,
                        'Administrators cannot access public player routes.',
                    ));
                }
                return next();
            } catch (guardError) {
                return next(guardError);
            }
        });
    };
}

module.exports = createBlockAdminFromPublic;
