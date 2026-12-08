const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const DependentPatient = require('../src/models/DependentPatient');
const {
  createFamilyMember,
  listFamilyMembers,
  getFamilyMemberById,
  updateFamilyMember,
  archiveFamilyMember,
} = require('../src/controllers/familyMemberController');

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('Auth Service — DependentPatient & Family Members API', () => {
  const origCreate = DependentPatient.create;
  const origFind = DependentPatient.find;
  const origFindById = DependentPatient.findById;

  afterEach(() => {
    DependentPatient.create = origCreate;
    DependentPatient.find = origFind;
    DependentPatient.findById = origFindById;
  });

  it('enforces required fields and authorization confirmation on createFamilyMember', async () => {
    const ownerId = new mongoose.Types.ObjectId().toString();

    const missingNameRes = mockRes();
    await createFamilyMember(
      {
        user: { userId: ownerId },
        body: { relationship: 'Mother', phoneNumber: '9999999999', authorizationConfirmed: true },
      },
      missingNameRes,
      (e) => { throw e; }
    );
    assert.equal(missingNameRes.statusCode, 400);

    const missingAuthRes = mockRes();
    await createFamilyMember(
      {
        user: { userId: ownerId },
        body: { fullName: 'Sunita', relationship: 'Mother', phoneNumber: '9999999999', authorizationConfirmed: false },
      },
      missingAuthRes,
      (e) => { throw e; }
    );
    assert.equal(missingAuthRes.statusCode, 400);

    const badRelRes = mockRes();
    await createFamilyMember(
      {
        user: { userId: ownerId },
        body: { fullName: 'Sunita', relationship: 'Neighbor', phoneNumber: '9999999999', authorizationConfirmed: true },
      },
      badRelRes,
      (e) => { throw e; }
    );
    assert.equal(badRelRes.statusCode, 400);
  });

  it('creates dependent owned by JWT userId without auto-merging or creating User login', async () => {
    const ownerId = new mongoose.Types.ObjectId().toString();
    const depId = new mongoose.Types.ObjectId();

    DependentPatient.create = async (doc) => ({
      _id: depId,
      ...doc,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const res = mockRes();
    await createFamilyMember(
      {
        user: { userId: ownerId },
        body: {
          fullName: 'Sunita Sharma',
          relationship: 'Mother',
          phoneNumber: '+91 98765 43210',
          authorizationConfirmed: true,
        },
      },
      res,
      (e) => { throw e; }
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.data.familyMember.ownerUserId, ownerId);
    assert.equal(res.body.data.familyMember.status, 'ACTIVE');
    assert.equal(res.body.data.familyMember.authorization.status, 'CONFIRMED');
  });

  it('enforces owner-only access on getFamilyMemberById, updateFamilyMember, and archiveFamilyMember', async () => {
    const realOwner = new mongoose.Types.ObjectId();
    const otherUser = new mongoose.Types.ObjectId();
    const depId = new mongoose.Types.ObjectId();

    DependentPatient.findById = () => ({
      lean: async () => ({
        _id: depId,
        ownerUserId: realOwner,
        fullName: 'Ramesh',
        relationship: 'Father',
        phoneNumber: '9999988888',
        status: 'ACTIVE',
      }),
      ownerUserId: realOwner,
      status: 'ACTIVE',
      save: async () => {},
    });

    const getRes = mockRes();
    await getFamilyMemberById(
      { user: { userId: otherUser.toString() }, params: { id: depId.toString() } },
      getRes,
      (e) => { throw e; }
    );
    assert.equal(getRes.statusCode, 403);

    const patchRes = mockRes();
    await updateFamilyMember(
      { user: { userId: otherUser.toString() }, params: { id: depId.toString() }, body: { fullName: 'Hacked' } },
      patchRes,
      (e) => { throw e; }
    );
    assert.equal(patchRes.statusCode, 403);

    const delRes = mockRes();
    await archiveFamilyMember(
      { user: { userId: otherUser.toString() }, params: { id: depId.toString() } },
      delRes,
      (e) => { throw e; }
    );
    assert.equal(delRes.statusCode, 403);
  });

  it('archiveFamilyMember sets status ARCHIVED without deleting record', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const depId = new mongoose.Types.ObjectId();
    let saved = false;

    const doc = {
      _id: depId,
      ownerUserId: ownerId,
      fullName: 'Ramesh',
      relationship: 'Father',
      phoneNumber: '9999988888',
      status: 'ACTIVE',
      archivedAt: null,
      save: async () => {
        saved = true;
      },
    };

    DependentPatient.findById = async () => doc;

    const res = mockRes();
    await archiveFamilyMember(
      { user: { userId: ownerId.toString() }, params: { id: depId.toString() } },
      res,
      (e) => { throw e; }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(doc.status, 'ARCHIVED');
    assert.ok(doc.archivedAt instanceof Date);
    assert.equal(res.body.data.familyMember.status, 'ARCHIVED');
  });

  it('has required indexes on DependentPatient schema', () => {
    const indexes = DependentPatient.schema.indexes();
    const hasOwnerIdx = indexes.some(([f]) => f.ownerUserId === 1 && !f.status);
    const hasOwnerStatusIdx = indexes.some(([f]) => f.ownerUserId === 1 && f.status === 1);
    const hasCreatedIdx = indexes.some(([f]) => f.createdAt === -1);
    assert.equal(hasOwnerIdx, true);
    assert.equal(hasOwnerStatusIdx, true);
    assert.equal(hasCreatedIdx, true);
  });
});
