import nodemailer from 'nodemailer';
import { getSettings, now } from './db.js';

/**
 * Every email is first saved to the `emails` table, then delivered over SMTP if configured.
 * Without SMTP settings, messages stay in the admin outbox marked "not_configured".
 */
export function createMailer(db, config) {
  const { smtp } = config;
  const enabled = Boolean(smtp.host && smtp.from);
  const transport = enabled
    ? nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      })
    : null;

  async function deliver(id) {
    const row = db.get('SELECT * FROM emails WHERE id = ?', id);
    if (!row) return 'missing';
    if (!transport || !row.recipient) {
      db.run("UPDATE emails SET status = 'not_configured' WHERE id = ?", id);
      return 'not_configured';
    }
    try {
      await transport.sendMail({
        from: { name: getSettings(db).company_name, address: smtp.from },
        to: row.recipient,
        replyTo: row.reply_to || undefined,
        subject: row.subject,
        text: row.body,
      });
      db.run("UPDATE emails SET status = 'sent', error = '' WHERE id = ?", id);
      return 'sent';
    } catch (error) {
      db.run("UPDATE emails SET status = 'failed', error = ? WHERE id = ?", String(error.message).slice(0, 400), id);
      return 'failed';
    }
  }

  return {
    enabled,
    deliver,
    send({ to, subject, body, replyTo = '' }) {
      const signed = `${body}\n\n${getSettings(db).company_name}`;
      const { lastInsertRowid } = db.run(
        'INSERT INTO emails (recipient, subject, body, reply_to, created_at) VALUES (?,?,?,?,?)',
        to, subject, signed, replyTo, now(),
      );
      return deliver(Number(lastInsertRowid));
    },
    /** Notifies the company inbox. */
    notifyTeam({ subject, body, replyTo }) {
      const to = getSettings(db).contact_email || config.adminEmail;
      return this.send({ to, subject, body, replyTo });
    },
  };
}
