const bcrypt = require('bcryptjs');
const db = require('../config/db');

const SALT_ROUNDS = 10;

class User {
  static save(email, password) {
    const normalizedEmail = email.toLowerCase();
    const passwordHash = bcrypt.hashSync(password, SALT_ROUNDS);
    const stmt = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)');
    const info = stmt.run(normalizedEmail, passwordHash);
    return { id: info.lastInsertRowid, email: normalizedEmail };
  }

  static findByEmail(email) {
    const stmt = db.prepare('SELECT * FROM users WHERE email = ?');
    return stmt.get(email.toLowerCase());
  }

  static verifyPassword(password, passwordHash) {
    return bcrypt.compareSync(password, passwordHash);
  }
}

module.exports = User;
