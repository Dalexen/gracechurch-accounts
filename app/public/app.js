/* ===========================================================================
   app.js — the little scripting Accounts' pages use. Everything works
   without it.
     • Adding a person: typing in the password box chooses "Set it now";
       choosing a one-time password empties the box.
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
}());
