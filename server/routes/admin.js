const express = require('express');
const router = express.Router();
const db = require('../database');

router.get('/reservations', (req, res) => {
  try {
    const { status, date } = req.query;
    
    let query = `
      SELECT r.*, s.stall_number, s.x, s.y, s.status as stall_status, s.description as stall_description
      FROM reservations r
      LEFT JOIN stalls s ON r.stall_id = s.id
      WHERE 1=1
    `;
    const params = [];
    
    if (status) {
      query += ' AND r.status = ?';
      params.push(status);
    }
    
    if (date) {
      query += ' AND r.date = ?';
      params.push(date);
    }
    
    query += ' ORDER BY r.created_at DESC';
    
    const reservations = db.prepare(query).all(...params);
    res.json({ success: true, data: reservations });
  } catch (error) {
    console.error('获取预约列表失败:', error);
    res.status(500).json({ success: false, message: '获取预约列表失败' });
  }
});

router.put('/reservations/:id/status', (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ['pending', 'approved', 'rejected', 'cancelled'];
    
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ 
        success: false, 
        message: '无效的状态值' 
      });
    }
    
    const reservation = db.prepare(`
      SELECT r.*, s.stall_number 
      FROM reservations r 
      LEFT JOIN stalls s ON r.stall_id = s.id 
      WHERE r.id = ?
    `).get(req.params.id);
    
    if (!reservation) {
      return res.status(404).json({ 
        success: false, 
        message: '预约不存在' 
      });
    }
    
    const result = db.prepare(`
      UPDATE reservations SET status = ? WHERE id = ?
    `).run(status, req.params.id);
    
    let waitlistNotification = null;
    if (status === 'cancelled') {
      const firstWaiter = db.prepare(`
        SELECT w.*, s.stall_number
        FROM waitlists w
        LEFT JOIN stalls s ON w.stall_id = s.id
        WHERE w.stall_id = ? AND w.date = ? AND w.time_slot = ? AND w.status = 'waiting'
        ORDER BY w.position ASC
        LIMIT 1
      `).get(reservation.stall_id, reservation.date, reservation.time_slot);
      
      if (firstWaiter) {
        db.prepare(`
          UPDATE waitlists SET notified = 1 WHERE id = ?
        `).run(firstWaiter.id);
        
        waitlistNotification = {
          position: firstWaiter.position,
          phone: firstWaiter.phone,
          resident_name: firstWaiter.resident_name,
          stall_number: firstWaiter.stall_number
        };
      }
    }
    
    db.saveDatabase();
    
    res.json({ 
      success: true, 
      message: '状态更新成功',
      data: {
        previous_status: reservation.status,
        new_status: status,
        waitlist_notification: waitlistNotification
      }
    });
  } catch (error) {
    console.error('更新预约状态失败:', error);
    res.status(500).json({ success: false, message: '更新预约状态失败' });
  }
});

router.get('/stalls', (req, res) => {
  try {
    const stalls = db.prepare(`
      SELECT s.*, 
        (SELECT COUNT(*) FROM reservations r 
         WHERE r.stall_id = s.id AND r.status != 'cancelled') as reservation_count
      FROM stalls s
      ORDER BY s.stall_number
    `).all();
    
    res.json({ success: true, data: stalls });
  } catch (error) {
    console.error('获取摊位列表失败:', error);
    res.status(500).json({ success: false, message: '获取摊位列表失败' });
  }
});

