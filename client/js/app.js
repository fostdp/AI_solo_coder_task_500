const API_BASE = '/api';

const state = {
  stalls: [],
  selectedStall: null,
  scale: 1,
  translateX: 0,
  translateY: 0,
  isDragging: false,
  startX: 0,
  startY: 0,
  selectedDate: '',
  selectedTimeSlot: 'morning',
  isSubmitting: false,
  currentPhone: ''
};

const mapSvg = document.getElementById('mapSvg');
const mapGroup = document.getElementById('mapGroup');
const bookingModal = document.getElementById('bookingModal');
const waitlistModal = document.getElementById('waitlistModal');
const profileModal = document.getElementById('profileModal');
const successModal = document.getElementById('successModal');
const dateInput = document.getElementById('date');
const timeSlotSelect = document.getElementById('timeSlot');
const loadMapBtn = document.getElementById('loadMapBtn');

let autoRefreshInterval = null;

function init() {
  setDefaultDate();
  bindEvents();
  startAutoRefresh();
}

function startAutoRefresh() {
  if (autoRefreshInterval) clearInterval(autoRefreshInterval);
  autoRefreshInterval = setInterval(() => {
    if (!bookingModal.classList.contains('active') && 
        !waitlistModal.classList.contains('active') && 
        !successModal.classList.contains('active') &&
        !profileModal.classList.contains('active')) {
      refreshStallsQuietly();
    }
  }, 10000);
}

function setDefaultDate() {
  const today = new Date();
  const nextSaturday = new Date(today);
  nextSaturday.setDate(today.getDate() + ((6 - today.getDay() + 7) % 7) || 7);
  const dateStr = nextSaturday.toISOString().split('T')[0];
  dateInput.value = dateStr;
  state.selectedDate = dateStr;
}

function bindEvents() {
  loadMapBtn.addEventListener('click', loadStalls);
  
  dateInput.addEventListener('change', (e) => {
    state.selectedDate = e.target.value;
  });
  
  timeSlotSelect.addEventListener('change', (e) => {
    state.selectedTimeSlot = e.target.value;
  });

  document.getElementById('zoomIn').addEventListener('click', () => zoom(1.2));
  document.getElementById('zoomOut').addEventListener('click', () => zoom(0.8));
  document.getElementById('resetView').addEventListener('click', resetView);

  mapSvg.addEventListener('wheel', handleWheel);
  mapSvg.addEventListener('mousedown', handleMouseDown);
  mapSvg.addEventListener('mousemove', handleMouseMove);
  mapSvg.addEventListener('mouseup', handleMouseUp);
  mapSvg.addEventListener('mouseleave', handleMouseUp);

  mapSvg.addEventListener('touchstart', handleTouchStart, { passive: false });
  mapSvg.addEventListener('touchmove', handleTouchMove, { passive: false });
  mapSvg.addEventListener('touchend', handleTouchEnd);

  document.querySelector('.close').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  document.getElementById('submitBtn').addEventListener('click', submitBooking);

  document.getElementById('closeWaitlist').addEventListener('click', closeWaitlistModal);
  document.getElementById('cancelWaitlistBtn').addEventListener('click', closeWaitlistModal);
  document.getElementById('submitWaitlistBtn').addEventListener('click', submitWaitlist);

  document.getElementById('toggleProfile').addEventListener('click', toggleProfile);
  document.getElementById('closeProfile').addEventListener('click', closeProfile);
  document.getElementById('loadProfileBtn').addEventListener('click', loadProfile);
  document.getElementById('renewBtn').addEventListener('click', handleRenew);

  document.getElementById('closeSuccessBtn').addEventListener('click', () => {
    successModal.classList.remove('active');
    loadStalls();
  });

  window.addEventListener('click', (e) => {
    if (e.target === bookingModal) closeModal();
    if (e.target === waitlistModal) closeWaitlistModal();
    if (e.target === profileModal) closeProfile();
    if (e.target === successModal) {
      successModal.classList.remove('active');
      loadStalls();
    }
  });
}

