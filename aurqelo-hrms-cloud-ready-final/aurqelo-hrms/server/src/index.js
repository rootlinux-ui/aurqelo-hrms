import { config } from './config.js';
import { migrate } from './db.js';
import { createApp } from './app.js';

await migrate();
createApp().listen(config.port, '0.0.0.0', () => console.log(`Aurqelo running on 0.0.0.0:${config.port}`));
