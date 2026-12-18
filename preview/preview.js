document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-signup],#publicLogin').forEach(button => {
    button.addEventListener('click', event => {
      event.preventDefault();
      alert('This is a visual preview. Accounts and database features are available in the local app.');
    });
  });
});