async function refreshStallsQuietly() {
  if (!state.selectedDate || state.stalls.length === 0) return;
  
  try {
    const response = await fetch(
      `${API_BASE}/stalls?date=${state.selectedDate}&time_slot=${state.selectedTimeSlot}`
    );
    const result = await response.json();
    
    if (result.success) {
      const oldReserved = new Set(state.stalls.filter(s => s.is_reserved).map(s => s.id));
      state.stalls = result.data;
      const newReserved = new Set(state.stalls.filter(s => s.is_reserved).map(s => s.id));
      
      if (oldReserved.size !== newReserved.size) {
        renderMap();
      }
    }
  } catch (error) {
    console.log('静默刷新失败:', error);
  }
}

async function loadStalls() {
  if (!state.selectedDate) {
    alert('请先选择日期');
    return;
  }

  loadMapBtn.disabled = true;
  loadMapBtn.textContent = '加载中...';

  try {
    const response = await fetch(
      `${API_BASE}/stalls?date=${state.selectedDate}&time_slot=${state.selectedTimeSlot}`
    );
    const result = await response.json();
    
    if (result.success) {
      state.stalls = result.data;
      renderMap();
    } else {
      alert('加载摊位失败');
    }
  } catch (error) {
    console.error('加载摊位失败:', error);
    alert('网络错误，请稍后重试');
  } finally {
    loadMapBtn.disabled = false;
    loadMapBtn.textContent = '加载场地';
  }
}

function renderMap() {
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
  title.textContent = '社区跳蚤市场平面图';
  mapGroup.appendChild(title);

  const entrance = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const entranceRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  entranceRect.setAttribute('x', '250');
  entranceRect.setAttribute('y', '430');
  entranceRect.setAttribute('width', '100');
  entranceRect.setAttribute('height', '40');
  entranceRect.setAttribute('fill', '#2196f3');
  entranceRect.setAttribute('rx', '4');
  entrance.appendChild(entranceRect);

  const entranceText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  entranceText.setAttribute('x', '300');
  entranceText.setAttribute('y', '455');
  entranceText.setAttribute('text-anchor', 'middle');
  entranceText.setAttribute('font-size', '14');
  entranceText.setAttribute('font-weight', 'bold');
  entranceText.setAttribute('fill', 'white');
  entranceText.textContent = '入口';
  entrance.appendChild(entranceText);
  mapGroup.appendChild(entrance);

  const rowLabels = ['A区', 'B区', 'C区'];
  rowLabels.forEach((label, i) => {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', '20');
    text.setAttribute('y', 120 + i * 120);
    text.setAttribute('font-size', '14');
    text.setAttribute('font-weight', 'bold');
    text.setAttribute('fill', '#666');
    text.textContent = label;
    mapGroup.appendChild(text);
  });

  state.stalls.forEach(stall => {
    if (stall.status !== 'active') return;

    const stallGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    stallGroup.setAttribute('data-stall-id', stall.id);
    stallGroup.style.cursor = 'pointer';

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', stall.x);
    rect.setAttribute('y', stall.y);
    rect.setAttribute('width', stall.width);
    rect.setAttribute('height', stall.height);
    rect.setAttribute('rx', '4');
    rect.classList.add('stall-rect');
    
    if (stall.is_reserved) {
      rect.classList.add('reserved');
    } else {
      rect.classList.add('available');
    }
    
    stallGroup.appendChild(rect);

    const numberText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    numberText.setAttribute('x', stall.x + stall.width / 2);
    numberText.setAttribute('y', stall.y + stall.height / 2 - 5);
    numberText.classList.add('stall-text');
    numberText.textContent = stall.stall_number;
    stallGroup.appendChild(numberText);

    const statusText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    statusText.setAttribute('x', stall.x + stall.width / 2);
    statusText.setAttribute('y', stall.y + stall.height / 2 + 15);
    statusText.classList.add('stall-label');
    statusText.textContent = stall.is_reserved ? '已约' : '空闲';
    stallGroup.appendChild(statusText);

    stallGroup.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleStallClick(stall);
    });

    mapGroup.appendChild(stallGroup);
  });

  updateTransform();
}

