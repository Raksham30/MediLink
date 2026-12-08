/**
 * Compute real profile completeness for patients (and base account items for any user).
 * Never trusts client-supplied percentages.
 */
const calculatePatientCompleteness = (user) => {
  if (!user) {
    return { percentage: 0, completedCount: 0, totalCount: 7, missingFields: [] };
  }

  const checks = [
    { key: 'name', label: 'Full name', done: Boolean(user.name && String(user.name).trim()) },
    { key: 'emailVerified', label: 'Verified email', done: Boolean(user.isEmailVerified || user.isVerified) },
    {
      key: 'phoneVerified',
      label: 'Verified phone number',
      done: Boolean(user.isPhoneVerified && user.phoneNumber),
    },
    { key: 'dateOfBirth', label: 'Date of birth', done: Boolean(user.dateOfBirth) },
    { key: 'gender', label: 'Gender', done: Boolean(user.gender) },
    {
      key: 'avatar',
      label: 'Profile photo',
      done: Boolean(user.avatar?.fileId || user.avatarUrl),
    },
    {
      key: 'emergencyContact',
      label: 'Emergency contact',
      done: Boolean(
        user.medicalProfile?.emergencyContact?.name &&
          user.medicalProfile?.emergencyContact?.phoneNumber
      ),
    },
  ];

  const completedCount = checks.filter((c) => c.done).length;
  const totalCount = checks.length;
  const percentage = Math.round((completedCount / totalCount) * 100);
  const missingFields = checks.filter((c) => !c.done).map((c) => ({ key: c.key, label: c.label }));

  return {
    percentage,
    completedCount,
    totalCount,
    missingFields,
  };
};

module.exports = {
  calculatePatientCompleteness,
};
