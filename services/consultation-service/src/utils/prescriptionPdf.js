const PDFDocument = require('pdfkit');

/**
 * Generates a prescription PDF buffer using pdfkit.
 * Always displays the actual patient's name from patientSnapshot (never the booker's name
 * for dependent consultations).
 */
function generatePrescriptionPdfBuffer(consultation) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const patientName =
      consultation.patientSnapshot?.fullName || 'Patient';
    const relationship = consultation.patientSnapshot?.relationship || '';
    const doctorName = consultation.doctorSnapshot?.name || 'Doctor';
    const specialization = consultation.doctorSnapshot?.specialization || '';
    const hospitalName = consultation.hospitalSnapshot?.name || 'MediLink Hospital';
    const dateStr = consultation.finalizedAt
      ? new Date(consultation.finalizedAt).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : new Date().toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });

    doc.fillColor('#08786b').fontSize(20).text('MediLink Clinical Prescription');
    doc.fillColor('#334155').fontSize(10).text(`${hospitalName} • Date: ${dateStr}`);
    doc.moveDown(0.75);

    doc.fontSize(12).fillColor('#0f172a').text(`Patient: ${patientName}`);
    if (consultation.patientType === 'DEPENDENT' && relationship) {
      doc.fontSize(10).fillColor('#475569').text(`Caregiver Relationship: ${relationship}`);
    }
    if (consultation.patientSnapshot?.gender) {
      doc.fontSize(10).fillColor('#475569').text(`Gender: ${consultation.patientSnapshot.gender}`);
    }
    doc.moveDown(0.5);

    doc
      .fontSize(11)
      .fillColor('#0f172a')
      .text(`Prescribing Doctor: ${doctorName}${specialization ? ` (${specialization})` : ''}`);
    doc.moveDown(0.75);

    if (consultation.assessment) {
      doc.fontSize(12).fillColor('#08786b').text('Clinical Assessment');
      doc.fontSize(10).fillColor('#1e293b').text(consultation.assessment);
      doc.moveDown(0.5);
    }

    doc.fontSize(12).fillColor('#08786b').text('Prescribed Medications');
    const meds = Array.isArray(consultation.prescriptions)
      ? consultation.prescriptions
      : [];
    if (meds.length === 0) {
      doc.fontSize(10).fillColor('#64748b').text('No medications prescribed.');
    } else {
      meds.forEach((item, idx) => {
        const line = [
          `${idx + 1}. ${item.medication}`,
          item.dosage,
          item.frequency,
          item.duration,
        ]
          .filter(Boolean)
          .join(' — ');
        doc.fontSize(10).fillColor('#0f172a').text(line);
        if (item.instructions) {
          doc.fontSize(9).fillColor('#475569').text(`   Instructions: ${item.instructions}`);
        }
      });
    }
    doc.moveDown(0.5);

    if (
      Array.isArray(consultation.testsRecommended) &&
      consultation.testsRecommended.length > 0
    ) {
      doc.fontSize(12).fillColor('#08786b').text('Recommended Tests');
      consultation.testsRecommended.forEach((t) => {
        doc.fontSize(10).fillColor('#1e293b').text(`• ${t}`);
      });
      doc.moveDown(0.5);
    }

    if (consultation.additionalRemarks) {
      doc.fontSize(12).fillColor('#08786b').text('Additional Remarks');
      doc.fontSize(10).fillColor('#1e293b').text(consultation.additionalRemarks);
      doc.moveDown(0.5);
    }

    if (consultation.followUp?.recommended && consultation.followUp?.recommendedDate) {
      doc.fontSize(12).fillColor('#08786b').text('Follow-Up Recommendation');
      doc
        .fontSize(10)
        .fillColor('#1e293b')
        .text(
          `Recommended Date: ${new Date(
            consultation.followUp.recommendedDate
          ).toLocaleDateString('en-US')}`
        );
      if (consultation.followUp.notes) {
        doc.fontSize(10).fillColor('#475569').text(consultation.followUp.notes);
      }
    }

    doc.end();
  });
}

module.exports = {
  generatePrescriptionPdfBuffer,
};