async function handleStallClick(stall) {
  if (stall.is_reserved) {
    await openWaitlistModal(stall);
  } else {
    selectStall(stall);
  }
}

function selectStall(stall) {
  if (stall.is_reserved) return;

  if (state.selectedStall) {
    const prevGroup = mapGroup.querySelector(`[data-stall-id="${state.selectedStall.id}"]`);
    if (prevGroup) {
      const rect = prevGroup.querySelector('.stall-rect');
      rect.classList.remove('selected');
      rect.classList.add('available');
    }
  }

  state.selectedStall = stall;
  const currentGroup = mapGroup.querySelector(`[data-stall-id="${stall.id}"]`);
  if (currentGroup) {
    const rect = currentGroup.querySelector('.stall-rect');
    rect.classList.remove('available');
    rect.classList.add('selected');
  }

  openBookingModal(stall);
}

function openBookingModal(stall) {
  document.getElementById('modalStallNumber').textContent = stall.stall_number;
  document.getElementById('modalDate').textContent = state.selectedDate;
  
  const timeLabels = {
    'morning': '上午 (9:00-12:00)',
    'afternoon': '下午 (14:00-17:00)',
    'full': '全天 (9:00-17:00)'
  };
  document.getElementById('modalTime').textContent = timeLabels[state.selectedTimeSlot];

  document.getElementById('residentName').value = '';
  document.getElementById('phone').value = state.currentPhone;
  document.getElementById('items').value = '';

  bookingModal.classList.add('active');
}

function closeModal() {
  bookingModal.classList.remove('active');
  
  if (state.selectedStall) {
    const currentGroup = mapGroup.querySelector(`[data-stall-id="${state.selectedStall.id}"]`);
    if (currentGroup) {
      const rect = currentGroup.querySelector('.stall-rect');
      rect.classList.remove('selected');
      rect.classList.add('available');
    }
    state.selectedStall = null;
  }
}

