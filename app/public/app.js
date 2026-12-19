/* ===========================================================================
   app.js — the little scripting Accounts' pages use. Everything works
   without it.
     • Adding a person: the password box is only needed for "Set it now",
       so it is switched on and off with the choice.
   "Are you sure?" questions come from dialog.js (forms with data-confirm).
   =========================================================================== */
(function () {
  'use strict';
  const pw = document.querySelector('.ga-pw');
  const modes = document.querySelectorAll('input[name="mode"]');
  if (pw && modes.length) {
    const update = () => {
      const set = document.querySelector('input[name="mode"][value="set"]').checked;
      pw.disabled = !set;
      pw.required = set;
      if (!set) pw.value = '';
    };
    modes.forEach((m) => m.addEventListener('change', update));
    update();
  }
}());
