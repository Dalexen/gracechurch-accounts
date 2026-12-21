/* ===========================================================================
   app.js — the little scripting Accounts' pages use. Everything works
   without it.
     • Adding a person: typing in the password box chooses "Set it now";
       choosing a one-time password empties the box.
     • The landing page: the greeting and the clock.
   "Are you sure?" questions come from dialog.js (forms with data-confirm).
   =========================================================================== */
(function () {
  'use strict';
  const pw = document.querySelector('.ga-pw');
  const modes = document.querySelectorAll('input[name="mode"]');
  if (pw && modes.length) {
    const setMode = document.querySelector('input[name="mode"][value="set"]');
    const update = () => {
      pw.required = setMode.checked;
      if (!setMode.checked) pw.value = '';
    };
    pw.addEventListener('input', () => { if (pw.value && !setMode.checked) { setMode.checked = true; update(); } });
    modes.forEach((m) => m.addEventListener('change', update));
    update();
  }
  // The landing page: "Good morning, Noah" and the time.
  const hello = document.querySelector('[data-hello]');
  if (hello && hello.dataset.hello) {
    const h = new Date().getHours();
    hello.textContent = `${h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}, ${hello.dataset.hello}`;
  }
  const clock = document.querySelector('[data-clock]');
  if (clock) {
    const tick = () => { clock.textContent = new Date().toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
    tick();
    setInterval(tick, 15000);
  }
}());
