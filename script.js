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
let payingSlot = null;
let selectedPaymentMethod = 'card';
let isDemoMode = true; // وضع التجربة: 20 ثانية إلغاء تلقائي + 2 جنيه/ثانية

let cancelTimers = {};   // عدادات الإلغاء التلقائي (قبل الوصول)
let parkedTimers = {};   // عدادات مدة الوقوف والسعر (بعد الوصول)
let warnedBookings = {};
let remoteSlotsData = {};

const slots = {
  1: 'available',
  2: 'available',
  3: 'available',
  4: 'available'
};

// حساب التكلفة: في Demo كل ثانية = 2 جنيه، وفي Real الساعة = 20 جنيه (بحد أدنى 5 جنيه)
function calculateParkingFee(elapsedSeconds) {
  if (isDemoMode) {
    return (elapsedSeconds * 2).toFixed(2);
  } else {
    const hours = elapsedSeconds / 3600;
    const fee = Math.max(5, hours * 20);
    return fee.toFixed(2);
  }
}

// إشعارات التنبيه أعلى الشاشة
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

// التبديل بين Demo Mode و Real Mode
document.getElementById('toggle-mode-btn').addEventListener('click', () => {
  isDemoMode = !isDemoMode;
  document.getElementById('mode-label').innerText = isDemoMode
    ? 'Mode: Demo (20s | 2 EGP/s)'
    : 'Mode: Real (15m | 20 EGP/h)';
  document.getElementById('toggle-mode-btn').innerText = isDemoMode
    ? 'Switch to Real'
    : 'Switch to Demo';
  showToast(
    isDemoMode
      ? 'Demo Mode: 20s auto-cancel | 2 EGP/sec'
      : 'Real Mode: 15m auto-cancel | 20 EGP/hr'
  );
});

// فتح تذكرة الحجز في نص الشاشة لأي مكان
function openMyTicket(slotNumber) {
  const info = remoteSlotsData[slotNumber] || {};
  const state = slots[slotNumber];

  selectedSlot = slotNumber;
  document.getElementById('ticket-slot').innerText = `Slot 0${slotNumber}`;
  document.getElementById('ticket-driver').innerText = info.driverName || 'Driver';
  document.getElementById('ticket-plate').innerText = info.carPlate || '---';
  document.getElementById('gate-pin').innerText = info.pin || '----';

  const timerBox = document.getElementById('ticket-timer-box');
  const meterBox = document.getElementById('parking-meter-box');
  const reservedActions = document.getElementById('reserved-modal-actions');
  const leaveBtn = document.getElementById('modal-leave-btn');

  if (state === 'occupied' || state === 'paying') {
    timerBox.classList.add('hidden');
    meterBox.classList.remove('hidden');
    reservedActions.classList.add('hidden');
    leaveBtn.classList.remove('hidden');

    const parkedAt = info.parkedAt || Date.now();
    const elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));
    document.getElementById('parked-duration').innerText = formatTime(elapsedSec);
    document.getElementById('current-fee').innerText = `${calculateParkingFee(elapsedSec)} EGP`;
  } else {
    timerBox.classList.remove('hidden');
    meterBox.classList.add('hidden');
    reservedActions.classList.remove('hidden');
    leaveBtn.classList.add('hidden');
  }

  document.getElementById('booking-modal').classList.add('hidden');
  document.getElementById('ticket-modal').classList.remove('hidden');
}

// إلغاء الحجز قبل الوصول (يدوياً أو تلقائياً بعد انتهاء الوقت)
function cancelReservation(slotNumber, reason = 'manual') {
  stopCancelTimer(slotNumber);
  stopParkedTimer(slotNumber);

  db.ref('/').update({
    [`slot${slotNumber}`]: 'available',
    [`slot${slotNumber}_expiresAt`]: null,
    [`slot${slotNumber}_parkedAt`]: null,
    [`slot${slotNumber}_info`]: null,
    [`slot${slotNumber}_pendingBill`]: null,
    gate_pin: 0
  });

  if (selectedSlot === slotNumber) {
    document.getElementById('ticket-modal').classList.add('hidden');
    selectedSlot = null;
  }

  if (reason === 'timeout') {
    showToast(`Slot 0${slotNumber} auto-cancelled! Driver did not arrive on time.`, 'error');
  } else {
    showToast(`Reservation for Slot 0${slotNumber} cancelled.`, 'warning');
  }
}

