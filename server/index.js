import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const { app, ctx } = await createApp(config);

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Dasom Technologies is running at ${config.appUrl}`);
  console.log(`  Admin dashboard: ${config.appUrl}/admin`);
  console.log(`  Email: ${ctx.mailer.enabled ? 'SMTP configured' : 'not configured (messages are kept in Admin > Email)'}`);
  console.log(`  AI assistant: ${ctx.assistant.live ? `OpenAI (${config.openai.model})` : 'offline mode (set OPENAI_API_KEY)'}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    ctx.db.close();
    process.exit(0);
  });
}
