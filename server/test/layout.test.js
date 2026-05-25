const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { initTestDatabase, getTestDatabase, closeTestDatabase } = require('./setup');

describe('场景3: 管理员修改布局后预约同步更新', () => {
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
        
        const stall = db.prepare('SELECT * FROM stalls WHERE id = ? AND status = "active"').get(stall_id);
        if (!stall) {
          return res.status(400).json({ success: false, message: '摊位不存在或已禁用' });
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

    app.put('/api/admin/stalls/:id', (req, res) => {
      try {
        const { stall_number, x, y, width, height, status, description } = req.body;
        
        const existing = db.prepare('SELECT * FROM stalls WHERE id = ?').get(req.params.id);
        if (!existing) {
          return res.status(404).json({ success: false, message: '摊位不存在' });
        }
        
        if (status && status === 'inactive') {
          const activeReservations = db.prepare(`
            SELECT COUNT(*) as count FROM reservations 
            WHERE stall_id = ? AND status IN ('pending', 'approved')
          `).get(req.params.id);
          
          if (activeReservations.count > 0) {
            return res.status(400).json({ 
              success: false, 
              message: `该摊位存在 ${activeReservations.count} 个活跃预约，无法禁用`,
              data: { active_reservations_count: activeReservations.count }
            });
          }
        }
        
        if (stall_number !== undefined) {
          const duplicate = db.prepare('SELECT * FROM stalls WHERE stall_number = ? AND id != ?').get(stall_number, req.params.id);
          if (duplicate) {
            return res.status(409).json({ success: false, message: '摊位编号已存在' });
          }
        }
        
        const updates = [];
        const params = [];
        
        if (stall_number !== undefined) {
          updates.push('stall_number = ?');
          params.push(stall_number);
        }
        if (x !== undefined) {
          updates.push('x = ?');
          params.push(x);
        }
        if (y !== undefined) {
          updates.push('y = ?');
          params.push(y);
        }
        if (width !== undefined) {
          updates.push('width = ?');
          params.push(width);
        }
        if (height !== undefined) {
          updates.push('height = ?');
          params.push(height);
        }
        if (status !== undefined) {
          updates.push('status = ?');
          params.push(status);
        }
        if (description !== undefined) {
          updates.push('description = ?');
          params.push(description);
        }
        
        params.push(req.params.id);
        
        const result = db.prepare(`
          UPDATE stalls 
          SET ${updates.join(', ')}
          WHERE id = ?
        `).run(...params);
        
        db.saveDatabase();
        
        const updatedStall = db.prepare('SELECT * FROM stalls WHERE id = ?').get(req.params.id);
        
        const affectedReservations = db.prepare(`
          SELECT COUNT(*) as count FROM reservations WHERE stall_id = ? AND status != 'cancelled'
        `).get(req.params.id);
        
        res.json({ 
          success: true, 
          message: '摊位更新成功',
          data: {
            stall: updatedStall,
            affected_reservations_count: affectedReservations.count,
            note: affectedReservations.count > 0 ? `已同步更新 ${affectedReservations.count} 个相关预约的摊位位置信息` : null
          }
        });
      } catch (error) {
        console.error('更新摊位失败:', error);
        res.status(500).json({ success: false, message: '更新摊位失败' });
      }
    });

    app.post('/api/admin/stalls', (req, res) => {
      try {
        const { stall_number, x, y, width, height, status, description } = req.body;
        
        if (!stall_number || x === undefined || y === undefined) {
          return res.status(400).json({ success: false, message: '摊位编号和位置信息必填' });
        }
        
        const existing = db.prepare('SELECT * FROM stalls WHERE stall_number = ?').get(stall_number);
        if (existing) {
          return res.status(409).json({ success: false, message: '摊位编号已存在' });
        }
        
        const result = db.prepare(`
          INSERT INTO stalls (stall_number, x, y, width, height, status, description)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          stall_number, x, y, width || 80, height || 80, status || 'active', 
          description || `摊位 ${stall_number}`
        );
        
        db.saveDatabase();
        
        res.status(201).json({ 
          success: true, 
          message: '摊位创建成功',
          data: { id: result.lastInsertRowid }
        });
      } catch (error) {
        console.error('创建摊位失败:', error);
        res.status(500).json({ success: false, message: '创建摊位失败' });
      }
    });

    app.delete('/api/admin/stalls/:id', (req, res) => {
      try {
        const stall = db.prepare('SELECT * FROM stalls WHERE id = ?').get(req.params.id);
        if (!stall) {
          return res.status(404).json({ success: false, message: '摊位不存在' });
        }
        
        const hasReservations = db.prepare(`
          SELECT COUNT(*) as count FROM reservations WHERE stall_id = ? AND status != 'cancelled'
        `).get(req.params.id);
        
        if (hasReservations.count > 0) {
          return res.status(400).json({ 
            success: false, 
            message: `该摊位存在 ${hasReservations.count} 个未取消的预约，无法删除`,
            data: { reservation_count: hasReservations.count }
          });
        }
        
        db.prepare('DELETE FROM stalls WHERE id = ?').run(req.params.id);
        db.saveDatabase();
        
        res.json({ success: true, message: `摊位 ${stall.stall_number} 删除成功` });
      } catch (error) {
        console.error('删除摊位失败:', error);
        res.status(500).json({ success: false, message: '删除摊位失败' });
      }
    });

    app.get('/api/admin/reservations', (req, res) => {
      const reservations = db.prepare(`
        SELECT r.*, s.stall_number, s.x, s.y, s.status as stall_status
        FROM reservations r
        LEFT JOIN stalls s ON r.stall_id = s.id
        ORDER BY r.created_at DESC
      `).all();
      
      res.json({ success: true, data: reservations });
    });

    app.get('/api/admin/stalls', (req, res) => {
      const stalls = db.prepare(`
        SELECT s.*, 
          (SELECT COUNT(*) FROM reservations r 
           WHERE r.stall_id = s.id AND r.status != 'cancelled') as reservation_count
        FROM stalls s
        ORDER BY s.stall_number
      `).all();
      
      res.json({ success: true, data: stalls });
    });

    return new Promise((resolve) => {
      server = app.listen(3003, resolve);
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

  describe('3.1 修改摊位位置后预约数据联动', () => {
    test('修改摊位坐标，预约查询时自动获取新坐标', async () => {
      const testDate = '2026-06-10';
      const testTime = 'morning';
      const stallId = 1;

      const createResponse = await fetch('http://localhost:3003/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '布局测试用户',
          phone: '13700001111'
        })
      });
      
      expect(createResponse.status).toBe(201);
      
      let reservationsBefore = await fetch('http://localhost:3003/api/admin/reservations')
        .then(r => r.json());
      
      const reservationBefore = reservationsBefore.data.find(r => r.stall_id === stallId && r.date === testDate);
      const oldX = reservationBefore.x;
      const oldY = reservationBefore.y;
      
      const newX = 100;
      const newY = 300;
      
      const updateStallResponse = await fetch(`http://localhost:3003/api/admin/stalls/${stallId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          x: newX,
          y: newY
        })
      });
      
      expect(updateStallResponse.status).toBe(200);
      const updateResult = await updateStallResponse.json();
      expect(updateResult.success).toBe(true);
      expect(updateResult.data.affected_reservations_count).toBeGreaterThanOrEqual(1);
      
      const reservationsAfter = await fetch('http://localhost:3003/api/admin/reservations')
        .then(r => r.json());
      
      const reservationAfter = reservationsAfter.data.find(r => r.stall_id === stallId && r.date === testDate);
      
      expect(reservationAfter.x).toBe(newX);
      expect(reservationAfter.y).toBe(newY);
      expect(reservationAfter.x).not.toBe(oldX);
      expect(reservationAfter.y).not.toBe(oldY);
    });

    test('修改摊位编号后，预约显示新编号', async () => {
      const testDate = '2026-06-11';
      const testTime = 'afternoon';
      const stallId = 2;

      await fetch('http://localhost:3003/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '编号测试用户',
          phone: '13700002222'
        })
      });
      
      const newStallNumber = 'X1';
      
      await fetch(`http://localhost:3003/api/admin/stalls/${stallId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_number: newStallNumber
        })
      });
      
      const reservations = await fetch('http://localhost:3003/api/admin/reservations')
        .then(r => r.json());
      
      const updatedReservation = reservations.data.find(r => r.stall_id === stallId && r.date === testDate);
      
      expect(updatedReservation.stall_number).toBe(newStallNumber);
    });
  });

  describe('3.2 禁用/删除摊位的前置检查', () => {
    test('有活跃预约的摊位无法禁用', async () => {
      const testDate = '2026-06-12';
      const testTime = 'full';
      const stallId = 3;

      await fetch('http://localhost:3003/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '禁用测试用户',
          phone: '13700003333'
        })
      });
      
      const disableResponse = await fetch(`http://localhost:3003/api/admin/stalls/${stallId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'inactive'
        })
      });
      
      expect(disableResponse.status).toBe(400);
      const disableResult = await disableResponse.json();
      expect(disableResult.success).toBe(false);
      expect(disableResult.message).toContain('活跃预约');
    });

    test('有活跃预约的摊位无法删除', async () => {
      const testDate = '2026-06-13';
      const testTime = 'morning';
      const stallId = 4;

      await fetch('http://localhost:3003/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '删除测试用户',
          phone: '13700004444'
        })
      });
      
      const deleteResponse = await fetch(`http://localhost:3003/api/admin/stalls/${stallId}`, {
        method: 'DELETE'
      });
      
      expect(deleteResponse.status).toBe(400);
      const deleteResult = await deleteResponse.json();
      expect(deleteResult.success).toBe(false);
      expect(deleteResult.message).toContain('无法删除');
    });

    test('没有活跃预约的摊位可以禁用', async () => {
      const stallId = 5;

      const disableResponse = await fetch(`http://localhost:3003/api/admin/stalls/${stallId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'inactive'
        })
      });
      
      expect(disableResponse.status).toBe(200);
      
      const stalls = await fetch('http://localhost:3003/api/admin/stalls')
        .then(r => r.json());
      
      const updatedStall = stalls.data.find(s => s.id === stallId);
      expect(updatedStall.status).toBe('inactive');
    });

    test('禁用后的摊位无法被新用户预约', async () => {
      const testDate = '2026-06-14';
      const testTime = 'morning';
      const stallId = 5;

      const bookResponse = await fetch('http://localhost:3003/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_id: stallId,
          date: testDate,
          time_slot: testTime,
          resident_name: '禁用后预约用户',
          phone: '13700005555'
        })
      });
      
      expect(bookResponse.status).toBe(400);
      const bookResult = await bookResponse.json();
      expect(bookResult.success).toBe(false);
      expect(bookResult.message).toContain('不存在或已禁用');
    });
  });

  describe('3.3 添加新摊位', () => {
    test('可以成功添加新摊位', async () => {
      const newStallNumber = 'Z99';
      
      const createResponse = await fetch('http://localhost:3003/api/admin/stalls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_number: newStallNumber,
          x: 500,
          y: 100,
          width: 100,
          height: 100
        })
      });
      
      expect(createResponse.status).toBe(201);
      const createResult = await createResponse.json();
      expect(createResult.success).toBe(true);
      
      const stalls = await fetch('http://localhost:3003/api/admin/stalls')
        .then(r => r.json());
      
      const newStall = stalls.data.find(s => s.stall_number === newStallNumber);
      expect(newStall).toBeDefined();
      expect(newStall.x).toBe(500);
      expect(newStall.y).toBe(100);
      expect(newStall.width).toBe(100);
      expect(newStall.height).toBe(100);
      expect(newStall.status).toBe('active');
    });

    test('摊位编号不能重复', async () => {
      const duplicateNumber = 'A1';
      
      const createResponse = await fetch('http://localhost:3003/api/admin/stalls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stall_number: duplicateNumber,
          x: 100,
          y: 100
        })
      });
      
      expect(createResponse.status).toBe(409);
      const createResult = await createResponse.json();
      expect(createResult.success).toBe(false);
      expect(createResult.message).toContain('已存在');
    });
  });
});
