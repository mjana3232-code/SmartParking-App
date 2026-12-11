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
let isDemoMode = true; // وضع العرض السريع: 2 جنيه لكل ثانية
let parkedTimers = {};
let remoteSlotsData = {}; // تخزين بيانات كل مكان من Firebase مباشرة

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
    ? 'Mode: Demo (2 EGP / sec)'
    : 'Mode: Real (20 EGP / hr)';
  document.getElementById('toggle-mode-btn').innerText = isDemoMode
    ? 'Switch to Real'
    : 'Switch to Demo';
  showToast(
    isDemoMode
      ? 'Demo Mode: 2 EGP per second'
      : 'Real Mode: 20 EGP per hour'
  );
});

// عرض نافذة تذكرة الحجز في نص الشاشة لأي مكان محجوز
function openMyTicket(slotNumber) {
  const info = remoteSlotsData[slotNumber] || {};
  const parkedAt = info.parkedAt || Date.now();
  const elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));

  selectedSlot = slotNumber;
  document.getElementById('ticket-slot').innerText = `Slot 0${slotNumber}`;
  document.getElementById('ticket-driver').innerText = info.driverName || 'Driver';
  document.getElementById('ticket-plate').innerText = info.carPlate || '---';
  document.getElementById('gate-pin').innerText = info.pin || '----';
  document.getElementById('parked-duration').innerText = formatTime(elapsedSec);
  document.getElementById('current-fee').innerText = `${calculateParkingFee(elapsedSec)} EGP`;

  document.getElementById('booking-modal').classList.add('hidden');
  document.getElementById('ticket-modal').classList.remove('hidden');
}

// إيقاف العداد لمكان معين
function stopParkedTimer(slotNumber) {
  if (parkedTimers[slotNumber]) {
    clearInterval(parkedTimers[slotNumber]);
    delete parkedTimers[slotNumber];
  }
  const badge = document.getElementById(`timer-${slotNumber}`);
  if (badge) {
    badge.classList.add('hidden');
  }
}

// تشغيل العداد المباشر لمدة الوقوف والسعر
function startParkedTimer(slotNumber, parkedAt) {
  stopParkedTimer(slotNumber);
  if (!parkedAt) return;

  const badge = document.getElementById(`timer-${slotNumber}`);

  const updateMeter = () => {
    const elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));
    const formattedDuration = formatTime(elapsedSec);
    const liveFee = calculateParkingFee(elapsedSec);

    if (badge) {
      badge.classList.remove('hidden');
      badge.textContent = `${formattedDuration} | ${liveFee} EGP`;
    }

    // تحديث العداد جوه نافذة التذكرة لو مفتوحة على نفس المكان
    if (selectedSlot === slotNumber && !document.getElementById('ticket-modal').classList.contains('hidden')) {
      document.getElementById('parked-duration').innerText = formattedDuration;
      document.getElementById('current-fee').innerText = `${liveFee} EGP`;
    }
  };

  updateMeter();
  parkedTimers[slotNumber] = setInterval(updateMeter, 1000);
}

// دالة المغادرة وحساب الفاتورة وإلغاء الحجز (تشتغل من زرار Leave تحت Slot مباشرة)
function leaveAndPay(slotNumber) {
  const info = remoteSlotsData[slotNumber] || {};
  const parkedAt = info.parkedAt || Date.now();
  const elapsedSec = Math.max(1, Math.floor((Date.now() - parkedAt) / 1000));
  const totalFee = calculateParkingFee(elapsedSec);

  // تعبئة الفاتورة النهائية في نص الشاشة
  document.getElementById('rec-slot').innerText = `Slot 0${slotNumber}`;
  document.getElementById('rec-driver').innerText = info.driverName || 'Driver';
  document.getElementById('rec-plate').innerText = info.carPlate || '---';
  document.getElementById('rec-duration').innerText = formatTime(elapsedSec);
  document.getElementById('rec-rate').innerText = isDemoMode ? '2 EGP / sec (Demo)' : '20 EGP / hour';
  document.getElementById('rec-total').innerText = `${totalFee} EGP`;

  // تفريغ المكان وكل بياناته في Firebase
  stopParkedTimer(slotNumber);
  db.ref('/').update({
    [`slot${slotNumber}`]: 'available',
    [`slot${slotNumber}_parkedAt`]: null,
    [`slot${slotNumber}_expiresAt`]: null,
    [`slot${slotNumber}_info`]: null,
    gate_pin: 0
  });

  document.getElementById('ticket-modal').classList.add('hidden');
  document.getElementById('receipt-modal').classList.remove('hidden');
  selectedSlot = null;

  showToast(`Slot 0${slotNumber} is now available again.`);
}

