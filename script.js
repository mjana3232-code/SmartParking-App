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

// تشغيل Firebase
firebase.initializeApp(firebaseConfig);
const db = firebase.database();

let selectedSlot = null;

// حالة الأماكن الـ 4 في البداية
const slots = {
  1: 'available',
  2: 'available',
  3: 'available',
  4: 'available'
};

// دالة لعرض التذكرة واسترجاع بياناتها
function showTicket(bookingData) {
  selectedSlot = bookingData.slot;
  document.getElementById('ticket-slot').innerText = `Slot 0${bookingData.slot}`;
  document.getElementById('ticket-driver').innerText = bookingData.driverName;
  document.getElementById('ticket-plate').innerText = bookingData.carPlate;
  document.getElementById('gate-pin').innerText = bookingData.pin;

  document.getElementById('booking-section').classList.add('hidden');
  document.getElementById('ticket-section').classList.remove('hidden');
}

// دالة موحدة لإلغاء الحجز من Firebase والمتصفح
function cancelCurrentBooking(slotNumber) {
  if (!slotNumber) return;

  db.ref('/').update({
    [`slot${slotNumber}`]: 'available',
    gate_pin: 0
  });

  localStorage.removeItem('smartParkBooking');
  document.getElementById('ticket-section').classList.add('hidden');
  selectedSlot = null;
}

// 2. المزامنة اللحظية مع Firebase
db.ref('/').on('value', (snapshot) => {
  const data = snapshot.val();
  if (!data) return;

  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));

  for (let i = 1; i <= 4; i++) {
    const status = data[`slot${i}`];
    if (status) {
      slots[i] = status;
      updateSlotUI(i, status, savedBooking);
    }
  }
  updateLCD();

  // التأكد من حالة الحجز المحفوظ في المتصفح
  if (savedBooking) {
    if (data[`slot${savedBooking.slot}`] === 'reserved') {
      showTicket(savedBooking);
    } else {
      localStorage.removeItem('smartParkBooking');
      document.getElementById('ticket-section').classList.add('hidden');
      selectedSlot = null;
    }
  }
});

// 3. التعامل مع الضغط على زرار الكارت (سواء للحجز أو للإلغاء المباشر)
function openBooking(slotNumber) {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));

  // لو المستخدم ضغط على نفس المكان اللي هو حاجزه -> نلغي الحجز
  if (slots[slotNumber] === 'reserved' && savedBooking && savedBooking.slot === slotNumber) {
    const confirmCancel = confirm(`هل تريد إلغاء حجز Slot 0${slotNumber}؟`);
    if (confirmCancel) {
      cancelCurrentBooking(slotNumber);
    }
    return;
  }

  // منع حجز أكتر من مكان في نفس الوقت
  if (savedBooking) {
    alert('لديك حجز نشط بالفعل! قم بإلغائه أولاً لحجز مكان آخر.');
    return;
  }

  if (slots[slotNumber] !== 'available') return;

  selectedSlot = slotNumber;
  document.getElementById('selected-slot-text').innerText = `Slot 0${slotNumber}`;
  document.getElementById('booking-section').classList.remove('hidden');
  document.getElementById('ticket-section').classList.add('hidden');
}

// 4. قفل الفورم لو المستخدم غير رأيه
document.getElementById('cancel-form-btn').addEventListener('click', () => {
  document.getElementById('booking-section').classList.add('hidden');
  selectedSlot = null;
});

// 5. تأكيد الحجز وإرسال البيانات لـ Firebase وحفظها في المتصفح
document.getElementById('confirm-btn').addEventListener('click', () => {
  const driverName = document.getElementById('driver-name').value.trim();
  const carPlate = document.getElementById('car-plate').value.trim();

  if (!driverName || !carPlate) {
    alert('Please enter both Driver Name and Car Plate!');
    return;
  }

  const randomPin = Math.floor(1000 + Math.random() * 9000);

  db.ref('/').update({
    [`slot${selectedSlot}`]: 'reserved',
    gate_pin: randomPin
  });

  const bookingData = {
    slot: selectedSlot,
    driverName: driverName,
    carPlate: carPlate.toUpperCase(),
    pin: randomPin
  };
  localStorage.setItem('smartParkBooking', JSON.stringify(bookingData));

  showTicket(bookingData);

  document.getElementById('driver-name').value = '';
  document.getElementById('car-plate').value = '';
});

// 6. زرار الإلغاء اللي جوه التذكرة (لو حابة تستخدميه هو كمان شغال)
document.getElementById('cancel-booking-btn').addEventListener('click', () => {
  const savedBooking = JSON.parse(localStorage.getItem('smartParkBooking'));
  const slotToCancel = selectedSlot || (savedBooking ? savedBooking.slot : null);
  cancelCurrentBooking(slotToCancel);
});

// دالة تحديث شكل الكارت واللمبة والزرار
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
    // لو المكان ده محجوز بواسطة نفس الشخص على الجهاز ده، نفتحله الزرار عشان يقدر يلغي
    if (savedBooking && savedBooking.slot === slotNumber) {
      btn.innerText = 'Cancel Booking';
      btn.disabled = false;
    } else {
      btn.innerText = 'Booked';
      btn.disabled = true;
    }
  }
}

// دالة تحديث شاشة الـ LCD فوق
function updateLCD() {
  const freeCount = Object.values(slots).filter(status => status === 'available').length;
  const lcd = document.getElementById('lcd-display');

  if (freeCount === 0) {
    lcd.innerText = 'SORRY - FULL';
  } else {
    lcd.innerText = `FREE: ${freeCount}/4 - WELCOME`;
  }
}