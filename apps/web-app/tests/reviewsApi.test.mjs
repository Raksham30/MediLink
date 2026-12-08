import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ReviewsApiError,
  getPublicDoctorReviews,
  getPublicDoctorRatingSummary,
  getPublicDoctorProfile,
  createReview,
  editReview,
  deleteReview,
  getMyReviews,
  getEligibleReviews,
  getReviewByAppointment,
  dismissReviewPrompt,
  reportReview,
} from '../src/utils/reviewsApi.js';

function mockFetch(handler) {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return handler(url, options, calls.length);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = originalFetch;
    },
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('getPublicDoctorReviews builds query string and returns data', async () => {
  const mock = mockFetch(() =>
    jsonResponse({
      success: true,
      data: { reviews: [{ id: 'r1', rating: 5 }], pagination: { page: 2, total: 1 } },
    })
  );

  try {
    const data = await getPublicDoctorReviews('doc-123', {
      page: 2,
      limit: 10,
      rating: 5,
      sort: 'highest',
      baseUrl: 'http://hospital.test',
    });

    assert.equal(data.reviews.length, 1);
    assert.equal(
      mock.calls[0].url,
      'http://hospital.test/api/doctors/doc-123/reviews?page=2&limit=10&rating=5&sort=highest'
    );
    assert.equal(mock.calls[0].options.method, 'GET');
  } finally {
    mock.restore();
  }
});

test('getPublicDoctorRatingSummary and getPublicDoctorProfile hit public endpoints', async () => {
  const mock = mockFetch((url) => {
    if (url.endsWith('/rating-summary')) {
      return jsonResponse({ success: true, data: { averageRating: 4.5, totalReviews: 4 } });
    }
    return jsonResponse({ success: true, data: { doctor: { name: 'Dr. Rao' } } });
  });

  try {
    const summary = await getPublicDoctorRatingSummary('doc 1', {
      baseUrl: 'http://hospital.test',
    });
    const profile = await getPublicDoctorProfile('doc 1', {
      baseUrl: 'http://hospital.test',
    });

    assert.equal(summary.averageRating, 4.5);
    assert.equal(profile.doctor.name, 'Dr. Rao');
    assert.equal(
      mock.calls[0].url,
      'http://hospital.test/api/doctors/doc%201/rating-summary'
    );
    assert.equal(mock.calls[1].url, 'http://hospital.test/api/doctors/doc%201');
  } finally {
    mock.restore();
  }
});

test('createReview sends auth token, retries once on 401, and returns created review', async () => {
  const mock = mockFetch((_url, _options, attempt) => {
    if (attempt === 1) {
      return jsonResponse({ success: false, message: 'Expired' }, 401);
    }
    return jsonResponse({ success: true, data: { review: { id: 'rev-1', rating: 5 } } }, 201);
  });

  let refreshed = false;
  try {
    const data = await createReview(
      {
        appointmentId: 'appt-1',
        rating: 5,
        feedback: 'Great care',
        publicConsent: true,
      },
      {
        accessToken: 'old-token',
        refreshAccessToken: async () => {
          refreshed = true;
          return 'new-token';
        },
      },
      { baseUrl: 'http://hospital.test' }
    );

    assert.equal(refreshed, true);
    assert.equal(mock.calls.length, 2);
    assert.equal(mock.calls[0].options.headers.Authorization, 'Bearer old-token');
    assert.equal(mock.calls[1].options.headers.Authorization, 'Bearer new-token');
    assert.deepEqual(JSON.parse(mock.calls[1].options.body), {
      appointmentId: 'appt-1',
      rating: 5,
      feedback: 'Great care',
      publicConsent: true,
    });
    assert.equal(data.review.id, 'rev-1');
  } finally {
    mock.restore();
  }
});

test('patient review endpoints use expected HTTP methods and paths', async () => {
  const mock = mockFetch(() => jsonResponse({ success: true, data: { ok: true } }));
  const auth = { accessToken: 'tok' };
  const opts = { baseUrl: 'http://hospital.test' };

  try {
    await editReview('rev-1', { rating: 4, feedback: 'Updated' }, auth, opts);
    await deleteReview('rev-1', auth, opts);
    await getMyReviews({ page: 1, limit: 5 }, auth, opts);
    // Pass baseUrl inside first arg for getMyReviews
    await getMyReviews({ page: 1, limit: 5, ...opts }, auth);
    await getEligibleReviews(auth, opts);
    await getReviewByAppointment('appt-9', auth, opts);
    await dismissReviewPrompt('appt-9', auth, opts);
    await reportReview('rev-1', { reason: 'spam', details: 'promo' }, auth, opts);

    assert.equal(mock.calls[0].options.method, 'PATCH');
    assert.equal(mock.calls[0].url, 'http://hospital.test/api/reviews/rev-1');
    assert.equal(mock.calls[1].options.method, 'DELETE');
    assert.equal(mock.calls[1].url, 'http://hospital.test/api/reviews/rev-1');
    assert.equal(mock.calls[3].url, 'http://hospital.test/api/reviews/me?page=1&limit=5');
    assert.equal(mock.calls[4].url, 'http://hospital.test/api/reviews/eligible');
    assert.equal(mock.calls[5].url, 'http://hospital.test/api/reviews/appointment/appt-9');
    assert.equal(mock.calls[6].options.method, 'POST');
    assert.equal(mock.calls[6].url, 'http://hospital.test/api/reviews/appointment/appt-9/dismiss');
    assert.equal(mock.calls[7].options.method, 'POST');
    assert.equal(mock.calls[7].url, 'http://hospital.test/api/reviews/rev-1/report');
  } finally {
    mock.restore();
  }
});

test('throws ReviewsApiError on non-ok response and missing required params', async () => {
  const mock = mockFetch(() =>
    jsonResponse({ success: false, code: 'CONFLICT', message: 'Already reviewed' }, 409)
  );

  try {
    await assert.rejects(
      () =>
        createReview(
          { appointmentId: 'a1', rating: 5, publicConsent: true },
          { accessToken: 'tok' },
          { baseUrl: 'http://hospital.test' }
        ),
      (err) => {
        assert.ok(err instanceof ReviewsApiError);
        assert.equal(err.status, 409);
        assert.equal(err.code, 'CONFLICT');
        assert.equal(err.message, 'Already reviewed');
        return true;
      }
    );

    await assert.rejects(
      () => getPublicDoctorReviews('   '),
      (err) => err instanceof ReviewsApiError && err.status === 400
    );
  } finally {
    mock.restore();
  }
});
