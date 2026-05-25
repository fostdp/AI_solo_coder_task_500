const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

let db = null;

async function initTestDatabase() {
  const SQL = await initSqlJs();
  db = new SQL.Database();

  db.run(`
    CREATE TABLE IF NOT EXISTS stalls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stall_number TEXT NOT NULL UNIQUE,
      x INTEGER NOT NULL,
      y INTEGER NOT NULL,
      width INTEGER NOT NULL DEFAULT 80,
      height INTEGER NOT NULL DEFAULT 80,
      status TEXT DEFAULT 'active',
      description TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stall_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      items TEXT,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (stall_id) REFERENCES stalls(id)
    )
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_reservations_date ON reservations(date)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_reservations_stall ON reservations(stall_id)`);

  const defaultStalls = [
    { stall_number: 'A1', x: 50, y: 80 },
    { stall_number: 'A2', x: 150, y: 80 },
    { stall_number: 'A3', x: 250, y: 80 },
    { stall_number: 'B1', x: 50, y: 200 },
    { stall_number: 'B2', x: 150, y: 200 },
  ];

  const stmt = db.prepare(`
    INSERT INTO stalls (stall_number, x, y, width, height, status, description)
    VALUES (?, ?, ?, 80, 80, 'active', ?)
  `);

  defaultStalls.forEach(stall => {
    stmt.run([stall.stall_number, stall.x, stall.y, `摊位 ${stall.stall_number}`]);
  });
  stmt.free();
}

function getTestDatabase() {
  return {
    prepare: function(sql) {
      const stmt = db.prepare(sql);
      
      return {
        run: function(...params) {
          stmt.bind(params);
          stmt.step();
          let lastID = 0;
          try {
            const result = db.exec('SELECT last_insert_rowid() as id');
            if (result.length > 0) {
              lastID = result[0].values[0][0];
            }
          } catch(e) {}
          const changes = db.getRowsModified();
          stmt.reset();
          return { lastInsertRowid: lastID, changes };
        },
        get: function(...params) {
          stmt.bind(params);
          if (stmt.step()) {
            const result = stmt.getAsObject();
            stmt.reset();
            return result;
          }
          stmt.reset();
          return undefined;
        },
        all: function(...params) {
          stmt.bind(params);
          const results = [];
          while (stmt.step()) {
            results.push(stmt.getAsObject());
          }
          stmt.reset();
          return results;
        }
      };
    },
    exec: function(sql, params = []) {
      if (params.length === 0) {
        return db.exec(sql);
      }
      const stmt = db.prepare(sql);
      stmt.bind(params);
      const results = [];
      while (stmt.step()) {
        results.push(stmt.getAsObject());
      }
      stmt.free();
      return results;
    },
    run: function(sql, params = []) {
      if (params.length === 0) {
        db.run(sql);
      } else {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        stmt.step();
        stmt.free();
      }
    },
    saveDatabase: function() {
    },
    raw: function() {
      return db;
    }
  };
}

function closeTestDatabase() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = {
  initTestDatabase,
  getTestDatabase,
  closeTestDatabase
};
