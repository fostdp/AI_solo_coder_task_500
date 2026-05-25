const express = require('express');
const router = express.Router();
const db = require('../database');

router.get('/', (req, res) => {
  try {
    const { date, stall_id } = req.query;
    
    let query = `
      SELECT r.*, s.stall_number, s.description as stall_description
      FROM reservations r
      LEFT JOIN stalls s ON r.stall_id = s.id
      WHERE 1=1
    `;
    const params = [];
    
    if (date) {
      query += ' AND r.date = ?';
      params.push(date);
    }
    
    if (stall_id) {
      query += ' AND r.stall_id = ?';
      params.push(stall_id);
    }
    
    query += ' ORDER BY r.created_at DESC';
    
    const reservations = db.prepare(query).all(...params);
    res.json({ success: true, data: reservations });
  } catch (error) {
    console.error('获取预约列表失败:', error);
    res.status(500).json({ success: false, message: '获取预约列表失败' });
  }
});

router.post('/', (req, res) => {
  try {
    const { stall_id, date, time_slot, resident_name, phone, items } = req.body;
    
    if (!stall_id || !date || !time_slot || !resident_name || !phone) {
      return res.status(400).json({ 
        success: false, 
        message: '请填写完整信息' 
      });
    }
    
    const existing = db.prepare(`
      SELECT * FROM reservations 
      WHERE stall_id = ? AND date = ? AND time_slot = ? AND status != 'cancelled'
    `).get(stall_id, date, time_slot);
    
    if (existing) {
      return res.status(409).json({ 
        success: false, 
        message: '该摊位在该时间段已被预约' 
      });
    }
    
    const result = db.prepare(`
      INSERT INTO reservations (stall_id, date, time_slot, resident_name, phone, items, status)
      VALUES (?, ?, ?, ?, ?, ?, 'pending')
    `).run(stall_id, date, time_slot, resident_name, phone, items);
    
    res.status(201).json({ 
      success: true, 
      message: '预约成功',
      data: { id: result.lastInsertRowid }
    });
  } catch (error) {
    console.error('创建预约失败:', error);
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ 
        success: false, 
        message: '该摊位在该时间段已被预约' 
      });
    }
    res.status(500).json({ success: false, message: '创建预约失败' });
  }
});

router.get('/:id', (req, res) => {
  try {
    const reservation = db.prepare(`
      SELECT r.*, s.stall_number, s.description as stall_description
      FROM reservations r
      LEFT JOIN stalls s ON r.stall_id = s.id
      WHERE r.id = ?
    `).get(req.params.id);
    
    if (!reservation) {
      return res.status(404).json({ success: false, message: '预约不存在' });
    }
    
    res.json({ success: true, data: reservation });
  } catch (error) {
    console.error('获取预约信息失败:', error);
    res.status(500).json({ success: false, message: '获取预约信息失败' });
  }
});

module.exports = router;
