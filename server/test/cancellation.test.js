const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { initTestDatabase, getTestDatabase, closeTestDatabase } = require('./setup');

describe('场景2: 取消预约后摊位状态立即释放', () => {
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
          WHERE stall_id = ? AND date = ? AND time_slot = ? AND status IN ('pending', 'approved')
        `).get(stall_id, date, time_slot);
        
        if (existing) {
          return res.status(409).json({ success: false, message: '该摊位在该时间段已被预约' });
        }
        
        const finalItems = items || '';
        try {
          const result = db.prepare(`
            INSERT INTO reservations (stall_id, date, time_slot, resident_name, phone, items, status)
            VALUES (?, ?, ?, ?, ?, ?, 'pending')
          `).run(stall_id, date, time_slot, resident_name, phone, finalItems);
          
          db.saveDatabase();
          
          res.status(201).json({ success: true, message: '预约成功', data: { id: result.lastInsertRowid } });
        } catch (insertError) {
          if (insertError.message && insertError.message.includes('UNIQUE')) {
            return res.status(409).json({ success: false, message: '该摊位在该时间段已被预约' });
          }
          throw insertError;
        }
      } catch (error) {
        console.error('创建预约失败:', error);
        if (error.message && error.message.includes('UNIQUE')) {
          res.status(409).json({ success: false, message: '该摊位在该时间段已被预约' });
        } else {
          res.status(500).json({ success: false, message: '创建预约失败' });
        }
      }
    });

    app.put('/api/admin/reservations/:id/status', (req, res) => {
      try {
        const { status } = req.body;
        const validStatuses = ['pending', 'approved', 'rejected', 'cancelled'];
        
        if (!validStatuses.includes(status)) {
          return res.status(400).json({ success: false, message: '无效的状态值' });
        }
        
        const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(req.params.id);
        if (!reservation) {
          return res.status(404).json({ success: false, message: '预约不存在' });
        }
        
        const result = db.prepare(`
          UPDATE reservations SET status = ? WHERE id = ?
        `).run(status, req.params.id);
        
        db.saveDatabase();
        
        res.json({ 
          success: true, 
          message: '状态更新成功',
          data: {
            previous_status: reservation.status,
            new_status: status
          }
        });
      } catch (error) {
        console.error('更新预约状态失败:', error);
        res.status(500).json({ success: false, message: '更新预约状态失败' });
      }
    });

    app.get('/api/stalls', (req, res) => {
      const { date, time_slot } = req.query;
      let stalls = db.prepare('SELECT * FROM stalls ORDER BY stall_number').all();
      
      if (date && time_slot) {
        const reservations = db.prepare(`
          SELECT stall_id FROM reservations 
          WHERE date = ? AND time_slot = ? AND status IN ('pending', 'approved')
        `).all(date, time_slot);
        
        const reservedStallIds = new Set(reservations.map(r => r.stall_id));
        stalls = stalls.map(stall => ({ ...stall, is_reserved: reservedStallIds.has(stall.id) }));
      }
      
      res.json({ success: true, data: stalls });
    });

    app.get('/api/reservations/:id', (req, res) => {
      const reservation = db.prepare(`
        SELECT r.*, s.stall_number
        FROM reservations r
        LEFT JOIN stalls s ON r.stall_id = s.id
        WHERE r.id = ?
      `).get(req.params.id);
      
      if (!reservation) {
        return res.status(404).json({ success: false, message: '预约不存在' });
      }
      
      res.json({ success: true, data: reservation });
    });

    return new Promise((resolve) => {
      server = app.listen(3002, resolve);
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

  describe('2.1 取消预约后摊位立即释放', () => {
    test('取消pending状态预约，摊位立即变为可预约', async () => {
      const testDate = '2026-06-01';
      const testTime = 'morning';
      const stallId = 1;

      const createResponse = await fetch('http://localhost:3002/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '待取消用户',
          phone: '13900001111',
          items: '待测试物品'
        })
      });
      
      expect(createResponse.status).toBe(201);
      const createResult = await createResponse.json();
      const reservationId = createResult.data.id;
      
      const stallsBeforeCancel = await fetch(
        `http://localhost:3002/api/stalls?date=${testDate}&time_slot=${testTime}`
      ).then(r => r.json());
      
      const stallBeforeCancel = stallsBeforeCancel.data.find(s => s.id === stallId);
      expect(stallBeforeCancel.is_reserved).toBe(true);
      
      const cancelResponse = await fetch(
        `http://localhost:3002/api/admin/reservations/${reservationId}/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'cancelled' })
        }
      );
      
      expect(cancelResponse.status).toBe(200);
      const cancelResult = await cancelResponse.json();
      expect(cancelResult.success).toBe(true);
      expect(cancelResult.data.new_status).toBe('cancelled');
      
      const stallsAfterCancel = await fetch(
        `http://localhost:3002/api/stalls?date=${testDate}&time_slot=${testTime}`
      ).then(r => r.json());
      
      const stallAfterCancel = stallsAfterCancel.data.find(s => s.id === stallId);
      expect(stallAfterCancel.is_reserved).toBe(false);
    });

    test('取消后，其他用户可以立即预约同一摊位', async () => {
      const testDate = '2026-06-02';
      const testTime = 'afternoon';
      const stallId = 2;

      const firstUserResponse = await fetch('http://localhost:3002/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '第一个用户',
          phone: '13900002222'
        })
      });
      
      const firstResult = await firstUserResponse.json();
      const firstReservationId = firstResult.data.id;
      
      await fetch(
        `http://localhost:3002/api/admin/reservations/${firstReservationId}/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'cancelled' })
        }
      );
      
      const secondUserResponse = await fetch('http://localhost:3002/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '第二个用户',
          phone: '13900003333'
        })
      });
      
      expect(secondUserResponse.status).toBe(201);
      const secondResult = await secondUserResponse.json();
      expect(secondResult.success).toBe(true);
    });
  });

  describe('2.2 状态机完整流转验证', () => {
    test('pending -> approved -> cancelled 完整流程', async () => {
      const testDate = '2026-06-03';
      const testTime = 'full';
      const stallId = 3;

      const createResponse = await fetch('http://localhost:3002/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '状态流转用户',
          phone: '13900004444'
        })
      });
      
      const createResult = await createResponse.json();
      const reservationId = createResult.data.id;
      
      let reservationCheck = await fetch(
        `http://localhost:3002/api/reservations/${reservationId}`
      ).then(r => r.json());
      
      expect(reservationCheck.data.status).toBe('pending');
      
      await fetch(
        `http://localhost:3002/api/admin/reservations/${reservationId}/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'approved' })
        }
      );
      
      reservationCheck = await fetch(
        `http://localhost:3002/api/reservations/${reservationId}`
      ).then(r => r.json());
      
      expect(reservationCheck.data.status).toBe('approved');
      
      let stallStatus = await fetch(
        `http://localhost:3002/api/stalls?date=${testDate}&time_slot=${testTime}`
      ).then(r => r.json());
      
      expect(stallStatus.data.find(s => s.id === stallId).is_reserved).toBe(true);
      
      await fetch(
        `http://localhost:3002/api/admin/reservations/${reservationId}/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'cancelled' })
        }
      );
      
      reservationCheck = await fetch(
        `http://localhost:3002/api/reservations/${reservationId}`
      ).then(r => r.json());
      
      expect(reservationCheck.data.status).toBe('cancelled');
      
      stallStatus = await fetch(
        `http://localhost:3002/api/stalls?date=${testDate}&time_slot=${testTime}`
      ).then(r => r.json());
      
      expect(stallStatus.data.find(s => s.id === stallId).is_reserved).toBe(false);
    });

    test('rejected状态的预约不占用摊位', async () => {
      const testDate = '2026-06-04';
      const testTime = 'morning';
      const stallId = 4;

      const createResponse = await fetch('http://localhost:3002/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '被拒用户',
          phone: '13900005555'
        })
      });
      
      const createResult = await createResponse.json();
      const reservationId = createResult.data.id;
      
      await fetch(
        `http://localhost:3002/api/admin/reservations/${reservationId}/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'rejected' })
        }
      );
      
      const stallStatus = await fetch(
        `http://localhost:3002/api/stalls?date=${testDate}&time_slot=${testTime}`
      ).then(r => r.json());
      
      expect(stallStatus.data.find(s => s.id === stallId).is_reserved).toBe(false);
      
      const secondUserResponse = await fetch('http://localhost:3002/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '第二个用户',
          phone: '13900006666'
        })
      });
      
      expect(secondUserResponse.status).toBe(201);
    });
  });
});