// إيقاف عداد الإلغاء التلقائي
function stopCancelTimer(slotNumber) {
  if (cancelTimers[slotNumber]) {
    clearInterval(cancelTimers[slotNumber]);
    delete cancelTimers[slotNumber];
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
  if (!cancelTimers[slotNumber]) {
    const badge = document.getElementById(`timer-${slotNumber}`);
    if (badge) {
      badge.classList.add('hidden');
      badge.classList.remove('urgent', 'parked');
    }
  }
}

// 1) تشغيل عداد الإلغاء التلقائي (20 ثانية قبل الوصول)
function startCancelTimer(slotNumber, expiresAt) {
  stopCancelTimer(slotNumber);
  stopParkedTimer(slotNumber);
  if (!expiresAt) return;

  const badge = document.getElementById(`timer-${slotNumber}`);

  const updateTick = () => {
    const remainingMs = expiresAt - Date.now();
    const remainingSec = Math.ceil(remainingMs / 1000);

    if (remainingSec <= 0) {
      stopCancelTimer(slotNumber);
      if (slots[slotNumber] === 'reserved') {
        cancelReservation(slotNumber, 'timeout');
      }
      return;
    }

    const formatted = formatTime(remainingSec);
    if (badge) {
      badge.classList.remove('hidden', 'parked');
      badge.textContent = `Arrive: ${formatted}`;
    }

    if (selectedSlot === slotNumber && !document.getElementById('ticket-modal').classList.contains('hidden')) {
      const ticketBox = document.getElementById('ticket-timer-box');
      ticketBox.innerHTML = `Auto-cancel in: <strong id="ticket-countdown">${formatted}</strong>`;
    }

    const warningThreshold = isDemoMode ? 5 : 120;
    if (remainingSec <= warningThreshold) {
      if (badge) badge.classList.add('urgent');
      if (selectedSlot === slotNumber) {
        document.getElementById('ticket-timer-box').classList.add('urgent');
      }
      if (!warnedBookings[slotNumber]) {
        warnedBookings[slotNumber] = true;
        showToast(`Warning: ${remainingSec}s left before Slot 0${slotNumber} auto-cancels!`, 'warning');
      }
    }
  };

  updateTick();
  cancelTimers[slotNumber] = setInterval(updateTick, 1000);
}

// 2) تشغيل عداد مدة الوقوف والسعر (بعد الضغط على I Arrived)
function startParkedTimer(slotNumber, parkedAt) {
  stopCancelTimer(slotNumber);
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

    if (selectedSlot === slotNumber && !document.getElementById('ticket-modal').classList.contains('hidden')) {
      document.getElementById('parked-duration').innerText = formattedDuration;
      document.getElementById('current-fee').innerText = `${liveFee} EGP`;
    }
  };

  updateMeter();
  parkedTimers[slotNumber] = setInterval(updateMeter, 1000);
}

// 3) تأكيد الوصول (يوقف عداد الإلغاء ويبدأ عداد الفلوس ويظهر زرار Leave)
function confirmArrival(slotNumber) {
  const parkedAt = Date.now();
  stopCancelTimer(slotNumber);

  db.ref('/').update({
    [`slot${slotNumber}`]: 'occupied',
    [`slot${slotNumber}_expiresAt`]: null,
    [`slot${slotNumber}_parkedAt`]: parkedAt
  });

  showToast(`Arrived at Slot 0${slotNumber}! Parking timer & fee meter started.`);
  if (selectedSlot === slotNumber && !document.getElementById('ticket-modal').classList.contains('hidden')) {
    openMyTicket(slotNumber);
  }
}

// 4) الضغط على Leave -> يوقف العداد ويفتح شاشة الدفع أونلاين (المكان لا يفتح قبل الدفع!)
function initiateLeaveAndPay(slotNumber) {
  const info = remoteSlotsData[slotNumber] || {};
  const pending = info.pendingBill;

  let elapsedSec, totalFee, formattedDuration;

  if (pending) {
    elapsedSec = pending.elapsedSec;
    totalFee = pending.totalFee;
    formattedDuration = pending.formattedDuration;
  } else {
    const parkedAt = info.parkedAt || Date.now();
    elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));
    totalFee = calculateParkingFee(elapsedSec);
    formattedDuration = formatTime(elapsedSec);

    stopParkedTimer(slotNumber);
    // تحويل حالة المكان إلى paying (مقفل لحين تأكيد الدفع أونلاين)
    db.ref('/').update({
      [`slot${slotNumber}`]: 'paying',
      [`slot${slotNumber}_pendingBill`]: {
        elapsedSec,
        totalFee,
        formattedDuration
      }
    });
  }

  payingSlot = slotNumber;
  document.getElementById('pay-slot').innerText = `Slot 0${slotNumber}`;
  document.getElementById('pay-plate').innerText = info.carPlate || '---';
  document.getElementById('pay-duration').innerText = formattedDuration;
  document.getElementById('pay-amount').innerText = `${totalFee} EGP`;

  document.getElementById('ticket-modal').classList.add('hidden');
  document.getElementById('payment-modal').classList.remove('hidden');
}

