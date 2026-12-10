const BLOCKED_ROUTE_PREFIXES = [
  '/login',
  '/auth',
  '/register',
  '/signup',
  '/checkout',
  '/patient/checkout',
];

const activeWorkflows = new Set();
const listeners = new Set();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener(Array.from(activeWorkflows));
    } catch {
      // Ignore subscriber errors
    }
  }
}

/**
 * Returns true if the given pathname is a critical/auth/checkout route where
 * automatic review popups must not appear.
 */
export function isBlockedRoute(pathname = '') {
  if (typeof pathname !== 'string' || !pathname.trim()) return false;
  const cleanPath = pathname.split('?')[0].split('#')[0].toLowerCase();
  return BLOCKED_ROUTE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}

/**
 * Marks a named blocking workflow (e.g. 'booking_modal', 'razorpay_checkout')
 * as active or inactive.
 */
export function setWorkflowBlocked(workflowKey, blocked) {
  if (!workflowKey) return;
  const key = String(workflowKey);
  const had = activeWorkflows.has(key);

  if (blocked && !had) {
    activeWorkflows.add(key);
    notifyListeners();
  } else if (!blocked && had) {
    activeWorkflows.delete(key);
    notifyListeners();
  }
}

export function isAnyWorkflowBlocked() {
  return activeWorkflows.size > 0;
}

export function getBlockedWorkflows() {
  return Array.from(activeWorkflows);
}

export function clearAllBlockedWorkflows() {
  if (activeWorkflows.size === 0) return;
  activeWorkflows.clear();
  notifyListeners();
}

export function subscribeWorkflowBlocking(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Central check determining whether an automatic review prompt is currently blocked.
 */
export function isReviewPromptBlocked({
  pathname = typeof window !== 'undefined' ? window.location.pathname : '',
  user = null,
  hasActiveModal = false,
} = {}) {
  if (!user || user.role !== 'patient') return true;
  if (hasActiveModal) return true;
  if (isBlockedRoute(pathname)) return true;
  if (isAnyWorkflowBlocked()) return true;
  return false;
}
