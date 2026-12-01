// Sets a new password for the administrator. Usage: npm run reset-admin
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { hashPassword } from '../server/auth.js';
import { randomCode } from '../server/lib.js';

const db = openDatabase(loadConfig().dbPath);
const admin = db.get("SELECT * FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
if (!admin) {
  console.log('No administrator yet. Start the app once with npm start.');
} else {
  const password = `${randomCode(4)}-${randomCode(4)}-${randomCode(4)}`;
  db.run('UPDATE users SET password_hash = ?, disabled = 0 WHERE id = ?', await hashPassword(password), admin.id);
  db.run('DELETE FROM sessions WHERE user_id = ?', admin.id);
  console.log(`Email:        ${admin.email}\nNew password: ${password}`);
}
db.close();