// 2. المزامنة اللحظية مع Firebase
db.ref('/').on('value', (snapshot) => {
  const data = snapshot.val();
  if (!data) return;

  for (let i = 1; i <= 4; i++) {
    const status = data[`slot${i}`] || 'available';
    const parkedAt = data[`slot${i}_parkedAt`] || null;
    const savedInfo = data[`slot${i}_info`] || {};

    slots[i] = status;
    remoteSlotsData[i] = {
      parkedAt: parkedAt,
      driverName: savedInfo.driverName || 'Driver',
      carPlate: savedInfo.carPlate || '---',
      pin: savedInfo.pin || data.gate_pin || '----'
    };

    updateSlotUI(i, status);

    if (status !== 'available' && parkedAt) {
      startParkedTimer(i, parkedAt);
    } else {
      stopParkedTimer(i);
    }
  }

  updateLCD();
});

// 3. فتح نافذة الحجز عند الضغط على Book Now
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

document.getElementById('booking-modal').addEventListener('click', (e) => {
  if (e.target.id === 'booking-modal') closeBookingModal();
});
document.getElementById('ticket-modal').addEventListener('click', (e) => {
  if (e.target.id === 'ticket-modal') {
    document.getElementById('ticket-modal').classList.add('hidden');
  }
});

// 4. تأكيد الحجز وحفظ البيانات في Firebase وبدء العداد فوراً
document.getElementById('confirm-btn').addEventListener('click', () => {
  const driverName = document.getElementById('driver-name').value.trim();
  const carPlate = document.getElementById('car-plate').value.trim();

  if (!driverName || !carPlate) {
    showToast('Please enter both Driver Name and Car Plate!', 'error');
    return;
  }

  const slotToBook = selectedSlot;
  const randomPin = Math.floor(1000 + Math.random() * 9000);
  const parkedAt = Date.now();
  const bookingInfo = {
    driverName: driverName,
    carPlate: carPlate.toUpperCase(),
    pin: randomPin
  };

  remoteSlotsData[slotToBook] = { ...bookingInfo, parkedAt };

  db.ref('/').update({
    [`slot${slotToBook}`]: 'reserved',
    [`slot${slotToBook}_parkedAt`]: parkedAt,
    [`slot${slotToBook}_info`]: bookingInfo,
    gate_pin: randomPin
  });

  openMyTicket(slotToBook);
  showToast(`Slot 0${slotToBook} booked! Press Leave when you finish.`);

  document.getElementById('driver-name').value = '';
  document.getElementById('car-plate').value = '';
});

// زرار Leave اللي جوه التذكرة
document.getElementById('leave-spot-btn').addEventListener('click', () => {
  if (selectedSlot) {
    leaveAndPay(selectedSlot);
  }
});

document.getElementById('close-receipt-btn').addEventListener('click', () => {
  document.getElementById('receipt-modal').classList.add('hidden');
});

// تحديث شكل الكارت والأزرار: أي مكان محجوز يظهر تحته زرار Leave مباشرة
function updateSlotUI(slotNumber, state) {
  const card = document.getElementById(`slot-${slotNumber}`);
  const statusText = card.querySelector('.status');
  const actionsDiv = document.getElementById(`actions-${slotNumber}`);

  card.className = `slot-card ${state}`;

  if (state === 'available') {
    statusText.innerText = 'Available';
    actionsDiv.innerHTML = `<button onclick="handleSlotAction(${slotNumber})">Book Now</button>`;
  } else {
    statusText.innerText = 'Reserved';
    actionsDiv.innerHTML = `
      <button class="warning-btn" onclick="leaveAndPay(${slotNumber})">Leave</button>
      <button class="secondary" onclick="openMyTicket(${slotNumber})">Pass / PIN</button>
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