require('dotenv').config();

const express = require('express');
const path = require('node:path');
const prisma = require('./shared/database/prisma');
const createAuthModule = require('./bootstrap/auth');
const createTournamentModule = require('./bootstrap/tournaments');
const createAgeGroupModule = require('./bootstrap/ageGroups');
const createRegistrationModule = require('./bootstrap/registrations');
const createPaymentMethodModule = require('./bootstrap/paymentMethods');
const createPaymentModule = require('./bootstrap/payments');
const createUserModule = require('./bootstrap/users');
const createDrawModule = require('./bootstrap/draws');
const createContactSupportModule = require('./bootstrap/contactSupport');
const createNotificationModule = require('./bootstrap/notifications');
const createCorsMiddleware = require('./shared/middleware/configureCors');
const metricsMiddleware = require('./shared/middleware/metricsMiddleware');
const metricsHandler = require('./monitoring/metricsHandler');
const errorHandler = require('./shared/middleware/errorHandler');
const notFound = require('./shared/middleware/notFound');

const app = express();
// Passenger forwards requests through one trusted proxy.
app.set('trust proxy', 1);
const authModule = createAuthModule({ prisma });
const notificationModule = createNotificationModule({
    prisma,
    authenticate: authModule.authenticate,
});
const tournamentRoutes = createTournamentModule({
    prisma,
    authenticate: authModule.authenticate,
    notificationService: notificationModule.notificationService,
});
const ageGroupRoutes = createAgeGroupModule({
    prisma,
    authenticate: authModule.authenticate,
});
const registrationRoutes = createRegistrationModule({
    prisma,
    authenticate: authModule.authenticate,
    notificationService: notificationModule.notificationService,
});
const paymentMethodRoutes = createPaymentMethodModule({
    prisma,
    authenticate: authModule.authenticate,
});
const paymentRoutes = createPaymentModule({
    prisma,
    authenticate: authModule.authenticate,
    notificationService: notificationModule.notificationService,
});
const userModule = createUserModule({
    prisma,
    authenticate: authModule.authenticate,
});
const drawRoutes = createDrawModule({
    prisma,
    authenticate: authModule.authenticate,
    notificationService: notificationModule.notificationService,
});
const contactSupportRoutes = createContactSupportModule({
    prisma,
    authenticate: authModule.authenticate,
});

app.use(createCorsMiddleware());
app.use(express.json());
app.get('/metrics', (req, res, next) => {
    const token = process.env.METRICS_TOKEN;
    if (!token || req.get('authorization') !== `Bearer ${token}`) {
        return res.sendStatus(401);
    }
    return next();
}, metricsHandler);
app.use(
    '/uploads/player-profiles',
    express.static(path.resolve(__dirname, '..', 'uploads', 'player-profiles'), {
        dotfiles: 'deny',
        index: false,
        maxAge: '1d',
    }),
);
app.use(
    '/uploads/tournament-banners',
    express.static(path.resolve(__dirname, '..', 'uploads', 'tournament-banners'), {
        dotfiles: 'deny',
        index: false,
        maxAge: '1d',
    }),
);
app.use(
    '/uploads/payment-method-qrs',
    express.static(path.resolve(__dirname, '..', 'uploads', 'payment-method-qrs'), {
        dotfiles: 'deny',
        index: false,
        maxAge: '1d',
    }),
);
app.use(metricsMiddleware);
app.use('/api/auth', authModule.routes);
app.use('/auth', authModule.routes);
app.use('/api/tournaments', tournamentRoutes.routes);
app.use('/api/admin/tournaments', tournamentRoutes.adminRoutes);
app.use('/api', ageGroupRoutes);
app.use('/api/registrations', registrationRoutes.routes);
app.use('/api/admin/tournament-categories', registrationRoutes.adminRoutes);
app.use('/api/admin', registrationRoutes.adminRoutes);
app.use('/api', paymentMethodRoutes);
app.use('/api', paymentRoutes);
app.use('/api/users', userModule.userRoutes);
app.use('/api/players', userModule.publicPlayerRoutes);
app.use('/api', userModule.adminUserRoutes);
app.use('/api/notifications', notificationModule.routes);
app.use('/api', drawRoutes);
app.use('/api', contactSupportRoutes);

app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

app.get('/', (req, res) => {
    res.json({ message: 'Node.js API is running!' });
});

app.use(notFound);
app.use(errorHandler);

module.exports = app;
