import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const SALT_ROUNDS = 10;

// Pre-seeded users (passwords hashed with bcrypt at startup for clean demo login)
const USERS = [
  {
    id: 1,
    name: 'Dr. Evelyn Vance',
    email: 'admin@edumind.edu',
    role: 'admin',
    passwordHash: bcrypt.hashSync('Admin@123', SALT_ROUNDS),
  },
  {
    id: 2,
    name: 'Dr. Meera Nair',
    email: 'teacher@edumind.edu',
    role: 'teacher',
    passwordHash: bcrypt.hashSync('Teacher@123', SALT_ROUNDS),
  },
  {
    id: 3,
    name: 'Marcus Sterling',
    email: 'accountant@edumind.edu',
    role: 'accountant',
    passwordHash: bcrypt.hashSync('Finance@123', SALT_ROUNDS),
  },
];

export async function authenticateUser(email, password) {
  const user = USERS.find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (!user) return null;

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return null;

  const token = jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  };
}
