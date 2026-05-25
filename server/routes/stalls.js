const express = require('express');
const router = express.Router();
const db = require('../database');

router.get('/', (req, res) => {
  try {
    const { date, time_slot } = req.query;
    
    let stalls = db.prepare('SELECT * FROM stalls ORDER BY stall_number').all();
    
    if (date && time_slot) {
      const reservations = db.prepare(`
        SELECT stall_id FROM reservations 
        WHERE date = ? AND time_slot = ? AND status != 'cancelled'
      `).all(date, time_slot);
      
      const reservedStallIds = new Set(reservations.map(r => r.stall_id));
      
      stalls = stalls.map(stall => ({
        ...stall,
        is_reserved: reservedStallIds.has(stall.id)
      }));
    }
    
    res.json({ success: true, data: stalls });
  } catch (error) {
    console.error('获取摊位列表失败:', error);
    res.status(500).json({ success: false, message: '获取摊位列表失败' });
  }
});

router.get('/:id', (req, res) => {
  try {
    const stall = db.prepare('SELECT * FROM stalls WHERE id = ?').get(req.params.id);
    if (!stall) {
      return res.status(404).json({ success: false, message: '摊位不存在' });
    }
    res.json({ success: true, data: stall });
  } catch (error) {
    console.error('获取摊位信息失败:', error);
    res.status(500).json({ success: false, message: '获取摊位信息失败' });
  }
});

module.exports = router;
