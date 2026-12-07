import { get, run } from '../src/db.js';
import { passwordHash, validPassword } from '../src/auth.js';

const username = process.argv[2] || '';
const password = process.env.CINETECH_ADMIN_PASSWORD;
if (!/^(?!demo_)[a-z0-9_]{3,24}$/i.test(username) || !validPassword(password)) {
  console.error('Use npm run admin -- USERNAME with CINETECH_ADMIN_PASSWORD set to a 12–128 character password.');
  process.exitCode = 1;
} else if (get('SELECT id FROM users WHERE username=?', username)) {
  console.error('That username is already in use. Choose a new admin username.');
  process.exitCode = 1;
} else {
  run("INSERT INTO users(username,password,role) VALUES (?,?,'admin')", username, await passwordHash(password));
  console.log('Created administrator ' + username + '.');
}