async function submitBooking() {
  if (state.isSubmitting) return;

  const name = document.getElementById('residentName').value.trim();
  const phone = document.getElementById('phone').value.trim();
  const items = document.getElementById('items').value.trim();

  if (!name || !phone) {
    alert('请填写姓名和电话');
    return;
  }

  if (!state.selectedStall) {
    alert('请选择摊位');
    return;
  }

  state.currentPhone = phone;
  state.isSubmitting = true;
  const submitBtn = document.getElementById('submitBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = '提交中...';

  try {
    const response = await fetch(`${API_BASE}/reservations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stall_id: state.selectedStall.id,
        date: state.selectedDate,
        time_slot: state.selectedTimeSlot,
        resident_name: name,
        phone: phone,
        items: items
      })
    });

    const result = await response.json();

    if (result.success) {
      bookingModal.classList.remove('active');
      document.getElementById('successTitle').textContent = '预约成功！';
      document.getElementById('successMessage').textContent = '您的摊位已锁定，请等待管理员审核';
      successModal.classList.add('active');
      state.selectedStall = null;
    } else {
      alert(result.message || '预约失败');
      if (result.message && result.message.includes('已被预约')) {
        bookingModal.classList.remove('active');
        state.selectedStall = null;
        await loadStalls();
      }
    }
  } catch (error) {
    console.error('提交预约失败:', error);
    alert('网络错误，请稍后重试');
  } finally {
    state.isSubmitting = false;
    submitBtn.disabled = false;
    submitBtn.textContent = '确认预约';
  }
}

async function openWaitlistModal(stall) {
  document.getElementById('waitlistStallNumber').textContent = stall.stall_number;
  document.getElementById('waitlistDate').textContent = state.selectedDate;
  
  const timeLabels = {
    'morning': '上午 (9:00-12:00)',
    'afternoon': '下午 (14:00-17:00)',
    'full': '全天 (9:00-17:00)'
  };
  document.getElementById('waitlistTime').textContent = timeLabels[state.selectedTimeSlot];
  document.getElementById('waitlistName').value = '';
  document.getElementById('waitlistPhone').value = state.currentPhone;

  try {
    const response = await fetch(
      `${API_BASE}/waitlists/${stall.id}/${state.selectedDate}/${state.selectedTimeSlot}`
    );
    const result = await response.json();
    if (result.success) {
      document.getElementById('waitlistCount').textContent = result.data.length;
    }
  } catch (error) {
    console.error('获取排队信息失败:', error);
  }

  state.selectedStall = stall;
  waitlistModal.classList.add('active');
}

function closeWaitlistModal() {
  waitlistModal.classList.remove('active');
  state.selectedStall = null;
}

async function submitWaitlist() {
  if (state.isSubmitting) return;

  const name = document.getElementById('waitlistName').value.trim();
  const phone = document.getElementById('waitlistPhone').value.trim();

  if (!name || !phone) {
    alert('请填写姓名和电话');
    return;
  }

  if (!state.selectedStall) {
    alert('请选择摊位');
    return;
  }

  state.currentPhone = phone;
  state.isSubmitting = true;
  const submitBtn = document.getElementById('submitWaitlistBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = '提交中...';

  try {
    const response = await fetch(`${API_BASE}/waitlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stall_id: state.selectedStall.id,
        date: state.selectedDate,
        time_slot: state.selectedTimeSlot,
        resident_name: name,
        phone: phone
      })
    });

    const result = await response.json();

    if (result.success) {
      waitlistModal.classList.remove('active');
      document.getElementById('successTitle').textContent = '加入排队成功！';
      document.getElementById('successMessage').textContent = result.message;
      successModal.classList.add('active');
      state.selectedStall = null;
    } else {
      alert(result.message || '加入排队失败');
    }
  } catch (error) {
    console.error('提交排队失败:', error);
    alert('网络错误，请稍后重试');
  } finally {
    state.isSubmitting = false;
    submitBtn.disabled = false;
    submitBtn.textContent = '加入排队';
  }
}

function toggleProfile() {
  profileModal.classList.toggle('active');
  if (profileModal.classList.contains('active')) {
    if (state.currentPhone) {
      document.getElementById('profilePhone').value = state.currentPhone;
      loadProfile();
    }
  }
}

function closeProfile() {
  profileModal.classList.remove('active');
}

async function loadProfile() {
  const phone = document.getElementById('profilePhone').value.trim();
  if (!phone) {
    alert('请输入电话号码');
    return;
  }

  state.currentPhone = phone;

  try {
    const [statsResponse, reservationsResponse, waitlistResponse] = await Promise.all([
      fetch(`${API_BASE}/user/${phone}/statistics`),
      fetch(`${API_BASE}/user/${phone}/reservations`),
      fetch(`${API_BASE}/waitlists/my/${phone}`)
    ]);

    const statsResult = await statsResponse.json();
    const reservationsResult = await reservationsResponse.json();
    const waitlistResult = await waitlistResponse.json();

    if (statsResult.success) {
      const stats = statsResult.data;
      document.getElementById('statTotal').textContent = stats.total;
      document.getElementById('statApproved').textContent = stats.approved;
      document.getElementById('statPending').textContent = stats.pending;
      document.getElementById('statWaitlist').textContent = stats.active_waitlist;

      const favoriteContainer = document.getElementById('favoriteStalls');
      if (stats.favorite_stalls && stats.favorite_stalls.length > 0) {
        favoriteContainer.innerHTML = stats.favorite_stalls.map(stall => 
          `<span style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 8px 16px; border-radius: 20px; font-weight: bold;">
            ${stall.stall_number} (${stall.count}次)
          </span>`
        ).join('');
      } else {
        favoriteContainer.innerHTML = '<span style="color: #666;">暂无常用摊位</span>';
      }

      const today = new Date();
      const nextMonth = new Date(today);
      nextMonth.setMonth(today.getMonth() + 1);
      const nextMonthSat = new Date(nextMonth);
      nextMonthSat.setDate(nextMonth.getDate() + ((6 - nextMonth.getDay() + 7) % 7) || 7);
      document.getElementById('renewDate').value = nextMonthSat.toISOString().split('T')[0];
    }

    if (reservationsResult.success) {
      renderReservationsList(reservationsResult.data);
    }

    if (waitlistResult.success) {
      renderWaitlistList(waitlistResult.data);
    }

    document.getElementById('profileContent').style.display = 'block';
  } catch (error) {
    console.error('加载个人资料失败:', error);
    alert('加载失败，请稍后重试');
  }
}

