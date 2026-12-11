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
let isDemoMode = true; // وضع التجربة السريع للمناقشة
let activeTimers = {};
let parkedTimers = {};
let warnedBookings = {};
let isTicketMinimized = false;

const slots = {
  1: 'available',
  2: 'available',
  3: 'available',
  4: 'available'
};

// حساب التكلفة: في وضع Demo كل ثانية = 2 جنيه، وفي الوضع الحقيقي الساعة = 20 جنيه (بحد أدنى 5 جنيه)
function calculateParkingFee(elapsedSeconds) {
  if (isDemoMode) {
    return (elapsedSeconds * 2).toFixed(2);
  } else {
    const hours = elapsedSeconds / 3600;
    const fee = Math.max(5, hours * 20);
    return fee.toFixed(2);
  }
}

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

// تنسيق الوقت بصيغة MM:SS أو HH:MM:SS
function formatTime(totalSeconds) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs < 10 ? '0' : ''}${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }
  return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

// زرار التبديل بين Demo Mode و Real Mode
document.getElementById('toggle-mode-btn').addEventListener('click', () => {
  isDemoMode = !isDemoMode;
  document.getElementById('mode-label').innerText = isDemoMode
    ? 'Mode: Demo (20s / 2 EGP/s)'
    : 'Mode: Real (15m / 20 EGP/h)';
  document.getElementById('toggle-mode-btn').innerText = isDemoMode
    ? 'Switch to Real'
    : 'Switch to Demo';
  showToast(
    isDemoMode
      ? 'Demo Mode: 20s timeout | 2 EGP per second'
      : 'Real Mode: 15m timeout | 20 EGP per hour'
  );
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
  const meterBox = document.getElementById('parking-meter-box');
  const arrivalBtn = document.getElementById('confirm-arrival-btn');
  const cancelBtn = document.getElementById('cancel-booking-btn');
  const leaveBtn = document.getElementById('leave-spot-btn');

  if (currentState === 'occupied') {
    timerBox.classList.add('hidden');
    meterBox.classList.remove('hidden');
    arrivalBtn.classList.add('hidden');
    cancelBtn.classList.add('hidden');
    leaveBtn.classList.remove('hidden');
  } else {
    timerBox.classList.remove('hidden');
    meterBox.classList.add('hidden');
    arrivalBtn.classList.remove('hidden');
    cancelBtn.classList.remove('hidden');
    leaveBtn.classList.add('hidden');
  }
}

// إلغاء الحجز أو إنهاء الركنة وتحديث Firebase
function cancelCurrentBooking(slotNumber, reason = 'manual') {
  if (!slotNumber) return;

  stopSlotTimer(slotNumber);
  stopParkedTimer(slotNumber);

  db.ref('/').update({
    [`slot${slotNumber}`]: 'available',
    [`slot${slotNumber}_expiresAt`]: null,
    [`slot${slotNumber}_parkedAt`]: null,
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

// إيقاف عداد الإلغاء التلقائي
function stopSlotTimer(slotNumber) {
  if (activeTimers[slotNumber]) {
    clearInterval(activeTimers[slotNumber]);
    delete activeTimers[slotNumber];
  }
  delete warnedBookings[slotNumber];
  if (!parkedTimers[slotNumber]) {
    const badge = document.getElementById(`timer-${slotNumber}`);
    if (badge) {
      badge.classList.add('hidden');
      badge.classList.remove('urgent', 'parked');
    }
  }
}

// إيقاف عداد مدة الوقوف
function stopParkedTimer(slotNumber) {
  if (parkedTimers[slotNumber]) {
    clearInterval(parkedTimers[slotNumber]);
    delete parkedTimers[slotNumber];
  }
  const badge = document.getElementById(`timer-${slotNumber}`);
  if (badge) {
    badge.classList.add('hidden');
    badge.classList.remove('urgent', 'parked');
  }
}

// تشغيل عداد الإلغاء التلقائي (قبل الوصول)
function startSlotTimer(slotNumber, expiresAt) {
  stopSlotTimer(slotNumber);
  stopParkedTimer(slotNumber);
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
      badge.classList.remove('hidden', 'parked');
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

// تشغيل عداد مدة الركنة والتكلفة المباشرة (بعد الوصول)
function startParkedTimer(slotNumber, parkedAt) {
  stopSlotTimer(slotNumber);
  stopParkedTimer(slotNumber);
  if (!parkedAt) return;

  const badge = document.getElementById(`timer-${slotNumber}`);

  const updateMeter = () => {
    const elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));
    const formattedDuration = formatTime(elapsedSec);
    const liveFee = calculateParkingFee(elapsedSec);

    if (badge) {
      badge.classList.remove('hidden', 'urgent');
      badge.classList.add('parked');
      badge.textContent = `${formattedDuration} | ${liveFee} EGP`;
    }

    const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
    if (savedBooking && savedBooking.slot === slotNumber) {
      document.getElementById('parked-duration').innerText = formattedDuration;
      document.getElementById('current-fee').innerText = `${liveFee} EGP`;
    }
  };

  updateMeter();
  parkedTimers[slotNumber] = setInterval(updateMeter, 1000);
}

// 2. المزامنة اللحظية مع Firebase
db.ref('/').on('value', (snapshot) => {
  const data = snapshot.val();
  if (!data) return;

  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));

  for (let i = 1; i <= 4; i++) {
    const status = data[`slot${i}`] || 'available';
    const expiresAt = data[`slot${i}_expiresAt`];
    const parkedAt = data[`slot${i}_parkedAt`];
    slots[i] = status;

    updateSlotUI(i, status, savedBooking);

    if (status === 'reserved' && expiresAt) {
      startSlotTimer(i, expiresAt);
    } else if (status === 'occupied' && parkedAt) {
      startParkedTimer(i, parkedAt);
    } else {
      stopSlotTimer(i);
      stopParkedTimer(i);
    }
  }

  updateLCD();

  if (savedBooking) {
    const remoteState = data[`slot${savedBooking.slot}`];
    if (remoteState === 'reserved' || remoteState === 'occupied') {
      if (remoteState === 'occupied' && data[`slot${savedBooking.slot}_parkedAt`]) {
        savedBooking.parkedAt = data[`slot${savedBooking.slot}_parkedAt`];
        localStorage.setItem('smartParkBooking', JSON.stringify(savedBooking));
      }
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

function closeBookingModal() {
  document.getElementById('booking-modal').classList.add('hidden');
  selectedSlot = null;
}

document.getElementById('cancel-form-btn').addEventListener('click', closeBookingModal);
document.getElementById('close-booking-x').addEventListener('click', closeBookingModal);

document.getElementById('close-ticket-x').addEventListener('click', () => {
  document.getElementById('ticket-modal').classList.add('hidden');
  isTicketMinimized = true;
});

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
    [`slot${selectedSlot}_parkedAt`]: null,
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

// 5. زرار تأكيد الوصول (يوقف عداد الإلغاء ويبدأ عداد مدة الوقوف والسعر)
document.getElementById('confirm-arrival-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  if (!savedBooking) return;

  const slotNum = savedBooking.slot;
  const parkedAt = Date.now();
  stopSlotTimer(slotNum);

  savedBooking.parkedAt = parkedAt;
  localStorage.setItem('smartParkBooking', JSON.stringify(savedBooking));

  db.ref('/').update({
    [`slot${slotNum}`]: 'occupied',
    [`slot${slotNum}_expiresAt`]: null,
    [`slot${slotNum}_parkedAt`]: parkedAt
  });

  showToast(`Welcome ${savedBooking.driverName}! Parking timer & fee meter started.`);
});

// 6. زرار إلغاء الحجز يدوياً (قبل الوصول)
document.getElementById('cancel-booking-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  const slotToCancel = selectedSlot || (savedBooking ? savedBooking.slot : null);
  cancelCurrentBooking(slotToCancel, 'manual');
});

// 7. زرار المغادرة وحساب الفاتورة النهائية
document.getElementById('leave-spot-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  if (!savedBooking) return;

  const parkedAt = savedBooking.parkedAt || Date.now();
  const elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));
  const totalFee = calculateParkingFee(elapsedSec);

  // تعبئة بيانات الفاتورة النهائية وعرضها في نص الشاشة
  document.getElementById('rec-slot').innerText = `Slot 0${savedBooking.slot}`;
  document.getElementById('rec-driver').innerText = savedBooking.driverName;
  document.getElementById('rec-plate').innerText = savedBooking.carPlate;
  document.getElementById('rec-duration').innerText = formatTime(elapsedSec);
  document.getElementById('rec-rate').innerText = isDemoMode ? '2 EGP / sec (Demo)' : '20 EGP / hour';
  document.getElementById('rec-total').innerText = `${totalFee} EGP`;

  cancelCurrentBooking(savedBooking.slot, 'left');
  document.getElementById('receipt-modal').classList.remove('hidden');
});

document.getElementById('close-receipt-btn').addEventListener('click', () => {
  document.getElementById('receipt-modal').classList.add('hidden');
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