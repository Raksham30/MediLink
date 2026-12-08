const fs = require('fs');
const path = require('path');
const { validateLocationsDataset } = require('./validateIndianLocations');

const DEMO_DATASET_VERSION = 'medilink-demo-v1';

const SPECIALTIES = [
  { name: 'General Medicine', qualifications: ['MBBS', 'MD (General Medicine)'], feeRangeRs: [300, 600] },
  { name: 'Cardiology', qualifications: ['MBBS', 'MD (Medicine)', 'DM (Cardiology)'], feeRangeRs: [600, 1200] },
  { name: 'Pediatrics', qualifications: ['MBBS', 'MD (Pediatrics)'], feeRangeRs: [400, 750] },
  { name: 'Neurology', qualifications: ['MBBS', 'MD (Medicine)', 'DM (Neurology)'], feeRangeRs: [650, 1300] },
  { name: 'Orthopedics', qualifications: ['MBBS', 'MS (Orthopedics)'], feeRangeRs: [500, 900] },
  { name: 'Dermatology', qualifications: ['MBBS', 'MD (Dermatology)'], feeRangeRs: [400, 800] },
  { name: 'Gynecology', qualifications: ['MBBS', 'MS (Obstetrics & Gynecology)'], feeRangeRs: [450, 850] },
  { name: 'ENT', qualifications: ['MBBS', 'MS (ENT)'], feeRangeRs: [400, 750] },
  { name: 'Ophthalmology', qualifications: ['MBBS', 'MS (Ophthalmology)'], feeRangeRs: [400, 750] },
  { name: 'Gastroenterology', qualifications: ['MBBS', 'MD (Medicine)', 'DM (Gastroenterology)'], feeRangeRs: [600, 1100] },
  { name: 'Pulmonology', qualifications: ['MBBS', 'MD (Pulmonary Medicine)'], feeRangeRs: [500, 900] },
  { name: 'Urology', qualifications: ['MBBS', 'MS (General Surgery)', 'MCh (Urology)'], feeRangeRs: [600, 1100] },
];

const HOSPITAL_PREFIXES = [
  'Aarogya', 'Jeevan', 'Navjeevan', 'Prana', 'Sanjeevani', 'Kalyan', 'Niramaya',
  'Swasthya', 'Surya', 'Chandra', 'Veda', 'Seva', 'Shanti', 'Asha', 'Mitra',
  'Nanda', 'Kiran', 'Vikas', 'Aravalli', 'Satluj', 'Yamuna', 'Ganga', 'Deccan',
  'Cauvery', 'Himalayan', 'Narmada', 'Lotus', 'Harmony', 'Horizon', 'Beacon',
];

const HOSPITAL_MIDDLES = [
  'Care', 'Multispecialty', 'Medical', 'Health', 'Medicity', 'Polyclinic',
  'Wellness', 'Community', 'Regional', 'Memorial', 'Trust', 'Lifeline',
];

const HOSPITAL_SUFFIXES = [
  'Hospital', 'Medical Centre', 'Institute', 'Clinic', 'Health Hub',
];

const HOSPITAL_TYPES = [
  'Multispecialty Hospital',
  'General Hospital',
  'Specialty Clinic',
  'Community Medical Centre',
  'Teaching & Research Hospital',
];

const FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan',
  'Krishna', 'Ishaan', 'Shaurya', 'Atharv', 'Rohan', 'Karthik', 'Nikhil',
  'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Kavya', 'Meera', 'Neha', 'Priya',
  'Riya', 'Shruti', 'Nandini', 'Pooja', 'Sneha', 'Tanvi', 'Harpreet',
  'Gurpreet', 'Simran', 'Manpreet', 'Jaspreet', 'Rajesh', 'Suresh', 'Vikram',
  'Deepak', 'Amit', 'Sunita', 'Farhan', 'Zoya', 'Imran', 'Ayesha',
];

const LAST_NAMES = [
  'Sharma', 'Verma', 'Gupta', 'Mehta', 'Kapoor', 'Malhotra', 'Bhatia', 'Gill',
  'Sandhu', 'Sidhu', 'Kaur', 'Singh', 'Patel', 'Shah', 'Desai', 'Joshi',
  'Kulkarni', 'Deshmukh', 'Nair', 'Menon', 'Iyer', 'Iyengar', 'Reddy', 'Rao',
  'Pillai', 'Chatterjee', 'Banerjee', 'Sen', 'Bose', 'Das', 'Khan', 'Qureshi',
  'Dar', 'Lone', 'Thakur', 'Negi', 'Bisht', 'Rawat', 'Agarwal', 'Chauhan',
];

