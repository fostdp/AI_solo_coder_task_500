const API_BASE = '/api/admin';

const state = {
  currentTab: 'dashboard',
  editingStall: null,
  stalls: [],
  reservations: [],
  waitlist: [],
  autoRefreshInterval: null
};

function init() {
  bindEvents();
  loadDashboard();
  startAutoRefresh();
}

function startAutoRefresh() {
  if (state.autoRefreshInterval) {
    clearInterval(state.autoRefreshInterval);
  }
  
  state.autoRefreshInterval = setInterval(() => {
    if (state.currentTab === 'dashboard') {
      loadDashboard();
    } else if (state.currentTab === 'waitlist') {
      loadWaitlist();
    }
  }, 10000);
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('filterBtn').addEventListener('click', loadReservations);
  document.getElementById('refreshBtn').addEventListener('click', loadReservations);

  document.getElementById('addStallBtn').addEventListener('click', () => openStallModal());
  document.getElementById('stallModalClose').addEventListener('click', closeStallModal);
  document.getElementById('stallCancelBtn').addEventListener('click', closeStallModal);
  document.getElementById('stallSubmitBtn').addEventListener('click', saveStall);

  window.addEventListener('click', (e) => {
    if (e.target === document.getElementById('stallModal')) {
      closeStallModal();
    }
  });
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  
  document.querySelectorAll('.tab-content').forEach(content => {
    content.style.display = content.id === `${tabName}-tab` ? 'block' : 'none';
  });

  state.currentTab = tabName;

  if (tabName === 'dashboard') loadDashboard();
  if (tabName === 'reservations') loadReservations();
  if (tabName === 'waitlist') loadWaitlist();
  if (tabName === 'layout') loadLayout();
}

async function loadDashboard() {
  try {
    const response = await fetch(`${API_BASE}/dashboard`);
    const result = await response.json();
    
    if (result.success) {
      renderDashboard(result.data);
    }
  } catch (error) {
    console.error('加载大屏数据失败:', error);
  }
}

function renderDashboard(data) {
  document.getElementById('lastRefreshTime').textContent = `(最后更新: ${new Date().toLocaleTimeString()})`;
  document.getElementById('dashTotalStalls').textContent = data.total_stalls;
  document.getElementById('dashReservedToday').textContent = data.total_reserved_today;
  
  const statsResponse = fetch(`${API_BASE}/statistics`).then(r => r.json());
  statsResponse.then(result => {
    if (result.success) {
      document.getElementById('dashPending').textContent = result.data.pendingReservations;
    }
  });
  
  document.getElementById('dashWaitlist').textContent = data.total_waitlist;
  
  const allSlots = Object.values(data.time_slot_stats);
  const totalReserved = allSlots.reduce((sum, s) => sum + s.reserved, 0);
  const totalAvailable = allSlots.reduce((sum, s) => sum + s.available, 0);
  const avgRate = (totalReserved + totalAvailable) > 0 
    ? Math.round((totalReserved / (totalReserved + totalAvailable / 3)) * 100) 
    : 0;
  document.getElementById('dashRate').textContent = `${avgRate}%`;
  
  renderTimeSlotStats(data.time_slot_stats);
  renderAreaStats(data.area_stats);
  renderTopStalls(data.top_stalls);
  renderUpcomingDates(data.upcoming_dates);
}

function renderTimeSlotStats(slots) {
  const container = document.getElementById('timeSlotStats');
  const labels = {
    'morning': '上午 (9:00-12:00)',
    'afternoon': '下午 (14:00-17:00)',
    'full': '全天 (9:00-17:00)'
  };
  const colors = {
    'morning': '#2196f3',
    'afternoon': '#4caf50',
    'full': '#9c27b0'
  };
  
  container.innerHTML = Object.entries(slots).map(([key, slot]) => `
    <div class="time-slot-item">
      <div class="time-slot-label">
        <span>${labels[key]}</span>
        <span>${slot.reserved}/${slot.reserved + slot.available} (${slot.rate}%)</span>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" style="width: ${slot.rate}%; background: ${colors[key]};">
          ${slot.rate > 20 ? slot.rate + '%' : ''}
        </div>
      </div>
    </div>
  `).join('');
}

