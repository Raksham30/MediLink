const hospitalClient = require('./hospitalClient');

const SPECIALIZATION_ALIASES = {
  'general physician': 'General Medicine',
  'internal medicine': 'General Medicine',
  'family medicine': 'General Medicine',
  'primary care': 'General Medicine',
  'general practitioner': 'General Medicine',
  'skin specialist': 'Dermatology',
  'skin doctor': 'Dermatology',
  dermatologist: 'Dermatology',
  'heart specialist': 'Cardiology',
  'heart doctor': 'Cardiology',
  cardiologist: 'Cardiology',
  'bone specialist': 'Orthopedics',
  'bone doctor': 'Orthopedics',
  'joint specialist': 'Orthopedics',
  orthopedic: 'Orthopedics',
  orthopaedic: 'Orthopedics',
  'eye specialist': 'Ophthalmology',
  'eye doctor': 'Ophthalmology',
  ophthalmologist: 'Ophthalmology',
  'ear nose throat': 'ENT',
  'ent specialist': 'ENT',
  otolaryngologist: 'ENT',
  'brain specialist': 'Neurology',
  'nerve specialist': 'Neurology',
  neurologist: 'Neurology',
  'child specialist': 'Pediatrics',
  pediatrician: 'Pediatrics',
  paediatrician: 'Pediatrics',
};

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedCategories = null;
let cacheExpiresAt = 0;

function clearCategoryCache() {
  cachedCategories = null;
  cacheExpiresAt = 0;
}

async function fetchRealCategories(client = hospitalClient) {
  const now = Date.now();
  if (cachedCategories && now < cacheExpiresAt) {
    return cachedCategories;
  }

  const categories = await client.getCategories();
  cachedCategories = Array.isArray(categories) ? categories : [];
  cacheExpiresAt = now + CACHE_TTL_MS;
  return cachedCategories;
}

function resolveAlias(rawSpec) {
  if (typeof rawSpec !== 'string') return '';
  const trimmed = rawSpec.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  return SPECIALIZATION_ALIASES[lower] || trimmed;
}

/**
 * Maps requested specialization strings/aliases to real Hospital Service categories.
 * Unsupported strings are dropped and never turned into queries or new categories.
 */
async function mapSpecializationsToCategories(requestedSpecializations, client = hospitalClient) {
  const list = Array.isArray(requestedSpecializations) ? requestedSpecializations : [];
  if (list.length === 0) {
    return { matchedSpecializations: [], categoryIds: [], droppedSpecializations: [] };
  }

  const realCategories = await fetchRealCategories(client);
  const byLowerName = new Map(
    realCategories.map((c) => [String(c.name || '').trim().toLowerCase(), c])
  );

  const matchedSpecializations = [];
  const categoryIdsSet = new Set();
  const droppedSpecializations = [];
  const seenMatched = new Set();

  for (const raw of list) {
    const canonical = resolveAlias(raw);
    const cat = canonical ? byLowerName.get(canonical.toLowerCase()) : null;
    if (!cat) {
      if (typeof raw === 'string' && raw.trim()) {
        droppedSpecializations.push(raw.trim());
      }
      continue;
    }

    if (!seenMatched.has(cat.name)) {
      seenMatched.add(cat.name);
      matchedSpecializations.push(cat.name);
    }
    for (const id of cat.categoryIds || []) {
      categoryIdsSet.add(String(id));
    }
  }

  return {
    matchedSpecializations,
    categoryIds: Array.from(categoryIdsSet),
    droppedSpecializations,
  };
}

module.exports = {
  SPECIALIZATION_ALIASES,
  clearCategoryCache,
  resolveAlias,
  fetchRealCategories,
  mapSpecializationsToCategories,
};
