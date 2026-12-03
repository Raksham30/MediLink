const PDFDocument = require('pdfkit');

/**
 * Generates an A4 prescription PDF buffer from a finalized/completed Consultation record.
 * Never fabricates doctor registration numbers, qualifications, or digital signatures.
 */
function generatePrescriptionPdf(consultation) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 44,
        info: {
          Title: `MediLink Prescription - ${consultation._id}`,
          Author: 'MediLink Healthcare Platform',
        },
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const snap = consultation.appointmentSnapshot || {};
      const pageWidth = doc.page.width - 88;
      const consultDate = consultation.completedAt || consultation.startedAt || consultation.createdAt;
      const formattedConsultDate = consultDate
        ? new Date(consultDate).toLocaleString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'N/A';

      // ── Header Banner ───────────────────────────────────────
      doc.rect(44, 40, pageWidth, 62).fill('#059669');
      doc
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .fontSize(20)
        .text('MediLink', 58, 52);
      doc
        .font('Helvetica')
        .fontSize(10)
        .text('Consultation Prescription Record', 58, 76);

      doc
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(snap.hospitalName || 'MediLink Partner Hospital', 260, 54, {
          width: pageWidth - 230,
          align: 'right',
        });
      doc
        .font('Helvetica')
        .fontSize(9)
        .text(`Record Version: v${consultation.version || 1}`, 260, 72, {
          width: pageWidth - 230,
          align: 'right',
        });

      doc.y = 118;
      doc.fillColor('#0f172a');

      // ── Metadata Grid ───────────────────────────────────────
      const metaTop = doc.y;
      doc
        .rect(44, metaTop, pageWidth, 82)
        .fillAndStroke('#f8fafc', '#e2e8f0');

      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
      doc.text('PATIENT INFORMATION', 56, metaTop + 10);
      doc.text('DOCTOR & CONSULTATION', 310, metaTop + 10);

      doc.fillColor('#0f172a').font('Helvetica').fontSize(9.5);
      doc.text(`Name: ${snap.patientName || 'Not Provided'}`, 56, metaTop + 26, { width: 240 });
      doc.text(`Patient ID: ${consultation.patientId}`, 56, metaTop + 40, { width: 240 });
      doc.text(`Category: ${snap.categoryName || consultation.categoryId || 'General Medicine'}`, 56, metaTop + 54, { width: 240 });

      doc.text(`Doctor: ${snap.doctorName || 'Assigned Doctor'}`, 310, metaTop + 26, { width: 230 });
      doc.text(
        `Specialization: ${snap.doctorSpecialization || snap.categoryName || 'General Medicine'}`,
        310,
        metaTop + 40,
        { width: 230 }
      );
      if (snap.doctorRegistrationNumber) {
        doc.text(`Reg. No: ${snap.doctorRegistrationNumber}`, 310, metaTop + 54, { width: 230 });
      } else {
        doc.text(`Date: ${formattedConsultDate}`, 310, metaTop + 54, { width: 230 });
      }

      doc.y = metaTop + 92;
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748b')
        .text(
          `Consultation ID: ${consultation._id}   |   Appointment ID: ${consultation.appointmentId}   |   Consultation Date: ${formattedConsultDate}`,
          44,
          doc.y
        );

      doc.moveDown(1);

      // ── Prescription Table ──────────────────────────────────
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text('Prescribed Medications', 44, doc.y);
      doc.moveDown(0.5);

      const meds = Array.isArray(consultation.prescriptions) ? consultation.prescriptions : [];
      if (consultation.noMedicationPrescribed || meds.length === 0) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(10)
          .fillColor('#475569')
          .text('No medications prescribed during this consultation.', 44, doc.y);
        doc.moveDown(1);
      } else {
        const colWidths = [130, 65, 90, 65, 157];
        const headers = ['Medicine & Strength', 'Dosage', 'Frequency / Route', 'Duration', 'Meal Timing & Instructions'];

        const drawTableHeader = (startY) => {
          doc.rect(44, startY, pageWidth, 24).fill('#047857');
          doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
          let x = 48;
          headers.forEach((h, i) => {
            doc.text(h, x, startY + 7, { width: colWidths[i] - 6 });
            x += colWidths[i];
          });
          return startY + 24;
        };

        let rowY = drawTableHeader(doc.y);

        meds.forEach((med, idx) => {
          const col1 = [med.medicineName, med.strength].filter(Boolean).join(' — ');
          const col2 = med.dosage || '—';
          const col3 = [med.frequency, med.route].filter(Boolean).join(' / ');
          const col4 = med.duration || '—';
          const col5 = [med.mealTiming, med.instructions].filter(Boolean).join(' • ');

          const h1 = doc.heightOfString(col1, { width: colWidths[0] - 6 });
          const h2 = doc.heightOfString(col2, { width: colWidths[1] - 6 });
          const h3 = doc.heightOfString(col3, { width: colWidths[2] - 6 });
          const h4 = doc.heightOfString(col4, { width: colWidths[3] - 6 });
          const h5 = doc.heightOfString(col5, { width: colWidths[4] - 6 });
          const rowHeight = Math.max(24, Math.max(h1, h2, h3, h4, h5) + 12);

          if (rowY + rowHeight > doc.page.height - 90) {
            doc.addPage();
            rowY = drawTableHeader(44);
          }

          doc
            .rect(44, rowY, pageWidth, rowHeight)
            .fillAndStroke(idx % 2 === 0 ? '#ffffff' : '#f8fafc', '#e2e8f0');

          doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5);
          let x = 48;
          [col1, col2, col3, col4, col5].forEach((val, i) => {
            doc.text(val, x, rowY + 6, { width: colWidths[i] - 6 });
            x += colWidths[i];
          });

          rowY += rowHeight;
        });

        doc.y = rowY + 14;
      }

      // ── Medical Advice ──────────────────────────────────────
      if (doc.y > doc.page.height - 140) doc.addPage();
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text('Medical Advice & Instructions', 44, doc.y);
      doc.moveDown(0.35);
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#334155')
        .text(
          consultation.medicalAdvice && consultation.medicalAdvice.trim()
            ? consultation.medicalAdvice
            : 'No additional medical advice recorded.',
          44,
          doc.y,
          { width: pageWidth }
        );
      doc.moveDown(1);

      // ── Follow-Up Recommendation ────────────────────────────
      if (doc.y > doc.page.height - 110) doc.addPage();
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text('Follow-Up Recommendation', 44, doc.y);
      doc.moveDown(0.35);
      if (consultation.followUp && consultation.followUp.required) {
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#047857')
          .text(
            `Recommended Revisit Date: ${consultation.followUp.revisitDate} (${consultation.followUp.timezone || 'Asia/Kolkata'})`,
            44,
            doc.y,
            { width: pageWidth }
          );
        if (consultation.followUp.reason) {
          doc.fillColor('#334155').text(`Reason: ${consultation.followUp.reason}`, 44, doc.y + 3, {
            width: pageWidth,
          });
        }
        if (consultation.followUp.instructions) {
          doc
            .fillColor('#334155')
            .text(`Instructions: ${consultation.followUp.instructions}`, 44, doc.y + 3, {
              width: pageWidth,
            });
        }
      } else {
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#64748b')
          .text('No follow-up visit recommended at this time.', 44, doc.y);
      }

      // ── Footer ──────────────────────────────────────────────
      const footerY = doc.page.height - 56;
      doc
        .moveTo(44, footerY - 8)
        .lineTo(44 + pageWidth, footerY - 8)
        .strokeColor('#e2e8f0')
        .stroke();
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text(
          `Generated by MediLink on ${new Date().toISOString()}  |  Record v${consultation.version || 1}  |  Consultation prescription record (not digitally signed).`,
          44,
          footerY,
          { width: pageWidth, align: 'center' }
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  generatePrescriptionPdf,
};