function renderAreaStats(areas) {
  const container = document.getElementById('areaStats');
  
  if (areas.length === 0) {
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">暂无数据</div>';
    return;
  }
  
  container.innerHTML = areas.map(area => `
    <div class="area-bar">
      <div class="area-label">
        <span>${area.zone}</span>
        <span>${area.reserved_stalls}/${area.total_stalls} (${area.rate}%)</span>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" style="width: ${area.rate}%; background: linear-gradient(135deg, #ff9800, #ff5722);">
          ${area.rate > 20 ? area.rate + '%' : ''}
        </div>
      </div>
    </div>
  `).join('');
}

function renderTopStalls(stalls) {
  const container = document.getElementById('topStalls');
  
  if (stalls.length === 0 || stalls.every(s => s.reservation_count === 0)) {
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">暂无热门摊位</div>';
    return;
  }
  
  const maxCount = Math.max(...stalls.map(s => s.reservation_count), 1);
  
  container.innerHTML = `
    <div class="heatmap-grid">
      ${stalls.map((stall, index) => {
        const intensity = stall.reservation_count > 0 
          ? Math.max(20, Math.min(100, (stall.reservation_count / maxCount) * 100))
          : 20;
        const hue = 120 - (intensity * 1.2);
        return `
          <div class="heatmap-cell" style="background: hsl(${hue}, 70%, 50%);">
            <span class="number">${stall.stall_number}</span>
            <span class="count">${stall.reservation_count}次</span>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderUpcomingDates(dates) {
  const container = document.getElementById('upcomingDates');
  
  if (dates.length === 0) {
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">暂无未来预约</div>';
    return;
  }
  
  const maxCount = Math.max(...dates.map(d => d.count));
  
  container.innerHTML = dates.map(date => {
    const barWidth = maxCount > 0 ? (date.count / maxCount) * 100 : 0;
    return `
      <div class="area-bar">
        <div class="area-label">
          <span>${date.date}</span>
          <span>${date.count} 个预约</span>
        </div>
        <div class="progress-bar">
          <div class="progress-fill" style="width: ${barWidth}%; background: linear-gradient(135deg, #667eea, #764ba2);">
            ${barWidth > 15 ? date.count : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function loadReservations() {
  try {
    const status = document.getElementById('statusFilter').value;
    const date = document.getElementById('dateFilter').value;
    
    let url = `${API_BASE}/reservations`;
    const params = [];
    if (status) params.push(`status=${status}`);
    if (date) params.push(`date=${date}`);
    if (params.length) url += `?${params.join('&')}`;

    const response = await fetch(url);
    const result = await response.json();
    
    if (result.success) {
      state.reservations = result.data;
      renderReservationsTable();
    }
  } catch (error) {
    console.error('加载预约列表失败:', error);
  }
}

function renderReservationsTable() {
  const tbody = document.getElementById('reservationsTable');
  const timeLabels = {
    'morning': '上午',
    'afternoon': '下午',
    'full': '全天'
  };

  if (state.reservations.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 40px;">暂无预约记录</td></tr>';
    return;
  }

  tbody.innerHTML = state.reservations.map(r => `
    <tr>
      <td><strong>${r.stall_number}</strong></td>
      <td>${r.date}</td>
      <td>${timeLabels[r.time_slot] || r.time_slot}</td>
      <td>${r.resident_name}</td>
      <td>${r.phone}</td>
      <td>${r.items || '-'}</td>
      <td><span class="status-badge status-${r.status}">${getStatusLabel(r.status)}</span></td>
      <td>
        ${r.status === 'pending' ? `
          <button class="action-btn approve" onclick="updateReservationStatus(${r.id}, 'approved')">通过</button>
          <button class="action-btn reject" onclick="updateReservationStatus(${r.id}, 'rejected')">拒绝</button>
        ` : r.status === 'approved' ? `
          <button class="action-btn reject" onclick="updateReservationStatus(${r.id}, 'cancelled')">取消</button>
        ` : '-'}
      </td>
    </tr>
  `).join('');
}

function getStatusLabel(status) {
  const labels = {
    'pending': '待审核',
    'approved': '已通过',
    'rejected': '已拒绝',
    'cancelled': '已取消'
  };
  return labels[status] || status;
}

window.updateReservationStatus = async function(id, status) {
  let confirmMsg = '确定要执行此操作吗？';
  if (status === 'cancelled') confirmMsg = '确定要取消这个预约吗？';
  if (status === 'approved') confirmMsg = '确定要通过这个预约吗？';
  if (status === 'rejected') confirmMsg = '确定要拒绝这个预约吗？';
  
  if (!confirm(confirmMsg)) return;

  try {
    const response = await fetch(`${API_BASE}/reservations/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });

    const result = await response.json();
    
    if (result.success) {
      if (result.data.waitlist_notification) {
        const waiter = result.data.waitlist_notification;
        alert(`预约已${status === 'cancelled' ? '取消' : '更新'}！\n\n已通知排队第${waiter.position}位：${waiter.resident_name} (${waiter.phone})\n摊位：${waiter.stall_number}`);
      }
      loadReservations();
      loadDashboard();
    } else {
      alert(result.message || '操作失败');
    }
  } catch (error) {
    console.error('更新预约状态失败:', error);
    alert('网络错误，请稍后重试');
  }
};

