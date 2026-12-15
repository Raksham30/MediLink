const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('../../services/consultation-service/node_modules/pdf-lib');
const {
  validateLocationsDataset,
} = require('../../services/hospital-service/src/scripts/validateIndianLocations');
const {
  generateDemoDataset,
} = require('../../services/hospital-service/src/scripts/demoSeedGenerator');
const {
  serializeDependent,
} = require('../../services/auth-service/src/controllers/familyMemberController');
const {
  resolvePatientIdentity,
} = require('../../services/appointment-service/src/utils/patientIdentity');
const {
  validatePdfBuffer,
  sanitizeOriginalFilename,
} = require('../../services/consultation-service/src/utils/pdfValidation');
const {
  generatePrescriptionPdfBuffer,
} = require('../../services/consultation-service/src/utils/prescriptionPdf');

describe('Simran Arora (2410998585) - Hospital Discovery, Family Booking, GridFS PDFs & Consultation Rx', () => {
  test('1. Hospital Discovery Dataset: indianLocations.json passes India bounds, UT mapping & 300-hospital targets', () => {
    const locationsPath = path.join(
      __dirname,
      '../../services/hospital-service/src/data/indianLocations.json'
    );
    const dataset = JSON.parse(fs.readFileSync(locationsPath, 'utf8'));
    const result = validateLocationsDataset(dataset);

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.stats.states).toBe(16);
    expect(result.stats.totalTargetHospitals).toBe(300);
  });

  test('2. Deterministic Demo Seed: generates 300 hospitals, ~3000 doctors, [lng, lat] coords & active categories', () => {
    const runA = generateDemoDataset({ seed: 'medilink-demo-v1' });
    const runB = generateDemoDataset({ seed: 'medilink-demo-v1' });

    expect(runA.totalHospitals).toBe(300);
    expect(runA.totalDoctors).toBeGreaterThanOrEqual(2800);
    expect(runA.hospitals[0].demoHospitalCode).toBe('DEMO-HOSP-0001');
    expect(runA.hospitals[0].name).toBe(runB.hospitals[0].name);
    expect(runA.hospitals[0].isDemo).toBe(true);
    expect(runA.hospitals[0].location.type).toBe('Point');
    expect(runA.hospitals[0].location.coordinates).toHaveLength(2);
  });

  test('3. Family Members & Dependent Booking: serializeDependent & resolvePatientIdentity separate booker, patient & payer', async () => {
    const serialized = serializeDependent({
      _id: '507f1f77bcf86cd799439011',
      ownerUserId: '507f1f77bcf86cd799439012',
      fullName: 'Aarav Arora',
      relationship: 'Son',
      phoneNumber: '+919876543210',
      dateOfBirth: new Date('2015-06-15'),
      gender: 'male',
      authorization: { status: 'CONFIRMED', authorizationType: 'OWNER_BOOKING_CONSENT' },
      status: 'ACTIVE',
    });

    expect(serialized.dependentId).toBe('507f1f77bcf86cd799439011');
    expect(serialized.ownerUserId).toBe('507f1f77bcf86cd799439012');
    expect(serialized.relationship).toBe('Son');
    expect(serialized.status).toBe('ACTIVE');

    const identity = await resolvePatientIdentity({
      bookerUserId: '507f1f77bcf86cd799439012',
      patientType: 'DEPENDENT',
      dependentId: '507f1f77bcf86cd799439011',
      client: {
        validateDependentPatient: async () => ({
          dependentId: '507f1f77bcf86cd799439011',
          fullName: 'Aarav Arora',
          phoneNumber: '+919876543210',
          dateOfBirth: '2015-06-15',
          gender: 'male',
          relationship: 'Son',
        }),
      },
    });

    expect(identity.patientType).toBe('DEPENDENT');
    expect(identity.bookedByUserId).toBe('507f1f77bcf86cd799439012');
    expect(identity.paymentOwnerUserId).toBe('507f1f77bcf86cd799439012');
    expect(identity.patientUserId).toBe(null);
    expect(identity.dependentId).toBe('507f1f77bcf86cd799439011');
    expect(identity.patientSnapshot.fullName).toBe('Aarav Arora');
  });

  test('4. GridFS Medical Reports: validatePdfBuffer accepts real PDFs, rejects fake/oversized files & sanitizes filenames', async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([400, 400]);
    const validPdfBytes = Buffer.from(await pdfDoc.save());

    const validRes = await validatePdfBuffer(validPdfBytes);
    expect(validRes.valid).toBe(true);
    expect(validRes.pageCount).toBe(1);
    expect(typeof validRes.checksum).toBe('string');

    const fakePdfRes = await validatePdfBuffer(Buffer.from('<svg><script>alert(1)</script></svg>'));
    expect(fakePdfRes.valid).toBe(false);
    expect(fakePdfRes.statusCode).toBe(400);

    const oversizedRes = await validatePdfBuffer(validPdfBytes, { maxBytes: 10 });
    expect(oversizedRes.valid).toBe(false);
    expect(oversizedRes.statusCode).toBe(413);

    expect(sanitizeOriginalFilename('../../etc/passwd\r\n')).toBe('passwd__.pdf');
  });

  test('5. Consultation Prescription PDF: generates valid PDF buffer for dependent patient consultation', async () => {
    const pdfBuffer = await generatePrescriptionPdfBuffer({
      patientType: 'DEPENDENT',
      patientSnapshot: { fullName: 'Aarav Arora', relationship: 'Son', gender: 'male' },
      doctorSnapshot: { name: 'Dr. Kavya Nair', specialization: 'Pediatrics' },
      hospitalSnapshot: { name: 'Aarogya Care Hospital' },
      assessment: 'Seasonal viral fever',
      prescriptions: [
        { medication: 'Paracetamol 250mg', dosage: '5ml', frequency: 'SOS', duration: '3 days' },
      ],
      finalizedAt: new Date('2026-12-14T10:00:00Z'),
    });

    expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuffer.length).toBeGreaterThan(500);
  });
});