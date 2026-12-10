import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Secrets come from the environment. If absent they are generated once and kept in DATA_DIR
// (a Docker volume), so a first run needs no manual setup. Back this file up with the database.
const dir = process.env.DATA_DIR || path.resolve('data');
const file = path.join(dir, 'secrets.json');
let saved = {};
if (fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8'));
else if (!process.env.JWT_SECRET || !process.env.DATA_KEY) {
  saved = { JWT_SECRET: crypto.randomBytes(32).toString('hex'), DATA_KEY: crypto.randomBytes(32).toString('hex') };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
}

export const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgresql://hrms:hrms@localhost:5432/hrms',
  jwtSecret: process.env.JWT_SECRET || saved.JWT_SECRET,
  dataKey: crypto.createHash('sha256').update(process.env.DATA_KEY || saved.DATA_KEY).digest(),
  allowSignup: process.env.ALLOW_SIGNUP !== 'false',
};
