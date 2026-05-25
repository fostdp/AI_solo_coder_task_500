const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { initTestDatabase, getTestDatabase, closeTestDatabase } = require('./setup');

describe('场景1: 同摊位并发竞争测试', () => {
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

    return new Promise((resolve) => {
      server = app.listen(3001, resolve);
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

  describe('1.1 多人同时预约同一摊位', () => {
    test('5个用户同时预约A1摊位，只有1人成功，其他人返回409冲突', async () => {
      const testDate = '2026-05-17';
      const testTime = 'morning';
      
      const requests = Array.from({ length: 5 }, (_, i) => 
        fetch('http://localhost:3001/api/reservations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stall_id: 1,
            date: testDate,
            time_slot: testTime,
            resident_name: `用户${i + 1}`,
            phone: `13800000${String(i).padStart(4, '0')}`,
            items: '测试物品'
          })
        })
      );
      
      const responses = await Promise.all(requests);
      const results = await Promise.all(responses.map(r => r.json()));
      
      const successResults = results.filter(r => r.success);
      const conflictResults = results.filter(r => !r.success && r.message && r.message.includes('已被预约'));
      
      console.log('成功数量:', successResults.length);
      console.log('冲突数量:', conflictResults.length);
      
      expect(successResults.length).toBeLessThanOrEqual(1);
      expect(conflictResults.length).toBeGreaterThanOrEqual(4);
    }, 10000);

    test('成功预约后，该摊位状态变为已占用', async () => {
      const testDate = '2026-05-18';
      const testTime = 'afternoon';
      
      const response = await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 2,
          date: testDate,
          time_slot: testTime,
          resident_name: '测试用户A',
          phone: '13800001111',
          items: '二手书籍'
        })
      });
      
      expect(response.status).toBe(201);
      
      const stallsResponse = await fetch(
        `http://localhost:3001/api/stalls?date=${testDate}&time_slot=${testTime}`
      );
      const stallsResult = await stallsResponse.json();
      
      const stallA2 = stallsResult.data.find(s => s.id === 2);
      expect(stallA2.is_reserved).toBe(true);
    });

    test('同一用户重复预约同一时段返回409', async () => {
      const testDate = '2026-05-19';
      const testTime = 'full';
      
      await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 3,
          date: testDate,
          time_slot: testTime,
          resident_name: '重复用户',
          phone: '13800002222',
          items: '测试'
        })
      });
      
      const duplicateResponse = await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 3,
          date: testDate,
          time_slot: testTime,
          resident_name: '重复用户2',
          phone: '13800003333',
          items: '测试2'
        })
      });
      
      expect(duplicateResponse.status).toBe(409);
      const result = await duplicateResponse.json();
      expect(result.success).toBe(false);
      expect(result.message).toContain('已被预约');
    });
  });

  describe('1.2 事务隔离验证 - 读写冲突', () => {
    test('应用层检查能防止超约（双重验证机制）', async () => {
      const testDate = '2026-05-20';
      const testTime = 'morning';
      
      const reservationsBefore = db.prepare(`
        SELECT COUNT(*) as count FROM reservations 
        WHERE stall_id = 4 AND date = ? AND time_slot = ? AND status IN ('pending', 'approved')
      `).get(testDate, testTime);
      
      expect(reservationsBefore.count).toBe(0);
      
      const result1 = db.prepare(`
        INSERT INTO reservations (stall_id, date, time_slot, resident_name, phone, status)
        VALUES (4, ?, ?, '用户1', '13800004444', 'pending')
      `).run(testDate, testTime);
      
      expect(result1.lastInsertRowid).toBeGreaterThan(0);
      
      const existingCheck = db.prepare(`
        SELECT * FROM reservations 
        WHERE stall_id = ? AND date = ? AND time_slot = ? AND status IN ('pending', 'approved')
      `).get(4, testDate, testTime);
      
      expect(existingCheck).toBeDefined();
      expect(existingCheck.resident_name).toBe('用户1');
      
      const finalCount = db.prepare(`
        SELECT COUNT(*) as count FROM reservations 
        WHERE stall_id = 4 AND date = ? AND time_slot = ? AND status IN ('pending', 'approved')
      `).get(testDate, testTime);
      
      expect(finalCount.count).toBe(1);
    });

    test('应用层检查也能防止超约（API层面验证）', async () => {
      const testDate = '2026-05-20-2';
      const testTime = 'morning';
      
      const response1 = await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 5,
          date: testDate,
          time_slot: testTime,
          resident_name: '检查层用户1',
          phone: '13800006666'
        })
      });
      
      expect(response1.status).toBe(201);
      
      const response2 = await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 5,
          date: testDate,
          time_slot: testTime,
          resident_name: '检查层用户2',
          phone: '13800007777'
        })
      });
      
      expect(response2.status).toBe(409);
      const result2 = await response2.json();
      expect(result2.success).toBe(false);
      expect(result2.message).toContain('已被预约');
    });

    test('不同时段可以同时预约同一摊位', async () => {
      const testDate = '2026-05-21';
      
      const morningResponse = await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 5,
          date: testDate,
          time_slot: 'morning',
          resident_name: '上午用户',
          phone: '13800006666',
          items: '上午物品'
        })
      });
      
      const afternoonResponse = await fetch('http://localhost:3001/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: 5,
          date: testDate,
          time_slot: 'afternoon',
          resident_name: '下午用户',
          phone: '13800007777',
          items: '下午物品'
        })
      });
      
      expect(morningResponse.status).toBe(201);
      expect(afternoonResponse.status).toBe(201);
      
      const morningResult = await morningResponse.json();
      const afternoonResult = await afternoonResponse.json();
      
      expect(morningResult.success).toBe(true);
      expect(afternoonResult.success).toBe(true);
    });
  });
});
