const db = require('../config/db');

class FamilyTree {
  static save(userId, persons, unions) {
    const stmt = db.prepare(`
      INSERT INTO family_trees (user_id, persons, unions)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        persons = excluded.persons,
        unions = excluded.unions,
        updated_at = CURRENT_TIMESTAMP
    `);
    stmt.run(userId, JSON.stringify(persons), JSON.stringify(unions));
    return FamilyTree.getByUserId(userId);
  }

  static getByUserId(userId) {
    const stmt = db.prepare('SELECT * FROM family_trees WHERE user_id = ?');
    const row = stmt.get(userId);
    if (!row) return null;

    return {
      id: row.id,
      userId: row.user_id,
      persons: JSON.parse(row.persons),
      unions: JSON.parse(row.unions),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  static delete(treeId, userId) {
    const stmt = db.prepare('DELETE FROM family_trees WHERE id = ? AND user_id = ?');
    const info = stmt.run(treeId, userId);
    return info.changes > 0;
  }
}

module.exports = FamilyTree;
