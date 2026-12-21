import app from './app.js';
import { env } from './config/env.js';

app.listen(env.PORT, () => {
  console.log(`EduMind AI Backend listening on http://localhost:${env.PORT}`);
});
