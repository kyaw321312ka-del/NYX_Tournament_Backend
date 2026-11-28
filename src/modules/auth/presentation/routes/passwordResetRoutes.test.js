const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createAuthRouter = require('./authRoutes');
const schemas = require('../validators/authSchemas');

test('exposes password reset endpoints with validated public requests', async (t) => {
  const calls = [];
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter({
    schemas,
    authenticate: (_req, _res, next) => next(),
    controller: {
      forgotPassword: (req, res) => {
        calls.push(['forgot', req.validatedBody]);
        res.status(202).json({ success: true, message: 'If an account exists, instructions have been sent.' });
      },
      verifyPasswordReset: (req, res) => {
        calls.push(['verify', req.validatedBody]);
        res.json({ success: true, data: { resetToken: 'r'.repeat(43), expiresIn: 600 } });
      },
      resetPassword: (req, res) => {
        calls.push(['reset', req.validatedBody]);
        res.json({ success: true, message: 'Password has been reset.' });
      },
      register: (_req, res) => res.status(202).end(),
      listCategories: (_req, res) => res.json({ success: true, data: [] }),
      verifyEmail: (_req, res) => res.json({ success: true }),
      login: (_req, res) => res.json({ success: true }),
      me: (_req, res) => res.json({ success: true }),
      logout: (_req, res) => res.json({ success: true }),
    },
  }));
  app.use((error, req, res, next) => {
    res.status(error.statusCode ?? 500).json({ success: false, message: error.message });
  });

  const server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  const base = `http://127.0.0.1:${server.address().port}/api/auth`;

  const request = await fetch(`${base}/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ' PLAYER@example.com ' }),
  });
  assert.equal(request.status, 202);

  const verify = await fetch(`${base}/verify-reset-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'player@example.com', otp: '123456' }),
  });
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).data.expiresIn, 600);

  const reset = await fetch(`${base}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resetToken: 'r'.repeat(43), newPassword: 'new-secure-password' }),
  });
  assert.equal(reset.status, 200);

  const invalid = await fetch(`${base}/verify-reset-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'player@example.com', otp: 'bad' }),
  });
  assert.equal(invalid.status, 400);
  assert.deepEqual(calls.map(([name]) => name), ['forgot', 'verify', 'reset']);
});
