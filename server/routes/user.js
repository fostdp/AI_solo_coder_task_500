const express = require('express');
const router = express.Router();
const db = require('../database');

router.get('/:phone/reservations', (req, res) => {
  try {
    const { phone } = req.params;
    const { status } = req.query;
    
    let query = `
      SELECT r.*, s.stall_number, s.x, s.y, s.width, s.height, s.description as stall_description
      FROM reservations r
      LEFT JOIN stalls s ON r.stall_id = s.id
      WHERE r.phone = ?
    `;
    const params = [phone];
    
    if (status) {
      query += ' AND r.status = ?';
      params.push(status);
    }
    
    query += ' ORDER BY r.date DESC, r.created_at DESC';
    
    const reservations = db.prepare(query).all(...params);
    res.json({ success: true, data: reservations });
  } catch (error) {
    console.error('获取用户预约列表失败:', error);
    res.status(500).json({ success: false, message: '获取用户预约列表失败' });
  }
});

router.get('/:phone/calendar', (req, res) => {
  try {
    const { phone } = req.params;
    const { month } = req.query;
    
    let dateFilter = '';
    let params = [phone];
    
    if (month) {
      dateFilter = ' AND r.date LIKE ?';
      params.push(`${month}%`);
    }
    
    const reservations = db.prepare(`
      SELECT r.id, r.stall_id, r.date, r.time_slot, r.status, s.stall_number
      FROM reservations r
      LEFT JOIN stalls s ON r.stall_id = s.id
      WHERE r.phone = ? AND r.status != 'cancelled'${dateFilter}
      ORDER BY r.date ASC
    `).all(...params);
    
    const calendarData = {};
    reservations.forEach(r => {
      if (!calendarData[r.date]) {
        calendarData[r.date] = [];
      }
      calendarData[r.date].push({
        id: r.id,
        stall_id: r.stall_id,
        stall_number: r.stall_number,
        time_slot: r.time_slot,
        status: r.status
      });
    });
    
    res.json({ success: true, data: calendarData });
  } catch (error) {
    console.error('获取用户日历失败:', error);
    res.status(500).json({ success: false, message: '获取用户日历失败' });
  }
});

router.get('/:phone/statistics', (req, res) => {
  try {
    const { phone } = req.params;
    
    const totalReservations = db.prepare(`
      SELECT COUNT(*) as count FROM reservations WHERE phone = ?
    `).get(phone).count;
    
    const approvedReservations = db.prepare(`
      SELECT COUNT(*) as count FROM reservations WHERE phone = ? AND status = 'approved'
    `).get(phone).count;
    
    const cancelledReservations = db.prepare(`
      SELECT COUNT(*) as count FROM reservations WHERE phone = ? AND status = 'cancelled'
    `).get(phone).count;
    
    const pendingReservations = db.prepare(`
      SELECT COUNT(*) as count FROM reservations WHERE phone = ? AND status = 'pending'
    `).get(phone).count;
    
    const rejectedReservations = db.prepare(`
      SELECT COUNT(*) as count FROM reservations WHERE phone = ? AND status = 'rejected'
    `).get(phone).count;
    
    const uniqueStalls = db.prepare(`
      SELECT COUNT(DISTINCT stall_id) as count FROM reservations WHERE phone = ?
    `).get(phone).count;
    
    const favoriteStalls = db.prepare(`
      SELECT s.stall_number, s.id as stall_id, COUNT(*) as count
      FROM reservations r
      LEFT JOIN stalls s ON r.stall_id = s.id
      WHERE r.phone = ? AND r.status != 'cancelled'
      GROUP BY r.stall_id
      ORDER BY count DESC
      LIMIT 3
    `).all(phone);
    
    const monthlyStats = db.prepare(`
      SELECT SUBSTR(date, 1, 7) as month, COUNT(*) as count
      FROM reservations 
      WHERE phone = ? AND status != 'cancelled'
      GROUP BY month
      ORDER BY month DESC
      LIMIT 6
    `).all(phone);
    
    const activeWaitlist = db.prepare(`
      SELECT COUNT(*) as count FROM waitlists 
      WHERE phone = ? AND status = 'waiting'
    `).get(phone).count;
    
    res.json({
      success: true,
      data: {
        total: totalReservations,
        approved: approvedReservations,
        cancelled: cancelledReservations,
        pending: pendingReservations,
        rejected: rejectedReservations,
        unique_stalls: uniqueStalls,
        favorite_stalls: favoriteStalls,
        monthly_stats: monthlyStats,
        active_waitlist: activeWaitlist
      }
    });
  } catch (error) {
    console.error('获取用户统计失败:', error);
    res.status(500).json({ success: false, message: '获取用户统计失败' });
  }
});

router.post('/:phone/renew', (req, res) => {
  try {
    const { phone } = req.params;
    const { target_date, source_reservation_id } = req.body;
    
    if (!target_date) {
      return res.status(400).json({ success: false, message: '请指定预约日期' });
    }
    
    let sourceReservation;
    
    if (source_reservation_id) {
      sourceReservation = db.prepare(`
        SELECT r.*, s.stall_number
        FROM reservations r
        LEFT JOIN stalls s ON r.stall_id = s.id
        WHERE r.id = ? AND r.phone = ?
      `).get(source_reservation_id, phone);
    } else {
      sourceReservation = db.prepare(`
        SELECT r.*, s.stall_number
        FROM reservations r
        LEFT JOIN stalls s ON r.stall_id = s.id
        WHERE r.phone = ? AND r.status IN ('pending', 'approved')
        ORDER BY r.date DESC
        LIMIT 1
      `).get(phone);
    }
    
    if (!sourceReservation) {
      return res.status(400).json({ success: false, message: '没有找到可续约的预约记录' });
    }
    
    const existing = db.prepare(`
      SELECT * FROM reservations 
      WHERE stall_id = ? AND date = ? AND time_slot = ? AND status != 'cancelled'
    `).get(sourceReservation.stall_id, target_date, sourceReservation.time_slot);
    
    if (existing) {
      const waitlistCount = db.prepare(`
        SELECT COUNT(*) as count FROM waitlists 
        WHERE stall_id = ? AND date = ? AND time_slot = ? AND status = 'waiting'
      `).get(sourceReservation.stall_id, target_date, sourceReservation.time_slot).count;
      
      return res.status(409).json({ 
        success: false, 
        message: `该摊位${sourceReservation.stall_number}在${target_date}该时段已被预约`,
        data: {
          stall_number: sourceReservation.stall_number,
          waitlist_count: waitlistCount
        }
      });
    }
    
    const result = db.prepare(`
      INSERT INTO reservations (stall_id, date, time_slot, resident_name, phone, items, status)
      VALUES (?, ?, ?, ?, ?, ?, 'pending')
    `).run(
      sourceReservation.stall_id,
      target_date,
      sourceReservation.time_slot,
      sourceReservation.resident_name,
      phone,
      sourceReservation.items || ''
    );
    
    db.saveDatabase();
    
    res.status(201).json({
      success: true,
      message: `已成功续约摊位 ${sourceReservation.stall_number}`,
      data: {
        id: result.lastInsertRowid,
        stall_number: sourceReservation.stall_number,
        date: target_date,
        time_slot: sourceReservation.time_slot
      }
    });
  } catch (error) {
    console.error('续约失败:', error);
    res.status(500).json({ success: false, message: '续约失败' });
  }
});

module.exports = router;
