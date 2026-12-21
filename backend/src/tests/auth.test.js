import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { authenticateUser } from '../services/authService.js';
import { env } from '../config/env.js';

test('authenticateUser returns JWT and user for valid admin credentials', async () => {
  const result = await authenticateUser('admin@edumind.edu', 'Admin@123');
  assert.ok(result);
  assert.equal(result.user.role, 'admin');
  const decoded = jwt.verify(result.token, env.JWT_SECRET);
  assert.equal(decoded.email, 'admin@edumind.edu');
});

test('authenticateUser returns null for wrong password', async () => {
  const result = await authenticateUser('admin@edumind.edu', 'WrongPass');
  assert.equal(result, null);
});