const STATE_LANGUAGES = {
  PB: ['English', 'Hindi', 'Punjabi'],
  CH: ['English', 'Hindi', 'Punjabi'],
  HR: ['English', 'Hindi'],
  DL: ['English', 'Hindi'],
  JK: ['English', 'Hindi', 'Urdu', 'Kashmiri'],
  HP: ['English', 'Hindi'],
  UP: ['English', 'Hindi'],
  RJ: ['English', 'Hindi'],
  MH: ['English', 'Hindi', 'Marathi'],
  KA: ['English', 'Hindi', 'Kannada'],
  GJ: ['English', 'Hindi', 'Gujarati'],
  UK: ['English', 'Hindi'],
  TN: ['English', 'Tamil'],
  TG: ['English', 'Hindi', 'Telugu'],
  WB: ['English', 'Hindi', 'Bengali'],
  KL: ['English', 'Malayalam'],
};

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createPrng(seedStr) {
  let a = hashSeed(String(seedStr || DEMO_DATASET_VERSION));
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rand, arr) {
  return arr[Math.floor(rand() * arr.length)];
}

function randInt(rand, min, max) {
  return Math.floor(rand() * (max - min + 1)) + min;
}

function pad(num, width) {
  return String(num).padStart(width, '0');
}

function generateDemoDataset({
  seed = process.env.DEMO_RANDOM_SEED || 'medilink-demo-v1',
  defaultFeeRupees = process.env.DEMO_DEFAULT_CONSULTATION_FEE,
} = {}) {
  const locationsPath = path.join(__dirname, '../data/indianLocations.json');
  const locationsData = JSON.parse(fs.readFileSync(locationsPath, 'utf8'));
  const locValidation = validateLocationsDataset(locationsData);
  if (!locValidation.valid) {
    throw new Error(`Invalid indianLocations.json: ${locValidation.errors.join('; ')}`);
  }

  const rand = createPrng(seed);
  const forcedFeePaise =
    defaultFeeRupees !== undefined && defaultFeeRupees !== null && defaultFeeRupees !== ''
      ? Math.round(Number(defaultFeeRupees) * 100)
      : null;

  if (forcedFeePaise !== null && (!Number.isSafeInteger(forcedFeePaise) || (forcedFeePaise > 0 && forcedFeePaise < 100) || forcedFeePaise < 0)) {
    throw new Error(`Invalid DEMO_DEFAULT_CONSULTATION_FEE: ${defaultFeeRupees}. Must be 0 or >= 1 INR.`);
  }

  const hospitals = [];
  const usedHospitalNames = new Set();
  let hospitalSeq = 1;
  let doctorSeq = 1;

  for (const state of locationsData.states) {
    for (const city of state.cities) {
      const count = city.targetHospitalCount || 0;
      for (let i = 0; i < count; i += 1) {
        const locality = city.localities[i % city.localities.length];

        // Generate unique fictional hospital name
        let hospName = '';
        for (let attempt = 0; attempt < 25; attempt += 1) {
          const prefix = pick(rand, HOSPITAL_PREFIXES);
          const mid = pick(rand, HOSPITAL_MIDDLES);
          const suffix = pick(rand, HOSPITAL_SUFFIXES);
          const candidate =
            attempt > 10
              ? `${prefix} ${mid} ${suffix}, ${locality.name}`
              : `${prefix} ${mid} ${suffix}`;
          const key = candidate.toLowerCase();
          if (!usedHospitalNames.has(key)) {
            usedHospitalNames.add(key);
            hospName = candidate;
            break;
          }
        }
        if (!hospName) {
          hospName = `MediCare Demo ${city.name} Hospital ${hospitalSeq}`;
        }

        // Deterministic small coordinate offset within the real locality (~500m)
        const latOffset = (rand() - 0.5) * 0.008;
        const lngOffset = (rand() - 0.5) * 0.008;
        const lat = Math.round((locality.lat + latOffset) * 1000000) / 1000000;
        const lng = Math.round((locality.lng + lngOffset) * 1000000) / 1000000;

        // 3 to 8 unique categories (case-insensitive)
        const catCount = randInt(rand, 3, 8);
        const shuffledSpecs = [...SPECIALTIES].sort(() => rand() - 0.5);
        const chosenSpecs = shuffledSpecs.slice(0, catCount);
        // Ensure General Medicine is often present
        if (!chosenSpecs.some((s) => s.name === 'General Medicine')) {
          chosenSpecs[0] = SPECIALTIES[0];
        }

        const categories = chosenSpecs.map((spec) => {
          const feeRs = randInt(rand, spec.feeRangeRs[0], spec.feeRangeRs[1]);
          const roundedRs = Math.round(feeRs / 50) * 50;
          return {
            name: spec.name,
            defaultFee: forcedFeePaise !== null ? forcedFeePaise : roundedRs * 100,
          };
        });

        const hospitalDefaultFee =
          forcedFeePaise !== null ? forcedFeePaise : randInt(rand, 3, 6) * 10000;

        // Target ~10 doctors per hospital (range 6..15, at least 1 per category)
        const docCount = 10 + ((hospitalSeq % 5) - 2) + (i % 2 === 0 ? 1 : -1);
        const clampedDocCount = Math.max(Math.max(6, chosenSpecs.length), Math.min(15, docCount));

        const doctors = [];
        const langs = STATE_LANGUAGES[state.stateCode] || ['English', 'Hindi'];

        for (let d = 0; d < clampedDocCount; d += 1) {
          // Guarantee every category has at least 1 active doctor
          const specObj = chosenSpecs[d < chosenSpecs.length ? d : Math.floor(rand() * chosenSpecs.length)];
          const doctorId = `DEMO-DOC-${pad(doctorSeq, 6)}`;
          const regNo = `DEMO-MED-${pad(doctorSeq, 6)}`;
          doctorSeq += 1;

          const firstName = pick(rand, FIRST_NAMES);
          const lastName = pick(rand, LAST_NAMES);
          const experienceYears = randInt(rand, 3, 28);
          const slotDurationMinutes = pick(rand, [15, 20, 30]);
          const startHour = rand() > 0.5 ? '09:00' : '10:00';
          const endHour = rand() > 0.5 ? '17:00' : '18:00';
          const workingDays =
            rand() > 0.25
              ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
              : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

          const docFeeOverride =
            forcedFeePaise !== null
              ? forcedFeePaise
              : rand() > 0.65
              ? Math.round(randInt(rand, specObj.feeRangeRs[0], specObj.feeRangeRs[1]) / 50) * 50 * 100
              : null;

          doctors.push({
            doctorId,
            name: `Dr. ${firstName} ${lastName}`,
            specialization: specObj.name,
            consultationFee: docFeeOverride,
            qualifications: [...specObj.qualifications],
            experienceYears,
            bio: `Practicing ${specObj.name} specialist at ${hospName} in ${locality.name}, ${city.name}.`,
            languages: langs.slice(0, randInt(rand, 2, langs.length)),
            registrationNumber: regNo,
            schedule: {
              workingDays,
              startTime: startHour,
              endTime: endHour,
              breakStart: '13:00',
              breakEnd: '14:00',
            },
            slotDurationMinutes,
            demoRating: Math.round((3.8 + rand() * 1.1) * 10) / 10,
            isDemoRating: true,
            isDemo: true,
            isActive: true,
            dataSource: 'SYNTHETIC',
            demoDatasetVersion: DEMO_DATASET_VERSION,
          });
        }

        const demoHospitalCode = `DEMO-HOSP-${pad(hospitalSeq, 4)}`;
        hospitalSeq += 1;

        hospitals.push({
          demoHospitalCode,
          name: hospName,
          type: pick(rand, HOSPITAL_TYPES),
          description: `${hospName} provides outpatient and specialist care in ${locality.name}, ${city.name}.`,
          operatingHours: 'Mon-Sat 08:00 AM - 08:00 PM',
          address: {
            street: '',
            locality: locality.name,
            city: city.name,
            state: state.name,
            pincode: locality.pincode || '',
            country: 'India',
          },
          location: {
            type: 'Point',
            coordinates: [lng, lat],
          },
          cityId: city.cityId,
          stateCode: state.stateCode,
          defaultFee: hospitalDefaultFee,
          departments: categories.map((c) => c.name),
          categories,
          doctors,
          isActive: true,
          isArchived: false,
          isDemo: true,
          dataSource: 'SYNTHETIC',
          demoDatasetVersion: DEMO_DATASET_VERSION,
        });
      }
    }
  }

  return {
    version: DEMO_DATASET_VERSION,
    seed: String(seed),
    hospitals,
    totalHospitals: hospitals.length,
    totalDoctors: doctorSeq - 1,
  };
}

function summarizeDataset(hospitals) {
  const byState = {};
  const byCity = {};
  const byCategory = {};
  let totalDoctors = 0;
  let hospitalsWithoutActiveDoctors = 0;

  for (const h of hospitals) {
    const st = h.stateCode || 'UNKNOWN';
    const ct = h.cityId || 'unknown';
    byState[st] = (byState[st] || 0) + 1;
    byCity[ct] = (byCity[ct] || 0) + 1;

    const activeDocs = (h.doctors || []).filter((d) => d.isActive !== false);
    if (activeDocs.length === 0) hospitalsWithoutActiveDoctors += 1;
    totalDoctors += activeDocs.length;

    for (const c of h.categories || []) {
      byCategory[c.name] = (byCategory[c.name] || 0) + 1;
    }
  }

  return {
    totalHospitals: hospitals.length,
    totalDoctors,
    hospitalsWithoutActiveDoctors,
    statesCount: Object.keys(byState).length,
    citiesCount: Object.keys(byCity).length,
    byState,
    byCategory,
  };
}

module.exports = {
  DEMO_DATASET_VERSION,
  SPECIALTIES,
  generateDemoDataset,
  summarizeDataset,
};
