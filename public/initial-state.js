// Read the saved state before the first paint.
try {
  if (localStorage.getItem('staff-theme') === 'light') {
    document.documentElement.dataset.theme = 'light';
  }
} catch {
  // The page already has a default theme if local storage is unavailable.
}

try {
  if (sessionStorage.getItem('staff-token')) {
    document.documentElement.dataset.resuming = '';
  }
} catch {
  // Show the sign-in form when session storage is unavailable.
}
