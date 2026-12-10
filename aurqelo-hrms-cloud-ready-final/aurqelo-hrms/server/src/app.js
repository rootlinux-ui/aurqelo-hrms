import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import auth, { authenticate } from './auth.js';
import people from './routes/people.js';
import time from './routes/time.js';
import leave from './routes/leave.js';
import payroll from './routes/payroll.js';
import work from './routes/work.js';
import talent from './routes/talent.js';
import company from './routes/company.js';

export function createApp() {
  const app = express();
  // upgrade-insecure-requests is off so the portal also works on a plain-HTTP office network; serve it over HTTPS in production.
  app.use(helmet({ contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } } }));
  app.use(express.json({ limit: '3mb' }));
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth', auth);

  const api = express.Router();
  api.use(authenticate, (req, res, next) => (req.user.must_change ? res.status(403).json({ error: 'Change your temporary password first.' }) : next()));
  api.use(people, time, leave, payroll, work, talent, company);
  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);

  // The built web app is served from the same address as the API.
  const web = path.resolve(import.meta.dirname, '../../client/dist');
  if (fs.existsSync(web)) app.use(express.static(web));

  app.use((err, req, res, next) => {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.type === 'entity.too.large' ? 'That upload is too large.' : err.message });
    if (err.code === '23505') return res.status(409).json({ error: 'That already exists.' });
    if (err.code === '23503') return res.status(409).json({ error: 'This item is in use and cannot be removed.' });
    if (['22P02', '22003', '22008'].includes(err.code)) return res.status(400).json({ error: 'Invalid value.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
