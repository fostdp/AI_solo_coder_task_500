const express = require('express');
const router = express.Router();
const db = require('../database');

router.get('/:stallId/:date/:timeSlot', (req, res) => {
  try {
    const { stallId, date, timeSlot } = req.params;
    
    const waitlist = db.prepare(`
      SELECT w.*, s.stall_number, s.description as stall_description
      FROM waitlists w
      LEFT JOIN stalls s ON w.stall_id = s.id
      WHERE w.stall_id = ? AND w.date = ? AND w.time_slot = ? AND w.status = 'waiting'
      ORDER BY w.position ASC
    `).all(stallId, date, timeSlot);
    
    res.json({ success: true, data: waitlist });
  } catch (error) {
    console.error('获取排队列表失败:', error);
    res.status(500).json({ success: false, message: '获取排队列表失败' });
  }
});

router.post('/', (req, res) => {
  try {
    const { stall_id, date, time_slot, resident_name, phone, items } = req.body;
    
    if (!stall_id || !date || !time_slot || !resident_name || !phone) {
      return res.status(400).json({ success: false, message: '请填写完整信息' });
    }
    
    const existingReservation = db.prepare(`
      SELECT * FROM reservations 
      WHERE stall_id = ? AND date = ? AND time_slot = ? AND status IN ('pending', 'approved')
    `).get(stall_id, date, time_slot);
    
    if (!existingReservation) {
      return res.status(400).json({ 
        success: false, 
        message: '该摊位该时段可直接预约，无需排队' 
      });
    }
    
    const existingWaitlist = db.prepare(`
      SELECT * FROM waitlists 
      WHERE stall_id = ? AND date = ? AND time_slot = ? AND phone = ? AND status = 'waiting'
    `).get(stall_id, date, time_slot, phone);
    
    if (existingWaitlist) {
      return res.status(409).json({ 
        success: false, 
        message: '您已在该摊位的排队队列中',
        data: { position: existingWaitlist.position }
      });
    }
    
    const currentCount = db.prepare(`
      SELECT COUNT(*) as count FROM waitlists 
      WHERE stall_id = ? AND date = ? AND time_slot = ? AND status = 'waiting'
    `).get(stall_id, date, time_slot);
    
    const position = (currentCount.count || 0) + 1;
    
    const result = db.prepare(`
      INSERT INTO waitlists (stall_id, date, time_slot, resident_name, phone, items, position, status, notified)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', 0)
    `).run(stall_id, date, time_slot, resident_name, phone, items || '', position);
    
    db.saveDatabase();
    
    res.status(201).json({ 
      success: true, 
      message: `已加入排队队列，当前第${position}位`,
      data: { 
        id: result.lastInsertRowid,
        position,
        stall_number: existingReservation.stall_number
      }
    });
  } catch (error) {
    console.error('加入排队失败:', error);
    res.status(500).json({ success: false, message: '加入排队失败' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    
    const waitlistItem = db.prepare(`
      SELECT * FROM waitlists WHERE id = ? AND status = 'waiting'
    `).get(id);
    
    if (!waitlistItem) {
      return res.status(404).json({ success: false, message: '排队记录不存在' });
    }
    
    db.prepare(`
      UPDATE waitlists SET status = 'cancelled' WHERE id = ?
    `).run(id);
    
    db.prepare(`
      UPDATE waitlists 
      SET position = position - 1 
      WHERE stall_id = ? AND date = ? AND time_slot = ? 
        AND position > ? AND status = 'waiting'
    `).run(waitlistItem.stall_id, waitlistItem.date, waitlistItem.time_slot, waitlistItem.position);
    
    db.saveDatabase();
    
    res.json({ success: true, message: '已退出排队队列' });
  } catch (error) {
    console.error('退出排队失败:', error);
    res.status(500).json({ success: false, message: '退出排队失败' });
  }
});

router.get('/my/:phone', (req, res) => {
  try {
    const { phone } = req.params;
    
    const waitlists = db.prepare(`
      SELECT w.*, s.stall_number, s.description as stall_description
      FROM waitlists w
      LEFT JOIN stalls s ON w.stall_id = s.id
      WHERE w.phone = ? AND w.status = 'waiting'
      ORDER BY w.created_at ASC
    `).all(phone);
    
    res.json({ success: true, data: waitlists });
  } catch (error) {
    console.error('获取我的排队列表失败:', error);
    res.status(500).json({ success: false, message: '获取我的排队列表失败' });
  }
});

module.exports = router;
