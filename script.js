// 1. إعدادات الربط مع مشروع Firebase الخاص بيكي
const firebaseConfig = {
  apiKey: "AIzaSyBa3xc526BFXPVFy2jZr_zCy97aBWebd_Q",
  authDomain: "smartpark-iot-6f3ba.firebaseapp.com",
  databaseURL: "https://smartpark-iot-6f3ba-default-rtdb.firebaseio.com",
  projectId: "smartpark-iot-6f3ba",
  storageBucket: "smartpark-iot-6f3ba.firebasestorage.app",
  messagingSenderId: "581115102346",
  appId: "1:581115102346:web:aeb41d1e9475afc0be1973",
  measurementId: "G-YTGY0REHP6"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

let selectedSlot = null;
let isDemoMode = true; // وضع العرض السريع 20 ثانية مفعّل افتراضياً للمناقشة
let activeTimers = {};
let warnedBookings = {};
let isTicketMinimized = false;

const slots = {
  1: 'available',
  2: 'available',
  3: 'available',
  4: 'available'
};

// دالة إظهار الإشعارات أعلى الشاشة
function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  clearTimeout(toast.hideTimeout);
  toast.hideTimeout = setTimeout(() => {
    toast.classList.remove('show');
  }, 3500);
}

// تنسيق الوقت بصيغة MM:SS
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

// زرار التبديل بين وضع Demo (20 ثانية) ووضع Real (15 دقيقة)
document.getElementById('toggle-mode-btn').addEventListener('click', () => {
  isDemoMode = !isDemoMode;
  document.getElementById('mode-label').innerText = isDemoMode
    ? 'Mode: Demo (20s timeout)'
    : 'Mode: Real (15m timeout)';
  document.getElementById('toggle-mode-btn').innerText = isDemoMode
    ? 'Switch to 15m'
    : 'Switch to 20s';
  showToast(isDemoMode ? 'Demo Mode: 20 seconds auto-cancel' : 'Real Mode: 15 minutes auto-cancel');
});

// عرض نافذة تذكرة الحجز في نص الشاشة
function showTicket(bookingData, currentState = 'reserved') {
  selectedSlot = bookingData.slot;
  document.getElementById('ticket-slot').innerText = `Slot 0${bookingData.slot}`;
  document.getElementById('ticket-driver').innerText = bookingData.driverName;
  document.getElementById('ticket-plate').innerText = bookingData.carPlate;
  document.getElementById('gate-pin').innerText = bookingData.pin;

  document.getElementById('booking-modal').classList.add('hidden');
  if (!isTicketMinimized) {
    document.getElementById('ticket-modal').classList.remove('hidden');
  }

  const timerBox = document.getElementById('ticket-timer-box');
  const arrivalBtn = document.getElementById('confirm-arrival-btn');
  const cancelBtn = document.getElementById('cancel-booking-btn');
  const leaveBtn = document.getElementById('leave-spot-btn');

  if (currentState === 'occupied') {
    timerBox.innerHTML = 'Status: <strong>Car Parked (Timer Stopped)</strong>';
    timerBox.classList.remove('urgent');
    arrivalBtn.classList.add('hidden');
    cancelBtn.classList.add('hidden');
    leaveBtn.classList.remove('hidden');
  } else {
    arrivalBtn.classList.remove('hidden');
    cancelBtn.classList.remove('hidden');
    leaveBtn.classList.add('hidden');
  }
}

// إلغاء الحجز وتحديث Firebase
function cancelCurrentBooking(slotNumber, reason = 'manual') {
  if (!slotNumber) return;

  stopSlotTimer(slotNumber);

  db.ref('/').update({
    [`slot${slotNumber}`]: 'available',
    [`slot${slotNumber}_expiresAt`]: null,
    gate_pin: 0
  });

  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  if (savedBooking && savedBooking.slot === slotNumber) {
    localStorage.removeItem('smartParkBooking');
    document.getElementById('ticket-modal').classList.add('hidden');
    isTicketMinimized = false;
    selectedSlot = null;
  }

  if (reason === 'timeout') {
    showToast(`Slot 0${slotNumber} auto-cancelled! Driver did not arrive on time.`, 'error');
  } else if (reason === 'left') {
    showToast(`Slot 0${slotNumber} is now available again.`, 'success');
  } else {
    showToast(`Booking for Slot 0${slotNumber} cancelled.`, 'warning');
  }
}