router.post('/stalls', (req, res) => {
  try {
    const { stall_number, x, y, width, height, status, description } = req.body;
    
    if (!stall_number || x === undefined || y === undefined) {
      return res.status(400).json({ 
        success: false, 
        message: '摊位编号和位置信息必填' 
      });
    }
    
    const existing = db.prepare('SELECT * FROM stalls WHERE stall_number = ?').get(stall_number);
    if (existing) {
      return res.status(409).json({ 
        success: false, 
        message: '摊位编号已存在' 
      });
    }
    
    const result = db.prepare(`
      INSERT INTO stalls (stall_number, x, y, width, height, status, description)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      stall_number, 
      x, 
      y, 
      width || 80, 
      height || 80, 
      status || 'active', 
      description || `摊位 ${stall_number}`
    );
    
    db.saveDatabase();
    
    res.status(201).json({ 
      success: true, 
      message: '摊位创建成功',
      data: { 
        id: result.lastInsertRowid,
        stall_number,
        x, y, width: width || 80, height: height || 80
      }
    });
  } catch (error) {
    console.error('创建摊位失败:', error);
    res.status(500).json({ success: false, message: '创建摊位失败' });
  }
});

router.put('/stalls/:id', (req, res) => {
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
          message: '该摊位存在待处理或已通过的预约，无法禁用。请先取消相关预约。' 
        });
      }
    }
    
    if (stall_number) {
      const duplicate = db.prepare('SELECT * FROM stalls WHERE stall_number = ? AND id != ?').get(stall_number, req.params.id);
      if (duplicate) {
        return res.status(409).json({ 
          success: false, 
          message: '摊位编号已存在' 
        });
      }
    }
    
    const newStallNumber = stall_number || existing.stall_number;
    
    const result = db.prepare(`
      UPDATE stalls 
      SET stall_number = COALESCE(?, stall_number),
          x = COALESCE(?, x),
          y = COALESCE(?, y),
          width = COALESCE(?, width),
          height = COALESCE(?, height),
          status = COALESCE(?, status),
          description = COALESCE(?, description)
      WHERE id = ?
    `).run(stall_number, x, y, width, height, status, description, req.params.id);
    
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
        note: affectedReservations.count > 0 ? '已有预约的摊位位置信息已同步更新' : null
      }
    });
  } catch (error) {
    console.error('更新摊位失败:', error);
    res.status(500).json({ success: false, message: '更新摊位失败' });
  }
});

router.delete('/stalls/:id', (req, res) => {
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
        message: `该摊位存在 ${hasReservations.count} 个未取消的预约，无法删除。请先取消相关预约。` 
      });
    }
    
    const result = db.prepare('DELETE FROM stalls WHERE id = ?').run(req.params.id);
    
    db.saveDatabase();
    
    res.json({ 
      success: true, 
      message: `摊位 ${stall.stall_number} 删除成功` 
    });
  } catch (error) {
    console.error('删除摊位失败:', error);
    res.status(500).json({ success: false, message: '删除摊位失败' });
  }
});

router.get('/statistics', (req, res) => {
  try {
    const totalStalls = db.prepare('SELECT COUNT(*) as count FROM stalls').get().count;
    const activeStalls = db.prepare("SELECT COUNT(*) as count FROM stalls WHERE status = 'active'").get().count;
    const totalReservations = db.prepare('SELECT COUNT(*) as count FROM reservations').get().count;
    const pendingReservations = db.prepare("SELECT COUNT(*) as count FROM reservations WHERE status = 'pending'").get().count;
    const approvedReservations = db.prepare("SELECT COUNT(*) as count FROM reservations WHERE status = 'approved'").get().count;
    const cancelledReservations = db.prepare("SELECT COUNT(*) as count FROM reservations WHERE status = 'cancelled'").get().count;
    
    const dateStats = db.prepare(`
      SELECT date, COUNT(*) as count 
      FROM reservations 
      WHERE status != 'cancelled'
      GROUP BY date 
      ORDER BY date 
      LIMIT 7
    `).all();
    
    res.json({
      success: true,
      data: {
        totalStalls,
        activeStalls,
        totalReservations,
        pendingReservations,
        approvedReservations,
        cancelledReservations,
        dateStats
      }
    });
  } catch (error) {
    console.error('获取统计数据失败:', error);
    res.status(500).json({ success: false, message: '获取统计数据失败' });
  }
});

router.get('/dashboard', (req, res) => {
  try {
    const { date } = req.query;
    const today = new Date().toISOString().split('T')[0];
    const targetDate = date || today;
    
    const totalStalls = db.prepare('SELECT COUNT(*) as count FROM stalls WHERE status = "active"').get().count;
    
    const timeSlots = ['morning', 'afternoon', 'full'];
    const timeSlotStats = {};
    
    timeSlots.forEach(slot => {
      const reserved = db.prepare(`
        SELECT COUNT(DISTINCT stall_id) as count 
        FROM reservations 
        WHERE date = ? AND time_slot = ? AND status IN ('pending', 'approved')
      `).get(targetDate, slot).count;
      
      const rate = totalStalls > 0 ? Math.round((reserved / totalStalls) * 100) : 0;
      timeSlotStats[slot] = {
        reserved,
        available: totalStalls - reserved,
        rate
      };
    });
    
    const totalReservedToday = db.prepare(`
      SELECT COUNT(*) as count 
      FROM reservations 
      WHERE date = ? AND status IN ('pending', 'approved')
    `).get(targetDate).count;
    
    const areaStats = db.prepare(`
      SELECT 
        SUBSTR(s.stall_number, 1, 1) as zone,
        COUNT(DISTINCT s.id) as total_stalls,
        COUNT(DISTINCT r.stall_id) as reserved_stalls
      FROM stalls s
      LEFT JOIN reservations r ON s.id = r.stall_id 
        AND r.date = ? 
        AND r.status IN ('pending', 'approved')
      WHERE s.status = 'active'
      GROUP BY SUBSTR(s.stall_number, 1, 1)
      ORDER BY zone
    `).all(targetDate);
    
    const areaData = areaStats.map(area => ({
      zone: `${area.zone}区`,
      total_stalls: area.total_stalls,
      reserved_stalls: area.reserved_stalls,
      rate: area.total_stalls > 0 ? Math.round((area.reserved_stalls / area.total_stalls) * 100) : 0
    }));
    
    const topStalls = db.prepare(`
      SELECT 
        s.stall_number,
        s.id as stall_id,
        COUNT(r.id) as reservation_count
      FROM stalls s
      LEFT JOIN reservations r ON s.id = r.stall_id 
        AND r.status IN ('pending', 'approved')
        AND r.date >= date('now', '-30 days')
      WHERE s.status = 'active'
      GROUP BY s.id
      ORDER BY reservation_count DESC
      LIMIT 5
    `).all();
    
    const totalWaitlist = db.prepare(`
      SELECT COUNT(*) as count FROM waitlists WHERE status = 'waiting'
    `).get().count;
    
    const upcomingDates = db.prepare(`
      SELECT date, COUNT(*) as count 
      FROM reservations 
      WHERE date >= ? AND status IN ('pending', 'approved')
      GROUP BY date 
      ORDER BY date 
      LIMIT 7
    `).all(targetDate);
    
    res.json({
      success: true,
      data: {
        date: targetDate,
        total_stalls: totalStalls,
        total_reserved_today: totalReservedToday,
        time_slot_stats: timeSlotStats,
        area_stats: areaData,
        top_stalls: topStalls,
        total_waitlist: totalWaitlist,
        upcoming_dates: upcomingDates
      }
    });
  } catch (error) {
    console.error('获取大屏数据失败:', error);
    res.status(500).json({ success: false, message: '获取大屏数据失败' });
  }
});

router.get('/waitlists', (req, res) => {
  try {
    const { date, time_slot } = req.query;
    
    let query = `
      SELECT w.*, s.stall_number, s.description as stall_description
      FROM waitlists w
      LEFT JOIN stalls s ON w.stall_id = s.id
      WHERE w.status = 'waiting'
    `;
    const params = [];
    
    if (date) {
      query += ' AND w.date = ?';
      params.push(date);
    }
    
    if (time_slot) {
      query += ' AND w.time_slot = ?';
      params.push(time_slot);
    }
    
    query += ' ORDER BY w.date, w.position ASC';
    
    const waitlists = db.prepare(query).all(...params);
    res.json({ success: true, data: waitlists });
  } catch (error) {
    console.error('获取排队列表失败:', error);
    res.status(500).json({ success: false, message: '获取排队列表失败' });
  }
});

module.exports = router;