function renderReservationsList(reservations) {
  const container = document.getElementById('reservationsList');
  const statusLabels = {
    'pending': { text: '待审核', class: 'status-pending' },
    'approved': { text: '已通过', class: 'status-approved' },
    'rejected': { text: '已拒绝', class: 'status-rejected' },
    'cancelled': { text: '已取消', class: 'status-cancelled' }
  };
  const timeLabels = {
    'morning': '上午',
    'afternoon': '下午',
    'full': '全天'
  };

  if (reservations.length === 0) {
    container.innerHTML = '<div style="text-align: center; padding: 20px; color: #666;">暂无预约记录</div>';
    return;
  }

  container.innerHTML = reservations.map(r => `
    <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px; border-bottom: 1px solid #e0e0e0;">
      <div>
        <strong>${r.stall_number}</strong>
        <span style="margin-left: 10px; color: #666;">${r.date}</span>
        <span style="margin-left: 10px; color: #666;">${timeLabels[r.time_slot]}</span>
        ${r.items ? `<span style="margin-left: 10px; color: #888; font-size: 12px;">(${r.items})</span>` : ''}
      </div>
      <span class="status-badge ${statusLabels[r.status].class}">${statusLabels[r.status].text}</span>
    </div>
  `).join('');
}

function renderWaitlistList(waitlists) {
  const container = document.getElementById('waitlistList');
  const timeLabels = {
    'morning': '上午',
    'afternoon': '下午',
    'full': '全天'
  };

  if (waitlists.length === 0) {
    container.innerHTML = '<div style="text-align: center; padding: 20px; color: #666;">暂无排队记录</div>';
    return;
  }

  container.innerHTML = waitlists.map(w => `
    <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px; border-bottom: 1px solid #e0e0e0; background: #fff9e6;">
      <div>
        <strong>${w.stall_number}</strong>
        <span style="margin-left: 10px; color: #666;">${w.date}</span>
        <span style="margin-left: 10px; color: #666;">${timeLabels[w.time_slot]}</span>
        <span style="margin-left: 10px; color: #ff9800; font-weight: bold;">第${w.position}位</span>
      </div>
      <button 
        onclick="leaveWaitlist(${w.id})" 
        style="background: #f44336; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;">
        退出排队
      </button>
    </div>
  `).join('');
}

window.leaveWaitlist = async function(id) {
  if (!confirm('确定要退出排队吗？')) return;

  try {
    const response = await fetch(`${API_BASE}/waitlists/${id}`, { method: 'DELETE' });
    const result = await response.json();
    
    if (result.success) {
      alert(result.message);
      loadProfile();
    } else {
      alert(result.message || '操作失败');
    }
  } catch (error) {
    console.error('退出排队失败:', error);
    alert('网络错误，请稍后重试');
  }
};

