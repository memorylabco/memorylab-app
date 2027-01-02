(function () {
  var dark = window.matchMedia('(prefers-color-scheme: dark)');
  function show() {
    document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
  }
  show();
  dark.addEventListener('change', show);
})();