async function loadWaitlist() {
  try {
    const response = await fetch(`${API_BASE}/waitlists`);
    const result = await response.json();
    
    if (result.success) {
      state.waitlist = result.data;
      renderWaitlistTable();
    }
  } catch (error) {
    console.error('加载排队列表失败:', error);
  }
}

function renderWaitlistTable() {
  const tbody = document.getElementById('waitlistTable');
  const timeLabels = {
    'morning': '上午',
    'afternoon': '下午',
    'full': '全天'
  };

  if (state.waitlist.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 40px;">暂无排队记录</td></tr>';
    return;
  }

  tbody.innerHTML = state.waitlist.map(w => `
    <tr>
      <td><strong>${w.stall_number}</strong></td>
      <td>${w.date}</td>
      <td>${timeLabels[w.time_slot] || w.time_slot}</td>
      <td>${w.resident_name}</td>
      <td>${w.phone}</td>
      <td><span class="status-badge status-waiting">第 ${w.position} 位</span></td>
      <td>${formatDateTime(w.created_at)}</td>
      <td>
        ${w.notified ? 
          '<span style="color: #4caf50; font-weight: bold;">✓ 已通知</span>' : 
          '<span style="color: #999;">等待中</span>'}
      </td>
    </tr>
  `).join('');
}

function formatDateTime(dateStr) {
  if (!dateStr) return '-';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;
  return date.toLocaleString('zh-CN');
}

async function loadLayout() {
  try {
    const response = await fetch(`${API_BASE}/stalls`);
    const result = await response.json();
    
    if (result.success) {
      state.stalls = result.data;
      renderStallList();
      renderAdminMap();
    }
  } catch (error) {
    console.error('加载摊位列表失败:', error);
  }
}

function renderStallList() {
  const list = document.getElementById('stallList');

  if (state.stalls.length === 0) {
    list.innerHTML = '<div style="text-align: center; padding: 40px;">暂无摊位</div>';
    return;
  }

  list.innerHTML = state.stalls.map(stall => `
    <div class="stall-item">
      <div>
        <strong>${stall.stall_number}</strong>
        <span style="color: #666; font-size: 12px;">(${stall.x}, ${stall.y})</span>
        <span style="margin-left: 8px;">预约: ${stall.reservation_count}</span>
        ${stall.status !== 'active' ? '<span style="color: #f44336; font-size: 12px;">[禁用]</span>' : ''}
      </div>
      <div class="stall-actions">
        <button class="stall-edit-btn" onclick="openStallModal(${stall.id})">编辑</button>
        <button class="stall-delete-btn" onclick="deleteStall(${stall.id})">删除</button>
      </div>
    </div>
  `).join('');
}