// اختيار وسيلة الدفع أونلاين (فيزا أو انستاباي)
function selectPaymentMethod(method) {
  selectedPaymentMethod = method;
  document.getElementById('method-card').classList.toggle('active', method === 'card');
  document.getElementById('method-wallet').classList.toggle('active', method === 'wallet');
  document.getElementById('card-fields').classList.toggle('hidden', method !== 'card');
  document.getElementById('wallet-fields').classList.toggle('hidden', method !== 'wallet');
}

// 5) تأكيد الدفع أونلاين -> بعد التحقق من الدفع فقط يفتح المكان ويرجعه Available
document.getElementById('confirm-pay-btn').addEventListener('click', () => {
  if (!payingSlot) return;

  if (selectedPaymentMethod === 'card') {
    const cardNum = document.getElementById('card-number').value.trim();
    const expiry = document.getElementById('card-expiry').value.trim();
    const cvv = document.getElementById('card-cvv').value.trim();
    if (!cardNum || !expiry || !cvv) {
      showToast('Please enter card details to complete online payment!', 'error');
      return;
    }
  } else {
    const wallet = document.getElementById('wallet-account').value.trim();
    if (!wallet) {
      showToast('Please enter InstaPay ID or Wallet number!', 'error');
      return;
    }
  }

  const slotToFree = payingSlot;
  const info = remoteSlotsData[slotToFree] || {};
  const pending = info.pendingBill || {};
  const txId = `#SP-${Math.floor(100000 + Math.random() * 900000)}`;

  // تعبئة الفاتورة المدفوعة
  document.getElementById('rec-tx').innerText = txId;
  document.getElementById('rec-slot').innerText = `Slot 0${slotToFree}`;
  document.getElementById('rec-driver').innerText = info.driverName || 'Driver';
  document.getElementById('rec-plate').innerText = info.carPlate || '---';
  document.getElementById('rec-duration').innerText = pending.formattedDuration || '00:01';
  document.getElementById('rec-method').innerText =
    selectedPaymentMethod === 'card' ? 'Visa / Mastercard' : 'InstaPay / Mobile Wallet';
  document.getElementById('rec-total').innerText = `${pending.totalFee || '2.00'} EGP`;

  // الآن فقط بعد تأكيد الدفع: فتح المكان في Firebase وإرجاعه Available
  stopCancelTimer(slotToFree);
  stopParkedTimer(slotToFree);

  db.ref('/').update({
    [`slot${slotToFree}`]: 'available',
    [`slot${slotToFree}_expiresAt`]: null,
    [`slot${slotToFree}_parkedAt`]: null,
    [`slot${slotToFree}_info`]: null,
    [`slot${slotToFree}_pendingBill`]: null,
    gate_pin: 0
  });

  // تفريغ حقول الدفع
  document.getElementById('card-number').value = '';
  document.getElementById('card-expiry').value = '';
  document.getElementById('card-cvv').value = '';
  document.getElementById('wallet-account').value = '';

  document.getElementById('payment-modal').classList.add('hidden');
  document.getElementById('receipt-modal').classList.remove('hidden');
  payingSlot = null;
  selectedSlot = null;

  showToast(`Payment confirmed (${txId})! Slot 0${slotToFree} is now unlocked & available.`);
});

// المزامنة اللحظية مع Firebase
db.ref('/').on('value', (snapshot) => {
  const data = snapshot.val();
  if (!data) return;

  for (let i = 1; i <= 4; i++) {
    const status = data[`slot${i}`] || 'available';
    const expiresAt = data[`slot${i}_expiresAt`] || null;
    const parkedAt = data[`slot${i}_parkedAt`] || null;
    const savedInfo = data[`slot${i}_info`] || {};
    const pendingBill = data[`slot${i}_pendingBill`] || null;

    slots[i] = status;
    remoteSlotsData[i] = {
      expiresAt,
      parkedAt,
      pendingBill,
      driverName: savedInfo.driverName || 'Driver',
      carPlate: savedInfo.carPlate || '---',
      pin: savedInfo.pin || data.gate_pin || '----'
    };

    updateSlotUI(i, status);

    if (status === 'reserved' && expiresAt) {
      startCancelTimer(i, expiresAt);
    } else if (status === 'occupied' && parkedAt) {
      startParkedTimer(i, parkedAt);
    } else {
      stopCancelTimer(i);
      stopParkedTimer(i);
      if (status === 'paying' && pendingBill) {
        const badge = document.getElementById(`timer-${i}`);
        if (badge) {
          badge.classList.remove('hidden', 'urgent');
          badge.classList.add('parked');
          badge.textContent = `Due: ${pendingBill.totalFee} EGP`;
        }
      }
    }
  }

  updateLCD();
});

