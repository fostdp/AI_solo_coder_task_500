const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

let db = null;
const dbPath = path.join(__dirname, 'flea-market.db');

async function initDatabase() {
  const SQL = await initSqlJs();

  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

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
      FOREIGN KEY (stall_id) REFERENCES stalls(id),
      UNIQUE(stall_id, date, time_slot)
    )
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_reservations_date ON reservations(date)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_reservations_stall ON reservations(stall_id)`);

  db.run(`
    CREATE TABLE IF NOT EXISTS waitlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stall_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      items TEXT,
      position INTEGER NOT NULL,
      status TEXT DEFAULT 'waiting',
      notified INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (stall_id) REFERENCES stalls(id)
    )
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_waitlists_stall ON waitlists(stall_id, date, time_slot)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_waitlists_phone ON waitlists(phone)`);

  initDefaultStalls();
  saveDatabase();
}

function saveDatabase() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(dbPath, buffer);
}

function initDefaultStalls() {
  const result = db.exec('SELECT COUNT(*) as count FROM stalls');
  const count = result.length > 0 ? result[0].values[0][0] : 0;
  if (count > 0) return;

  const stalls = [
    { stall_number: 'A1', x: 50, y: 80 },
    { stall_number: 'A2', x: 150, y: 80 },
    { stall_number: 'A3', x: 250, y: 80 },
    { stall_number: 'A4', x: 350, y: 80 },
    { stall_number: 'A5', x: 450, y: 80 },
    { stall_number: 'B1', x: 50, y: 200 },
    { stall_number: 'B2', x: 150, y: 200 },
    { stall_number: 'B3', x: 250, y: 200 },
    { stall_number: 'B4', x: 350, y: 200 },
    { stall_number: 'B5', x: 450, y: 200 },
    { stall_number: 'C1', x: 50, y: 320 },
    { stall_number: 'C2', x: 150, y: 320 },
    { stall_number: 'C3', x: 250, y: 320 },
    { stall_number: 'C4', x: 350, y: 320 },
    { stall_number: 'C5', x: 450, y: 320 },
  ];

  const stmt = db.prepare(`
    INSERT INTO stalls (stall_number, x, y, width, height, status, description)
    VALUES (?, ?, ?, 80, 80, 'active', ?)
  `);

  stalls.forEach(stall => {
    stmt.run([stall.stall_number, stall.x, stall.y, `摊位 ${stall.stall_number}`]);
  });

  stmt.free();
  console.log('初始化默认摊位数据完成');
}

function prepare(sql) {
  const stmt = db.prepare(sql);
  
  return {
    run: function(...params) {
      stmt.bind(params);
      stmt.step();
      const lastID = db.exec('SELECT last_insert_rowid() as id')[0].values[0][0];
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
}

function exec(sql, params = []) {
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
}

function run(sql, params = []) {
  if (params.length === 0) {
    db.run(sql);
  } else {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    stmt.step();
    stmt.free();
  }
  saveDatabase();
}

module.exports = {
  initDatabase,
  prepare,
  exec,
  run,
  saveDatabase
};