function renderAdminMap() {
  const mapGroup = document.getElementById('adminMapGroup');
  mapGroup.innerHTML = '';

  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', '0');
  bg.setAttribute('y', '0');
  bg.setAttribute('width', '600');
  bg.setAttribute('height', '500');
  bg.setAttribute('fill', '#f5f5f5');
  bg.setAttribute('rx', '8');
  mapGroup.appendChild(bg);

  const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  title.setAttribute('x', '300');
  title.setAttribute('y', '40');
  title.setAttribute('text-anchor', 'middle');
  title.setAttribute('font-size', '20');
  title.setAttribute('font-weight', 'bold');
  title.setAttribute('fill', '#333');
  title.textContent = '场地布局预览';
  mapGroup.appendChild(title);

  state.stalls.forEach(stall => {
    const stallGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', stall.x);
    rect.setAttribute('y', stall.y);
    rect.setAttribute('width', stall.width);
    rect.setAttribute('height', stall.height);
    rect.setAttribute('rx', '4');
    rect.setAttribute('stroke', '#333');
    rect.setAttribute('stroke-width', '2');
    
    let fillColor = '#4caf50';
    if (stall.status !== 'active') {
      fillColor = '#9e9e9e';
    } else if (stall.reservation_count > 0) {
      fillColor = '#ff9800';
    }
    rect.setAttribute('fill', fillColor);
    
    stallGroup.appendChild(rect);

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', stall.x + stall.width / 2);
    text.setAttribute('y', stall.y + stall.height / 2 + 5);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '14');
    text.setAttribute('font-weight', 'bold');
    text.setAttribute('fill', 'white');
    text.textContent = stall.stall_number;
    stallGroup.appendChild(text);

    mapGroup.appendChild(stallGroup);
  });
}

async function openStallModal(stallId = null) {
  state.editingStall = null;
  document.getElementById('stallModalTitle').textContent = '添加摊位';
  
  document.getElementById('stallNumber').value = '';
  document.getElementById('stallX').value = 50;
  document.getElementById('stallY').value = 80;
  document.getElementById('stallWidth').value = 80;
  document.getElementById('stallHeight').value = 80;
  document.getElementById('stallDescription').value = '';
  document.getElementById('stallStatus').value = 'active';

  if (stallId) {
    const stall = state.stalls.find(s => s.id === stallId);
    if (stall) {
      state.editingStall = stall;
      document.getElementById('stallModalTitle').textContent = '编辑摊位';
      document.getElementById('stallNumber').value = stall.stall_number;
      document.getElementById('stallX').value = stall.x;
      document.getElementById('stallY').value = stall.y;
      document.getElementById('stallWidth').value = stall.width;
      document.getElementById('stallHeight').value = stall.height;
      document.getElementById('stallDescription').value = stall.description || '';
      document.getElementById('stallStatus').value = stall.status;
    }
  }

  document.getElementById('stallModal').classList.add('active');
}

function closeStallModal() {
  document.getElementById('stallModal').classList.remove('active');
  state.editingStall = null;
}

async function saveStall() {
  const stallNumber = document.getElementById('stallNumber').value.trim();
  const x = parseInt(document.getElementById('stallX').value);
  const y = parseInt(document.getElementById('stallY').value);
  const width = parseInt(document.getElementById('stallWidth').value);
  const height = parseInt(document.getElementById('stallHeight').value);
  const description = document.getElementById('stallDescription').value.trim();
  const status = document.getElementById('stallStatus').value;

  if (!stallNumber || isNaN(x) || isNaN(y)) {
    alert('请填写完整信息');
    return;
  }

  const data = {
    stall_number: stallNumber,
    x, y, width, height,
    description: description || `摊位 ${stallNumber}`,
    status
  };

  try {
    let response;
    if (state.editingStall) {
      response = await fetch(`${API_BASE}/stalls/${state.editingStall.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
    } else {
      response = await fetch(`${API_BASE}/stalls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
    }

    const result = await response.json();
    
    if (result.success) {
      closeStallModal();
      loadLayout();
      loadDashboard();
    } else {
      alert(result.message || '保存失败');
    }
  } catch (error) {
    console.error('保存摊位失败:', error);
    alert('网络错误，请稍后重试');
  }
}

window.deleteStall = async function(id) {
  if (!confirm('确定要删除这个摊位吗？如果该摊位有预约记录则无法删除。')) {
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/stalls/${id}`, {
      method: 'DELETE'
    });

    const result = await response.json();
    
    if (result.success) {
      loadLayout();
      loadDashboard();
    } else {
      alert(result.message || '删除失败');
    }
  } catch (error) {
    console.error('删除摊位失败:', error);
    alert('网络错误，请稍后重试');
  }
};

init();
