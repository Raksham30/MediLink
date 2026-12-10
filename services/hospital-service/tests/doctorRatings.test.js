const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const {
  attachDoctorRatingSummaries,
  formatCompactRatingSummary,
  sortDoctorsByRating,
} = require('../src/utils/doctorRatings');

describe('doctorRatings utility & index', () => {
  const originalFind = DoctorRatingSummary.find;

  afterEach(() => {
    DoctorRatingSummary.find = originalFind;
  });

  it('defines compound index { averageRating: -1, totalReviews: -1 } on DoctorRatingSummary', () => {
    const indexes = DoctorRatingSummary.schema.indexes();
    const hasRatingSortIndex = indexes.some(
      ([fields]) => fields.averageRating === -1 && fields.totalReviews === -1
    );
    assert.equal(hasRatingSortIndex, true);
  });

  it('formatCompactRatingSummary distinguishes unrated (null) from rated doctors', () => {
    assert.deepEqual(formatCompactRatingSummary(null), {
      averageRating: null,
      totalReviews: 0,
    });
    assert.deepEqual(
      formatCompactRatingSummary({ totalReviews: 0, averageRating: 0 }),
      { averageRating: null, totalReviews: 0 }
    );
    assert.deepEqual(
      formatCompactRatingSummary({ totalReviews: 124, averageRating: 4.83 }),
      { averageRating: 4.8, totalReviews: 124 }
    );
  });

  it('attachDoctorRatingSummaries enriches all doctors in a single batched query (no N+1)', async () => {
    let findCalls = 0;
    DoctorRatingSummary.find = (query) => {
      findCalls += 1;
      assert.deepEqual(query.doctorId.$in.sort(), ['doc-1', 'doc-2', 'doc-3']);
      return {
        select() {
          return {
            lean: async () => [
              { doctorId: 'doc-1', averageRating: 4.8, totalReviews: 124 },
              { doctorId: 'doc-3', averageRating: 4.5, totalReviews: 10 },
            ],
          };
        },
      };
    };

    const hospitals = [
      {
        _id: 'h1',
        doctors: [
          { doctorId: 'doc-1', name: 'Dr. One' },
          { doctorId: 'doc-2', name: 'Dr. Unrated' },
        ],
      },
      {
        _id: 'h2',
        doctors: [{ doctorId: 'doc-3', name: 'Dr. Three' }],
      },
    ];

    await attachDoctorRatingSummaries(hospitals);

    assert.equal(findCalls, 1);
    assert.deepEqual(hospitals[0].doctors[0].ratingSummary, {
      averageRating: 4.8,
      totalReviews: 124,
    });
    assert.deepEqual(hospitals[0].doctors[1].ratingSummary, {
      averageRating: null,
      totalReviews: 0,
    });
    assert.deepEqual(hospitals[1].doctors[0].ratingSummary, {
      averageRating: 4.5,
      totalReviews: 10,
    });
  });

  it('sortDoctorsByRating puts rated doctors first, tie-breaks by totalReviews, and sorts unrated last', () => {
    const doctors = [
      { doctorId: 'u2', name: 'Dr. Zara', ratingSummary: { averageRating: null, totalReviews: 0 } },
      { doctorId: 'r2', name: 'Dr. Few', ratingSummary: { averageRating: 4.8, totalReviews: 12 } },
      { doctorId: 'u1', name: 'Dr. Alpha', ratingSummary: { averageRating: null, totalReviews: 0 } },
      { doctorId: 'r1', name: 'Dr. Many', ratingSummary: { averageRating: 4.8, totalReviews: 124 } },
      { doctorId: 'r3', name: 'Dr. Top', ratingSummary: { averageRating: 4.9, totalReviews: 5 } },
    ];

    const sorted = sortDoctorsByRating(doctors);
    assert.deepEqual(
      sorted.map((d) => d.doctorId),
      ['r3', 'r1', 'r2', 'u1', 'u2']
    );
  });
});
