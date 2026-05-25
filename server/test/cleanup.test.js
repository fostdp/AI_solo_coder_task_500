const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { initTestDatabase, getTestDatabase, closeTestDatabase } = require('./setup');

function getExpiredReservations(db, cutoffDate) {
  return db.prepare(`
    SELECT r.*, s.stall_number 
    FROM reservations r
    LEFT JOIN stalls s ON r.stall_id = s.id
    WHERE r.status != 'cancelled' AND r.date < ?
  `).all(cutoffDate);
}

function cleanupExpiredReservations(db, cutoffDate) {
  const expired = getExpiredReservations(db, cutoffDate);
  const expiredIds = expired.map(r => r.id);
  
  if (expiredIds.length > 0) {
    const placeholders = expiredIds.map(() => '?').join(',');
    db.prepare(`
      UPDATE reservations SET status = 'cancelled' 
      WHERE id IN (${placeholders})
    `).run(...expiredIds);
    
    db.saveDatabase();
  }
  
  return {
    count: expired.length,
    reservations: expired
  };
}

describe('场景4: 过期预约自动清理', () => {
  let app;
  let server;
  let db;

  beforeAll(async () => {
    await initTestDatabase();
    db = getTestDatabase();

    app = express();
    app.use(cors());
    app.use(bodyParser.json());

    app.post('/api/reservations', (req, res) => {
      try {
        const { stall_id, date, time_slot, resident_name, phone, items } = req.body;
        
        if (!stall_id || !date || !time_slot || !resident_name || !phone) {
          return res.status(400).json({ success: false, message: '请填写完整信息' });
        }
        
        const existing = db.prepare(`
          SELECT * FROM reservations 
          WHERE stall_id = ? AND date = ? AND time_slot = ? AND status != 'cancelled'
        `).get(stall_id, date, time_slot);
        
        if (existing) {
          return res.status(409).json({ success: false, message: '该摊位在该时间段已被预约' });
        }
        
        const finalItems = items || '';
        const result = db.prepare(`
          INSERT INTO reservations (stall_id, date, time_slot, resident_name, phone, items, status)
          VALUES (?, ?, ?, ?, ?, ?, 'pending')
        `).run(stall_id, date, time_slot, resident_name, phone, finalItems);
        
        db.saveDatabase();
        
        res.status(201).json({ success: true, message: '预约成功', data: { id: result.lastInsertRowid } });
      } catch (error) {
        console.error('创建预约失败:', error);
        res.status(500).json({ success: false, message: '创建预约失败' });
      }
    });

    app.get('/api/stalls', (req, res) => {
      const { date, time_slot } = req.query;
      let stalls = db.prepare('SELECT * FROM stalls ORDER BY stall_number').all();
      
      if (date && time_slot) {
        const reservations = db.prepare(`
          SELECT stall_id FROM reservations 
          WHERE date = ? AND time_slot = ? AND status != 'cancelled'
        `).all(date, time_slot);
        
        const reservedStallIds = new Set(reservations.map(r => r.stall_id));
        stalls = stalls.map(stall => ({ ...stall, is_reserved: reservedStallIds.has(stall.id) }));
      }
      
      res.json({ success: true, data: stalls });
    });

    app.get('/api/admin/cleanup/check', (req, res) => {
      try {
        const today = new Date().toISOString().split('T')[0];
        const expired = getExpiredReservations(db, today);
        
        res.json({
          success: true,
          data: {
            today,
            expired_count: expired.length,
            expired_reservations: expired
          }
        });
      } catch (error) {
        console.error('检查过期预约失败:', error);
        res.status(500).json({ success: false, message: '检查过期预约失败' });
      }
    });

    app.post('/api/admin/cleanup/execute', (req, res) => {
      try {
        const { cutoff_date } = req.body;
        const today = new Date().toISOString().split('T')[0];
        const actualCutoff = cutoff_date || today;
        
        const result = cleanupExpiredReservations(db, actualCutoff);
        
        res.json({
          success: true,
          message: `已清理 ${result.count} 个过期预约`,
          data: {
            cutoff_date: actualCutoff,
            cleaned_count: result.count,
            cleaned_reservations: result.reservations
          }
        });
      } catch (error) {
        console.error('清理过期预约失败:', error);
        res.status(500).json({ success: false, message: '清理过期预约失败' });
      }
    });

    app.get('/api/admin/reservations', (req, res) => {
      const reservations = db.prepare(`
        SELECT r.*, s.stall_number
        FROM reservations r
        LEFT JOIN stalls s ON r.stall_id = s.id
        ORDER BY r.date DESC
      `).all();
      
      res.json({ success: true, data: reservations });
    });

    return new Promise((resolve) => {
      server = app.listen(3004, resolve);
    });
  }, 10000);

  afterAll((done) => {
    if (server) {
      server.close(() => {
        closeTestDatabase();
        done();
      });
    } else {
      closeTestDatabase();
      done();
    }
  });

  describe('4.1 过期预约识别', () => {
    test('能正确识别过期的预约', async () => {
      const pastDate = '2026-01-01';
      const futureDate = '2026-12-31';

      await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 1,
          date: pastDate,
          time_slot: 'morning',
          resident_name: '过期用户1',
          phone: '13600001111'
        })
      });

      await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 2,
          date: futureDate,
          time_slot: 'morning',
          resident_name: '未来用户1',
          phone: '13600002222'
        })
      });

      const checkResponse = await fetch('http://localhost:3004/api/admin/cleanup/check');
      const checkResult = await checkResponse.json();
      
      expect(checkResult.success).toBe(true);
      expect(checkResult.data.expired_count).toBeGreaterThanOrEqual(1);
      
      const expiredStallNumbers = checkResult.data.expired_reservations.map(r => r.stall_number);
      expect(expiredStallNumbers).toContain('A1');
      expect(expiredStallNumbers).not.toContain('A2');
    });
  });

  describe('4.2 过期预约清理', () => {
    test('清理过期预约后，摊位被释放', async () => {
      const pastDate = '2026-02-01';

      const createResponse = await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 3,
          date: pastDate,
          time_slot: 'afternoon',
          resident_name: '过期用户2',
          phone: '13600003333'
        })
      });
      
      expect(createResponse.status).toBe(201);

      const stallsBefore = await fetch(
        `http://localhost:3004/api/stalls?date=${pastDate}&time_slot=afternoon`
      ).then(r => r.json());
      
      const stallBefore = stallsBefore.data.find(s => s.id === 3);
      expect(stallBefore.is_reserved).toBe(true);

      const cleanupResponse = await fetch('http://localhost:3004/api/admin/cleanup/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutoff_date: '2026-03-01'
        })
      });
      
      const cleanupResult = await cleanupResponse.json();
      expect(cleanupResult.success).toBe(true);
      expect(cleanupResult.data.cleaned_count).toBeGreaterThanOrEqual(1);

      const stallsAfter = await fetch(
        `http://localhost:3004/api/stalls?date=${pastDate}&time_slot=afternoon`
      ).then(r => r.json());
      
      const stallAfter = stallsAfter.data.find(s => s.id === 3);
      expect(stallAfter.is_reserved).toBe(false);
    });

    test('清理后其他用户可以预约同一摊位', async () => {
      const pastDate = '2026-03-01';
      const newDate = '2026-07-01';
      const stallId = 4;

      await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: pastDate,
          time_slot: 'full',
          resident_name: '过期用户3',
          phone: '13600004444'
        })
      });

      await fetch('http://localhost:3004/api/admin/cleanup/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cutoff_date: '2026-04-01' })
      });

      const newBookResponse = await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: newDate,
          time_slot: 'morning',
          resident_name: '新用户',
          phone: '13600005555'
        })
      });
      
      expect(newBookResponse.status).toBe(201);
      const newBookResult = await newBookResponse.json();
      expect(newBookResult.success).toBe(true);
    });
  });

  describe('4.3 清理后的状态变更', () => {
    test('过期预约状态变为cancelled', async () => {
      const pastDate = '2026-04-01';
      const stallId = 5;

      const createResponse = await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: pastDate,
          time_slot: 'morning',
          resident_name: '过期用户4',
          phone: '13600006666'
        })
      });
      
      const createResult = await createResponse.json();
      const reservationId = createResult.data.id;

      const reservationsBefore = await fetch('http://localhost:3004/api/admin/reservations')
        .then(r => r.json());
      
      const reservationBefore = reservationsBefore.data.find(r => r.id === reservationId);
      expect(reservationBefore.status).toBe('pending');

      await fetch('http://localhost:3004/api/admin/cleanup/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cutoff_date: '2026-05-01' })
      });

      const reservationsAfter = await fetch('http://localhost:3004/api/admin/reservations')
        .then(r => r.json());
      
      const reservationAfter = reservationsAfter.data.find(r => r.id === reservationId);
      expect(reservationAfter.status).toBe('cancelled');
    });

    test('未来的预约不会被清理', async () => {
      const futureDate = '2026-08-01';
      const stallId = 1;

      const createResponse = await fetch('http://localhost:3004/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: futureDate,
          time_slot: 'morning',
          resident_name: '未来用户2',
          phone: '13600007777'
        })
      });
      
      const createResult = await createResponse.json();
      const reservationId = createResult.data.id;

      await fetch('http://localhost:3004/api/admin/cleanup/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cutoff_date: '2026-06-01' })
      });

      const reservations = await fetch('http://localhost:3004/api/admin/reservations')
        .then(r => r.json());
      
      const reservation = reservations.data.find(r => r.id === reservationId);
      expect(reservation.status).toBe('pending');
    });
  });
});