// فتح نافذة الحجز عند الضغط على Book Now
function handleSlotAction(slotNumber) {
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
});

document.getElementById('close-payment-x').addEventListener('click', () => {
  document.getElementById('payment-modal').classList.add('hidden');
});

document.getElementById('booking-modal').addEventListener('click', (e) => {
  if (e.target.id === 'booking-modal') closeBookingModal();
});
document.getElementById('ticket-modal').addEventListener('click', (e) => {
  if (e.target.id === 'ticket-modal') {
    document.getElementById('ticket-modal').classList.add('hidden');
  }
});

// تأكيد الحجز (يبدأ عداد الإلغاء التلقائي 20 ثانية)
document.getElementById('confirm-btn').addEventListener('click', () => {
  const driverName = document.getElementById('driver-name').value.trim();
  const carPlate = document.getElementById('car-plate').value.trim();

  if (!driverName || !carPlate) {
    showToast('Please enter both Driver Name and Car Plate!', 'error');
    return;
  }

  const slotToBook = selectedSlot;
  const randomPin = Math.floor(1000 + Math.random() * 9000);
  const durationMs = isDemoMode ? 20 * 1000 : 15 * 60 * 1000;
  const expiresAt = Date.now() + durationMs;

  const bookingInfo = {
    driverName: driverName,
    carPlate: carPlate.toUpperCase(),
    pin: randomPin
  };

  remoteSlotsData[slotToBook] = { ...bookingInfo, expiresAt };

  db.ref('/').update({
    [`slot${slotToBook}`]: 'reserved',
    [`slot${slotToBook}_expiresAt`]: expiresAt,
    [`slot${slotToBook}_parkedAt`]: null,
    [`slot${slotToBook}_info`]: bookingInfo,
    [`slot${slotToBook}_pendingBill`]: null,
    gate_pin: randomPin
  });

  openMyTicket(slotToBook);
  showToast(`Slot 0${slotToBook} reserved! Arrive within ${isDemoMode ? '20s' : '15m'}.`);

  document.getElementById('driver-name').value = '';
  document.getElementById('car-plate').value = '';
});

// أزرار نافذة التذكرة
document.getElementById('modal-arrive-btn').addEventListener('click', () => {
  if (selectedSlot) confirmArrival(selectedSlot);
});

document.getElementById('modal-cancel-btn').addEventListener('click', () => {
  if (selectedSlot) cancelReservation(selectedSlot, 'manual');
});

document.getElementById('modal-leave-btn').addEventListener('click', () => {
  if (selectedSlot) initiateLeaveAndPay(selectedSlot);
});

document.getElementById('close-receipt-btn').addEventListener('click', () => {
  document.getElementById('receipt-modal').classList.add('hidden');
});

// تحديث شكل الكارت والأزرار حسب الحالة
function updateSlotUI(slotNumber, state) {
  const card = document.getElementById(`slot-${slotNumber}`);
  const statusText = card.querySelector('.status');
  const actionsDiv = document.getElementById(`actions-${slotNumber}`);

  card.className = `slot-card ${state}`;

  if (state === 'available') {
    statusText.innerText = 'Available';
    actionsDiv.innerHTML = `<button onclick="handleSlotAction(${slotNumber})">Book Now</button>`;
  } else if (state === 'reserved') {
    statusText.innerText = 'Reserved';
    actionsDiv.innerHTML = `
      <button class="success" onclick="confirmArrival(${slotNumber})">I Arrived</button>
      <div class="card-btn-pair">
        <button class="secondary" onclick="openMyTicket(${slotNumber})">Pass</button>
        <button class="danger" style="font-size:11.5px; padding:7px;" onclick="cancelReservation(${slotNumber}, 'manual')">Cancel</button>
      </div>
    `;
  } else if (state === 'occupied') {
    statusText.innerText = 'Occupied';
    actionsDiv.innerHTML = `
      <button class="warning-btn" onclick="initiateLeaveAndPay(${slotNumber})">Leave</button>
      <button class="secondary" onclick="openMyTicket(${slotNumber})">Pass / Meter</button>
    `;
  } else if (state === 'paying') {
    statusText.innerText = 'Awaiting Payment';
    actionsDiv.innerHTML = `
      <button class="purple-btn" onclick="initiateLeaveAndPay(${slotNumber})">Pay Online</button>
    `;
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