async function handleRenew() {
  const phone = state.currentPhone;
  const targetDate = document.getElementById('renewDate').value;

  if (!phone) {
    alert('请先输入电话号码查询预约');
    return;
  }

  if (!targetDate) {
    alert('请选择续约日期');
    return;
  }

  if (!confirm(`确定要续约到 ${targetDate} 吗？将自动预约您最近使用过的摊位`)) {
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/user/${phone}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_date: targetDate })
    });

    const result = await response.json();

    if (result.success) {
      document.getElementById('successTitle').textContent = '续约成功！';
      document.getElementById('successMessage').textContent = result.message;
      successModal.classList.add('active');
      closeProfile();
      loadProfile();
    } else {
      if (result.data && result.data.waitlist_count !== undefined) {
        if (confirm(`${result.message}\n是否加入排队候补？`)) {
          alert('请回到主界面选择该摊位加入排队');
        }
      } else {
        alert(result.message || '续约失败');
      }
    }
  } catch (error) {
    console.error('续约失败:', error);
    alert('网络错误，请稍后重试');
  }
}

function zoom(factor, centerX = null, centerY = null) {
  const oldScale = state.scale;
  const newScale = Math.max(0.5, Math.min(3, state.scale * factor));
  
  if (centerX !== null && centerY !== null) {
    const svgRect = mapSvg.getBoundingClientRect();
    const svgCenterX = svgRect.left + svgRect.width / 2;
    const svgCenterY = svgRect.top + svgRect.height / 2;
    
    const viewportX = centerX - svgCenterX;
    const viewportY = centerY - svgCenterY;
    
    const scaleRatio = newScale / oldScale;
    state.translateX = viewportX - (viewportX - state.translateX) * scaleRatio;
    state.translateY = viewportY - (viewportY - state.translateY) * scaleRatio;
  }
  
  state.scale = newScale;
  updateTransform();
}

function resetView() {
  state.scale = 1;
  state.translateX = 0;
  state.translateY = 0;
  updateTransform();
}

function updateTransform() {
  mapGroup.setAttribute(
    'transform',
    `translate(${state.translateX}, ${state.translateY}) scale(${state.scale})`
  );
}

function handleWheel(e) {
  e.preventDefault();
  const factor = e.deltaY > 0 ? 0.9 : 1.1;
  zoom(factor, e.clientX, e.clientY);
}

function handleMouseDown(e) {
  if (e.target.closest('[data-stall-id]')) return;
  state.isDragging = true;
  state.startX = e.clientX - state.translateX;
  state.startY = e.clientY - state.translateY;
}

function handleMouseMove(e) {
  if (!state.isDragging) return;
  state.translateX = e.clientX - state.startX;
  state.translateY = e.clientY - state.startY;
  updateTransform();
}

function handleMouseUp() {
  state.isDragging = false;
}

let lastTouchDistance = 0;
let lastTouchCenter = { x: 0, y: 0 };

function handleTouchStart(e) {
  if (e.touches.length === 2) {
    lastTouchDistance = getTouchDistance(e.touches);
    lastTouchCenter = getTouchCenter(e.touches);
  } else if (e.touches.length === 1) {
    if (e.target.closest('[data-stall-id]')) return;
    state.isDragging = true;
    state.startX = e.touches[0].clientX - state.translateX;
    state.startY = e.touches[0].clientY - state.translateY;
  }
}

function handleTouchMove(e) {
  e.preventDefault();
  if (e.touches.length === 2) {
    const distance = getTouchDistance(e.touches);
    const center = getTouchCenter(e.touches);
    const factor = distance / lastTouchDistance;
    
    if (Math.abs(factor - 1) > 0.01) {
      zoom(factor, center.x, center.y);
    }
    
    lastTouchDistance = distance;
    lastTouchCenter = center;
  } else if (e.touches.length === 1 && state.isDragging) {
    state.translateX = e.touches[0].clientX - state.startX;
    state.translateY = e.touches[0].clientY - state.startY;
    updateTransform();
  }
}

function handleTouchEnd() {
  state.isDragging = false;
}

function getTouchDistance(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.sqrt(dx * dx + dy * dy);
}

function getTouchCenter(touches) {
  return {
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2
  };
}

init();