// إيقاف العداد لمكان معين
function stopSlotTimer(slotNumber) {
  if (activeTimers[slotNumber]) {
    clearInterval(activeTimers[slotNumber]);
    delete activeTimers[slotNumber];
  }
  delete warnedBookings[slotNumber];
  const badge = document.getElementById(`timer-${slotNumber}`);
  if (badge) {
    badge.classList.add('hidden');
    badge.classList.remove('urgent');
  }
}

// تشغيل العداد التنازلي بناءً على وقت الانتهاء المحفوظ في Firebase
function startSlotTimer(slotNumber, expiresAt) {
  stopSlotTimer(slotNumber);
  if (!expiresAt) return;

  const badge = document.getElementById(`timer-${slotNumber}`);

  const updateTick = () => {
    const remainingMs = expiresAt - Date.now();
    const remainingSec = Math.ceil(remainingMs / 1000);

    if (remainingSec <= 0) {
      stopSlotTimer(slotNumber);
      if (slots[slotNumber] === 'reserved') {
        cancelCurrentBooking(slotNumber, 'timeout');
      }
      return;
    }

    const formatted = formatTime(remainingSec);
    if (badge) {
      badge.classList.remove('hidden');
      badge.textContent = formatted;
    }

    const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
    if (savedBooking && savedBooking.slot === slotNumber) {
      const ticketBox = document.getElementById('ticket-timer-box');
      ticketBox.innerHTML = `Auto-cancel in: <strong id="ticket-countdown">${formatted}</strong>`;
    }

    const warningThreshold = isDemoMode ? 5 : 120;
    if (remainingSec <= warningThreshold) {
      if (badge) badge.classList.add('urgent');
      if (savedBooking && savedBooking.slot === slotNumber) {
        document.getElementById('ticket-timer-box').classList.add('urgent');
        if (!warnedBookings[slotNumber]) {
          warnedBookings[slotNumber] = true;
          showToast(`Warning: ${remainingSec}s left before Slot 0${slotNumber} auto-cancels!`, 'warning');
        }
      }
    }
  };

  updateTick();
  activeTimers[slotNumber] = setInterval(updateTick, 1000);
}

// 2. المزامنة اللحظية مع Firebase
db.ref('/').on('value', (snapshot) => {
  const data = snapshot.val();
  if (!data) return;

  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));

  for (let i = 1; i <= 4; i++) {
    const status = data[`slot${i}`] || 'available';
    const expiresAt = data[`slot${i}_expiresAt`];
    slots[i] = status;

    updateSlotUI(i, status, savedBooking);

    if (status === 'reserved' && expiresAt) {
      startSlotTimer(i, expiresAt);
    } else {
      stopSlotTimer(i);
    }
  }

  updateLCD();

  if (savedBooking) {
    const remoteState = data[`slot${savedBooking.slot}`];
    if (remoteState === 'reserved' || remoteState === 'occupied') {
      showTicket(savedBooking, remoteState);
    } else {
      localStorage.removeItem('smartParkBooking');
      document.getElementById('ticket-modal').classList.add('hidden');
      isTicketMinimized = false;
      selectedSlot = null;
    }
  }
});

// 3. التعامل مع الضغط على زرار الكارت
function handleSlotAction(slotNumber) {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));

  // لو اليوزر ضغط على الكارت الخاص بحجزه النشط يفتحله التذكرة في نص الشاشة
  if (savedBooking && savedBooking.slot === slotNumber && (slots[slotNumber] === 'reserved' || slots[slotNumber] === 'occupied')) {
    isTicketMinimized = false;
    showTicket(savedBooking, slots[slotNumber]);
    return;
  }

  if (savedBooking) {
    showToast('You already have an active booking!', 'warning');
    return;
  }

  if (slots[slotNumber] !== 'available') return;

  selectedSlot = slotNumber;
  document.getElementById('selected-slot-text').innerText = `Slot 0${slotNumber}`;
  document.getElementById('booking-modal').classList.remove('hidden');
  document.getElementById('ticket-modal').classList.add('hidden');
}

// قفل نافذة الحجز في نص الشاشة
function closeBookingModal() {
  document.getElementById('booking-modal').classList.add('hidden');
  selectedSlot = null;
}

document.getElementById('cancel-form-btn').addEventListener('click', closeBookingModal);
document.getElementById('close-booking-x').addEventListener('click', closeBookingModal);

