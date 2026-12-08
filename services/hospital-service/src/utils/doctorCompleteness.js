const calculateDoctorCompleteness = (profile, accountInfo = null) => {
  const checks = [
    {
      key: 'professionalName',
      label: 'Professional name',
      done: Boolean(profile?.professionalName && String(profile.professionalName).trim()),
    },
    {
      key: 'photoUrl',
      label: 'Profile photo',
      done: Boolean(profile?.photoUrl || accountInfo?.avatarUrl),
    },
    {
      key: 'specialization',
      label: 'Specialization',
      done: Boolean(profile?.specialization && String(profile.specialization).trim()),
    },
    {
      key: 'qualifications',
      label: 'Qualifications',
      done: Array.isArray(profile?.qualifications) && profile.qualifications.length > 0,
    },
    {
      key: 'experienceYears',
      label: 'Years of experience',
      done: typeof profile?.experienceYears === 'number' && profile.experienceYears >= 0,
    },
    {
      key: 'bio',
      label: 'Professional bio',
      done: Boolean(profile?.bio && String(profile.bio).trim()),
    },
    {
      key: 'languages',
      label: 'Languages spoken',
      done: Array.isArray(profile?.languages) && profile.languages.length > 0,
    },
    {
      key: 'registration',
      label: 'Medical registration details',
      done: Boolean(profile?.registrationNumber && profile?.medicalCouncil),
    },
    {
      key: 'verifiedCredentials',
      label: 'Credential verification approved',
      done: profile?.verificationStatus === 'VERIFIED',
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
  calculateDoctorCompleteness,
};