// تصغير نافذة التذكرة مؤقتاً (مع إمكانية فتحها تاني من الكارت)
document.getElementById('close-ticket-x').addEventListener('click', () => {
  document.getElementById('ticket-modal').classList.add('hidden');
  isTicketMinimized = true;
});

// قفل النافذة لو ضغطتي على الخلفية الغامقة برا الكارت
document.getElementById('booking-modal').addEventListener('click', (e) => {
  if (e.target.id === 'booking-modal') closeBookingModal();
});
document.getElementById('ticket-modal').addEventListener('click', (e) => {
  if (e.target.id === 'ticket-modal') {
    document.getElementById('ticket-modal').classList.add('hidden');
    isTicketMinimized = true;
  }
});

// 4. تأكيد الحجز وحساب وقت الانتهاء
document.getElementById('confirm-btn').addEventListener('click', () => {
  const driverName = document.getElementById('driver-name').value.trim();
  const carPlate = document.getElementById('car-plate').value.trim();

  if (!driverName || !carPlate) {
    showToast('Please enter both Driver Name and Car Plate!', 'error');
    return;
  }

  const randomPin = Math.floor(1000 + Math.random() * 9000);
  const durationMs = isDemoMode ? 20 * 1000 : 15 * 60 * 1000;
  const expiresAt = Date.now() + durationMs;

  db.ref('/').update({
    [`slot${selectedSlot}`]: 'reserved',
    [`slot${selectedSlot}_expiresAt`]: expiresAt,
    gate_pin: randomPin
  });

  const bookingData = {
    slot: selectedSlot,
    driverName: driverName,
    carPlate: carPlate.toUpperCase(),
    pin: randomPin
  };
  localStorage.setItem('smartParkBooking', JSON.stringify(bookingData));

  isTicketMinimized = false;
  showTicket(bookingData, 'reserved');
  showToast(`Slot 0${selectedSlot} reserved! Arrive before timer ends.`);

  document.getElementById('driver-name').value = '';
  document.getElementById('car-plate').value = '';
});

// 5. زرار تأكيد الوصول (يوقف العداد ويحول المكان لـ Occupied)
document.getElementById('confirm-arrival-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  if (!savedBooking) return;

  const slotNum = savedBooking.slot;
  stopSlotTimer(slotNum);

  db.ref('/').update({
    [`slot${slotNum}`]: 'occupied',
    [`slot${slotNum}_expiresAt`]: null
  });

  showToast(`Welcome ${savedBooking.driverName}! Slot 0${slotNum} is now Occupied.`);
});

// 6. زرار إلغاء الحجز يدوياً
document.getElementById('cancel-booking-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  const slotToCancel = selectedSlot || (savedBooking ? savedBooking.slot : null);
  cancelCurrentBooking(slotToCancel, 'manual');
});

// 7. زرار المغادرة بعد انتهاء الركنة
document.getElementById('leave-spot-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  if (!savedBooking) return;
  cancelCurrentBooking(savedBooking.slot, 'left');
});

// تحديث شكل الكارت والزرار
function updateSlotUI(slotNumber, state, savedBooking = null) {
  const card = document.getElementById(`slot-${slotNumber}`);
  const statusText = card.querySelector('.status');
  const btn = card.querySelector('button');

  card.className = `slot-card ${state}`;

  if (state === 'available') {
    statusText.innerText = 'Available';
    btn.innerText = 'Book Now';
    btn.disabled = false;
  } else if (state === 'reserved') {
    statusText.innerText = 'Reserved';
    if (savedBooking && savedBooking.slot === slotNumber) {
      btn.innerText = 'Show Gate Pass';
      btn.disabled = false;
    } else {
      btn.innerText = 'Reserved';
      btn.disabled = true;
    }
  } else if (state === 'occupied') {
    statusText.innerText = 'Occupied';
    if (savedBooking && savedBooking.slot === slotNumber) {
      btn.innerText = 'Show Gate Pass';
      btn.disabled = false;
    } else {
      btn.innerText = 'In Use';
      btn.disabled = true;
    }
  }
}

// تحديث شاشة الـ LCD
function updateLCD() {
  const freeCount = Object.values(slots).filter(status => status === 'available').length;
  const lcd = document.getElementById('lcd-display');

  if (freeCount === 0) {
    lcd.innerText = 'SORRY - FULL';
    lcd.classList.add('full');
  } else {
    lcd.innerText = `FREE: ${freeCount}/4 - WELCOME`;
    lcd.classList.remove('full');
  }
}