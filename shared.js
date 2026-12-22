(() => {
  const API = 'http://127.0.0.1:3000/api';
  const $ = (s, r=document) => r.querySelector(s);
  const setStatus = (node, message, error=false) => { if(node){node.textContent=message;node.dataset.state=error?'error':'success';} };
  async function api(path, options={}) {
    const response = await fetch(`${API}${path}`, {credentials:'include', headers:{'Content-Type':'application/json', ...(options.headers||{})}, ...options});
    const data = await response.json().catch(()=>({message:'Unexpected server response'}));
    if(!response.ok) throw new Error(data.message || 'Request failed');
    return data;
  }
  // Home daily thought
  const homeThought = $('#homeThoughtText');
  if(homeThought){ api('/thoughts/today').then(d=>{homeThought.textContent=d.thought.text;$('#homeThoughtAuthor').textContent='— '+(d.thought.author||'Unknown author');}).catch(()=>{}); }
  // Registration and email verification
  const register = $('#registerForm');

  if (register) {
    const verification = document.createElement('form');
    verification.className = register.className;
    verification.hidden = true;

    verification.innerHTML = `
      <p class="eyebrow">EMAIL VERIFICATION</p>
      <h2>Verify your email</h2>
      <label>Email
        <input name="email" type="email" required>
      </label>
      <label>Verification code
        <input name="otp" type="text"
          inputmode="numeric" pattern="[0-9]{6}"
          maxlength="6" autocomplete="one-time-code" required>
      </label>
      <button class="button button-dark" type="submit">
        Verify email
      </button>
      <button class="button button-light" type="button"
        data-resend>Resend OTP</button>
      <p role="status" class="form-status"></p>
    `;

    register.after(verification);

    const verifyStatus = verification.querySelector('[role="status"]');
    const resend = verification.querySelector('[data-resend]');

    const existing = document.createElement('button');
    existing.type = 'button';
    existing.className = 'button button-light';
    existing.textContent = 'Already registered? Verify email';

    register.append(existing);

    function showVerification(email) {
      verification.elements.email.value = email || '';
      register.reset();
      register.hidden = true;
      register.style.display = 'none';
      verification.hidden = false;
      verification.elements.email.focus();
    }

    existing.addEventListener('click', () => {
      showVerification(register.elements.email.value);
    });

    register.addEventListener('submit', async e => {
      e.preventDefault();

      const f = new FormData(register);
      const status = $('#registerStatus');
      const submit = register.querySelector('[type="submit"]');

      if (f.get('password') !== f.get('confirmPassword')) {
        return setStatus(status, 'Passwords do not match.', true);
      }

      if (submit) submit.disabled = true;

      try {
        const result = await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: f.get('fullName'),
            username: f.get('username'),
            email: f.get('email'),
            password: f.get('password'),
            confirm_password: f.get('confirmPassword')
          })
        });

        showVerification(f.get('email'));

        setStatus(
          verifyStatus,
          result.message,
          result.email_sent === false
        );

      } catch (err) {
        setStatus(status, err.message, true);
      } finally {
        if (submit) submit.disabled = false;
      }
    });

    verification.addEventListener('submit', async e => {
      e.preventDefault();

      const submit = verification.querySelector('[type="submit"]');
      submit.disabled = true;
      resend.disabled = true;

      try {
        const result = await api('/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({
            email: verification.elements.email.value,
            otp: verification.elements.otp.value
          })
        });

        verification.reset();
        verification.replaceChildren();

        const message = document.createElement('p');
        message.textContent = result.message;

        const link = document.createElement('a');
        link.href = 'login.html';
        link.className = 'button button-dark';
        link.textContent = 'Continue to login';

        verification.append(message, link);

      } catch (err) {
        setStatus(verifyStatus, err.message, true);
      } finally {
        submit.disabled = false;
        resend.disabled = false;
      }
    });

    resend.addEventListener('click', async () => {
      if (!verification.elements.email.reportValidity()) return;

      resend.disabled = true;

      try {
        const result = await api('/auth/resend-otp', {
          method: 'POST',
          body: JSON.stringify({
            email: verification.elements.email.value
          })
        });

        setStatus(verifyStatus, result.message);

        setTimeout(() => {
          resend.disabled = false;
        }, 60000);

      } catch (err) {
        setStatus(verifyStatus, err.message, true);
        resend.disabled = false;
      }
    });
  }

  // Login
  const login = $('#loginForm');

  login?.addEventListener('submit', async e => {
    e.preventDefault();

    const f = new FormData(login);
    const submit = login.querySelector('[type="submit"]');

    if (submit) submit.disabled = true;

    try {
      await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: f.get('identity'),
          password: f.get('password')
        })
      });

      login.reset();
      location.href = 'profile.html';

    } catch (err) {
      setStatus($('#loginStatus'), err.message, true);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  // Password recovery integration
  if (login) {
    const forgot = document.createElement('button');
    forgot.type = 'button';
    forgot.className = 'button';
    forgot.textContent = 'Forgot password?';
    login.append(forgot);

    const recovery = document.createElement('form');
    recovery.className = 'prologue-form auth-form';
    recovery.style.display = 'none';

    recovery.innerHTML = `
      <h2>Reset your password</h2>

      <div id="recoveryEmailStep">
        <label>Registered email
          <input type="email" name="email"
                 autocomplete="email" required>
        </label>
      </div>

      <div id="recoveryOTPStep" hidden>
        <label>Recovery code
          <input name="otp" inputmode="numeric"
                 autocomplete="one-time-code"
                 pattern="[0-9]{6}" maxlength="6">
        </label>
        <p>Enter the six-digit code from your email.</p>
        <button type="button" id="recoveryResend"
                class="button">Resend recovery code</button>
      </div>

      <div id="recoveryPasswordStep" hidden>
        <label>New password
          <input name="password" type="password"
                 autocomplete="new-password">
        </label>
        <label>Confirm new password
          <input name="confirm_password" type="password"
                 autocomplete="new-password">
        </label>
        <p>Use at least 8 characters with uppercase,
        lowercase, a number and a special character.
        Maximum 72 UTF-8 bytes.</p>
      </div>

      <button type="submit" class="button button-dark">
        Send recovery code
      </button>

      <button type="button" id="recoveryBack"
              class="button">Back to login</button>

      <p class="form-status" role="status"
         aria-live="polite" id="recoveryStatus"></p>
    `;

    login.after(recovery);

    const emailStep = $('#recoveryEmailStep', recovery);
    const otpStep = $('#recoveryOTPStep', recovery);
    const passwordStep = $('#recoveryPasswordStep', recovery);
    const status = $('#recoveryStatus', recovery);
    const resend = $('#recoveryResend', recovery);
    const back = $('#recoveryBack', recovery);
    const submit = recovery.querySelector('[type="submit"]');
    const fields = recovery.elements;

    let stage = 1;
    let email = '';
    let resetToken = '';
    let busy = false;
    let resendTimer = null;

    function stopCooldown() {
      clearInterval(resendTimer);
      resendTimer = null;
      resend.textContent = 'Resend recovery code';
    }

    function cooldown() {
      stopCooldown();
      const deadline = Date.now() + 60000;
      resend.disabled = true;

      function tick() {
        const seconds = Math.max(
          0, Math.ceil((deadline - Date.now()) / 1000)
        );

        resend.textContent = seconds
          ? `Resend in ${seconds}s`
          : 'Resend recovery code';

        if (!seconds) {
          stopCooldown();
          resend.disabled = busy;
        }
      }

      tick();
      resendTimer = setInterval(tick, 1000);
    }

    function showStage(next) {
      stage = next;

      emailStep.hidden = next !== 1;
      otpStep.hidden = next !== 2;
      passwordStep.hidden = next !== 3;

      fields.email.disabled = next !== 1;
      fields.otp.disabled = next !== 2;
      fields.password.disabled = next !== 3;
      fields.confirm_password.disabled = next !== 3;

      fields.otp.required = next === 2;
      fields.password.required = next === 3;
      fields.confirm_password.required = next === 3;

      submit.textContent = [
        '', 'Send recovery code',
        'Verify recovery code', 'Reset password'
      ][next];
    }

    function setBusy(value) {
      busy = value;
      submit.disabled = value;
      back.disabled = value;
      resend.disabled = value || resendTimer !== null;
    }

    function returnToLogin() {
      stopCooldown();
      resetToken = '';
      email = '';
      recovery.reset();
      showStage(1);
      recovery.style.display = 'none';
      login.style.display = '';
    }

    forgot.addEventListener('click', () => {
      recovery.reset();
      resetToken = '';
      email = '';
      showStage(1);
      setStatus(status, '');
      login.reset();
      login.style.display = 'none';
      recovery.style.display = '';
      fields.email.focus();
    });

    back.addEventListener('click', returnToLogin);

    recovery.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;

      setBusy(true);

      try {
        if (stage === 1) {
          email = fields.email.value.trim().toLowerCase();

          const data = await api('/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email })
          });

          showStage(2);
          cooldown();
          setStatus(status, data.message);
          fields.otp.focus();

        } else if (stage === 2) {
          const data = await api('/auth/verify-reset-otp', {
            method: 'POST',
            body: JSON.stringify({
              email,
              otp: fields.otp.value.trim()
            })
          });

          if (!/^[a-f0-9]{64}$/.test(data.reset_token || '')) {
            throw new Error('Invalid recovery response.');
          }

          resetToken = data.reset_token;
          fields.otp.value = '';
          stopCooldown();
          showStage(3);
          setStatus(status, 'Recovery code verified.');
          fields.password.focus();

        } else if (stage === 3) {
          const password = fields.password.value;
          const confirm_password = fields.confirm_password.value;

          if (
            password.length < 8 ||
            new TextEncoder().encode(password).length > 72 ||
            !/[A-Z]/.test(password) ||
            !/[a-z]/.test(password) ||
            !/[0-9]/.test(password) ||
            !/[^a-zA-Z0-9\s]/.test(password)
          ) {
            throw new Error('Password does not meet the requirements.');
          }

          if (password !== confirm_password) {
            throw new Error('Passwords do not match.');
          }

          const data = await api('/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({
              reset_token: resetToken,
              password,
              confirm_password
            })
          });

          returnToLogin();
          setStatus($('#loginStatus'),
            data.message || 'Password reset successful. Please sign in.');
        }

      } catch (err) {
        setStatus(status, err.message, true);
      } finally {
        setBusy(false);
      }
    });

    resend.addEventListener('click', async () => {
      if (busy || resendTimer !== null || stage !== 2) return;

      setBusy(true);

      try {
        const data = await api('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email })
        });

        fields.otp.value = '';
        cooldown();
        setStatus(status, data.message);

      } catch (err) {
        setStatus(status, err.message, true);
      } finally {
        setBusy(false);
      }
    });
  }

  // Profile integration
  const profileForm = $('#profileForm');

  if (profileForm) {
    const status = $('#profileStatus');
    const fields = profileForm.elements;
    const submit = profileForm.querySelector('[type="submit"]');
    let currentProfile = null;

    const pictureInput = fields.profilePicture;
    pictureInput.type = 'file';
    pictureInput.accept = 'image/jpeg,image/png,image/webp';
    pictureInput.required = false;
    pictureInput.removeAttribute('placeholder');

    const pictureLabel = pictureInput.closest('label');
    pictureLabel.replaceChildren(
      document.createTextNode('Upload profile picture'),
      pictureInput
    );

    const pictureHelp = document.createElement('small');
    pictureHelp.textContent = 'JPEG, PNG or WebP. Maximum 5 MB.';
    pictureLabel.append(pictureHelp);

    const removePicture = document.createElement('button');
    removePicture.type = 'button';
    removePicture.className = 'button button-light';
    removePicture.textContent = 'Remove profile picture';
    pictureLabel.after(removePicture);

    const genresLabel = fields.preferredGenres.closest('label');
    genresLabel.hidden = true;
    genresLabel.style.display = 'none';
    fields.preferredGenres.disabled = true;

    const interestsBox = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Reading interests';
    interestsBox.append(legend);

    const interests = {
      reading: 'Reading',
      creative_writing: 'Creative writing',
      ai_stories: 'AI stories',
      poetry: 'Poetry',
      literary_competitions: 'Literary competitions',
      book_discussions: 'Book discussions',
      literary_events: 'Literary events'
    };

    for (const [value, title] of Object.entries(interests)) {
      const label = document.createElement('label');
      label.className = 'check-row';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'interests';
      input.value = value;

      label.append(input, document.createTextNode(title));
      interestsBox.append(label);
    }

    genresLabel.after(interestsBox);

    function renderProfile(p) {
      currentProfile = p;

      $('#profileName').textContent =
        p.display_name || p.full_name;

      $('#profileUsername').textContent = '@' + p.username;

      fields.username.value = p.username;
      fields.bio.value = p.bio || '';
      fields.isPrivate.checked = !Boolean(p.is_public);

      const avatar = $('#profileAvatar');

      avatar.textContent =
        (p.display_name || p.full_name || 'P')
        .charAt(0).toUpperCase();

      if (p.profile_picture_url) {
        const url = new URL(p.profile_picture_url);

        if (url.protocol === 'https:') {
          const img = document.createElement('img');
          img.src = url.href;
          img.alt = 'Profile picture';
          img.style.cssText =
            'width:100%;height:100%;object-fit:cover;border-radius:50%';

          avatar.replaceChildren(img);
        }
      }
    }

    function setBusy(busy) {
      for (const element of profileForm.elements) {
        element.disabled = busy;
      }

      fields.preferredGenres.disabled = true;
      $('#logoutButton').disabled = busy;
    }

    async function loadProfile() {
      setBusy(true);

      try {
        const [profileData, preferences] = await Promise.all([
          api('/profiles/me'),
          api('/preferences/me')
        ]);

        renderProfile(profileData.profile);

        if (!Array.isArray(preferences.interests)) {
          throw new Error('Unable to load reading interests');
        }

        for (const input of interestsBox.querySelectorAll('input')) {
          input.checked = preferences.interests.includes(input.value);
        }

        setBusy(false);
        setStatus(status, '');

      } catch (err) {
        setStatus(status, err.message + '. Please sign in again or refresh.', true);
        $('#logoutButton').disabled = false;
      }
    }

    profileForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (!currentProfile) return;

      const username = fields.username.value.trim().toLowerCase();
      const bio = fields.bio.value;
      const isPublic = !fields.isPrivate.checked;
      const file = pictureInput.files[0];

      const selectedInterests = [
        ...interestsBox.querySelectorAll('input:checked')
      ].map(input => input.value);

      if (file && (
        file.size > 5 * 1024 * 1024 ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      )) {
        return setStatus(status, 'Select a supported image under 5 MB.', true);
      }

      setBusy(true);
      const saved = [];

      try {
        if (username !== currentProfile.username) {
          await api('/account/username', {
            method: 'PATCH',
            body: JSON.stringify({ username })
          });

          currentProfile.username = username;
          saved.push('username');
        }

        await api('/profiles/me', {
          method: 'PATCH',
          body: JSON.stringify({ bio })
        });

        saved.push('biography');

        await api('/profiles/me/privacy', {
          method: 'PATCH',
          body: JSON.stringify({ is_public: isPublic })
        });

        saved.push('privacy');

        await api('/preferences/me', {
          method: 'PUT',
          body: JSON.stringify({ interests: selectedInterests })
        });

        saved.push('interests');

        if (file) {
          const form = new FormData();
          form.append('profile_picture', file);

          const response = await fetch(
            API + '/profiles/me/picture',
            {
              method: 'POST',
              credentials: 'include',
              body: form
            }
          );

          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.message || 'Image upload failed');
          }

          pictureInput.value = '';
          saved.push('profile picture');
        }

        const updated = await api('/profiles/me');
        renderProfile(updated.profile);

        setStatus(status, 'Profile saved successfully.');

      } catch (err) {
        const prefix = saved.length
          ? 'Saved: ' + saved.join(', ') + '. Remaining update failed: '
          : '';

        setStatus(status, prefix + err.message, true);

      } finally {
        setBusy(false);
      }
    });

    removePicture.addEventListener('click', async () => {
      if (!currentProfile) return;
      setBusy(true);

      try {
        await api('/profiles/me/picture', {
          method: 'DELETE'
        });

        pictureInput.value = '';
        const updated = await api('/profiles/me');
        renderProfile(updated.profile);

        setStatus(status, 'Profile picture removed.');

      } catch (err) {
        setStatus(status, err.message, true);
      } finally {
        setBusy(false);
      }
    });

    loadProfile();
  }

  // Secure logout
  $('#logoutButton')?.addEventListener('click', async () => {
    const button = $('#logoutButton');
    button.disabled = true;

    try {
      await api('/auth/logout', { method: 'POST' });
      location.href = 'login.html';

    } catch (err) {
      setStatus($('#profileStatus'), err.message, true);
      button.disabled = false;
    }
  });

  // Account security integration
  if (profileForm) {
    const settings = document.createElement('section');
    settings.className = 'section';
    settings.style.display = 'none';

    settings.innerHTML = `
      <div class="section-heading">
        <p class="eyebrow">ACCOUNT SECURITY</p>
        <h2>Account settings</h2>
      </div>

      <form id="changePasswordForm" class="prologue-form">
        <h3>Change password</h3>

        <label>Current password
          <input type="password" name="current_password"
                 autocomplete="current-password" required>
        </label>

        <label>New password
          <input type="password" name="new_password"
                 autocomplete="new-password" minlength="8" required>
        </label>

        <label>Confirm new password
          <input type="password" name="confirm_password"
                 autocomplete="new-password" required>
        </label>

        <p>Use uppercase, lowercase, a number and a special
        character. Changing your password signs out all devices.</p>

        <button class="button button-dark" type="submit">
          Change password
        </button>

        <p class="form-status" role="status"></p>
      </form>

      <form id="changeEmailForm" class="prologue-form">
        <h3>Change email address</h3>
        <p id="accountCurrentEmail"></p>

        <label>Current password
          <input type="password" name="current_password"
                 autocomplete="current-password" required>
        </label>

        <label>New email address
          <input type="email" name="new_email"
                 autocomplete="email" required>
        </label>

        <label id="emailChangeOTPLabel" hidden>
          Verification code
          <input name="otp" inputmode="numeric"
                 autocomplete="one-time-code"
                 pattern="[0-9]{6}" maxlength="6" disabled>
        </label>

        <button class="button button-dark" type="submit">
          Send verification code
        </button>

        <button class="button" id="cancelEmailChange"
                type="button" hidden>
          Start again
        </button>

        <p class="form-status" role="status"></p>
      </form>

      <div class="prologue-form">
        <h3>Login security</h3>
        <p>Sign out of every device connected to your account.</p>

        <button class="button button-dark"
                id="logoutAllDevices" type="button">
          Log out all devices
        </button>

        <p id="logoutAllStatus" class="form-status"
           role="status"></p>
      </div>

      <form id="deactivateAccountForm" class="prologue-form">
        <h3>Deactivate account</h3>

        <p>Your account will become unavailable until you
        reactivate it. This does not permanently delete your data.</p>

        <label>Confirm your password
          <input type="password" name="password"
                 autocomplete="current-password" required>
        </label>

        <label class="check-row">
          <input type="checkbox" required>
          I understand that my account will be deactivated.
        </label>

        <button class="button button-dark" type="submit">
          Deactivate account
        </button>

        <p class="form-status" role="status"></p>
      </form>
    `;

    profileForm.closest('section').after(settings);

    const passwordForm = $('#changePasswordForm');
    const emailForm = $('#changeEmailForm');
    const deactivateForm = $('#deactivateAccountForm');
    const logoutAll = $('#logoutAllDevices');
    const cancelEmail = $('#cancelEmailChange');

    let emailVerificationPending = false;

    function accountPost(path, body, method = 'POST') {
      return api(path, {
        method,
        body: JSON.stringify(body)
      });
    }

    function accountLoginAgain(message) {
      alert(message);
      location.replace('login.html');
    }

    function bindAccountForm(form, handler) {
      let busy = false;

      form.addEventListener('submit', async e => {
        e.preventDefault();
        if (busy) return;

        const status = form.querySelector('.form-status');
        const controls = Array.from(form.elements);
        const previous = controls.map(el => el.disabled);

        busy = true;
        controls.forEach(el => el.disabled = true);

        try {
          await handler(status);
        } catch (err) {
          setStatus(status, err.message, true);
        } finally {
          controls.forEach((el, i) => el.disabled = previous[i]);
          busy = false;

          if (form === emailForm) {
            syncEmailStep();
          }
        }
      });
    }

    bindAccountForm(passwordForm, async status => {
      const f = passwordForm.elements;
      const current_password = f.current_password.value;
      const new_password = f.new_password.value;
      const confirm_password = f.confirm_password.value;

      if (
        new_password.length < 8 ||
        new TextEncoder().encode(new_password).length > 72 ||
        !/[A-Z]/.test(new_password) ||
        !/[a-z]/.test(new_password) ||
        !/[0-9]/.test(new_password) ||
        !/[^a-zA-Z0-9\s]/.test(new_password)
      ) {
        throw new Error('Password does not meet the requirements.');
      }

      if (new_password !== confirm_password) {
        throw new Error('Passwords do not match.');
      }

      if (new_password === current_password) {
        throw new Error('New password must differ from current password.');
      }

      const data = await accountPost('/account/password', {
        current_password,
        new_password,
        confirm_password
      }, 'PATCH');

      passwordForm.reset();
      accountLoginAgain(data.message);
    });

    function syncEmailStep() {
      const f = emailForm.elements;

      $('#emailChangeOTPLabel').hidden = !emailVerificationPending;
      f.otp.disabled = !emailVerificationPending;
      f.otp.required = emailVerificationPending;
      f.new_email.disabled = emailVerificationPending;
      cancelEmail.hidden = !emailVerificationPending;

      emailForm.querySelector('[type="submit"]').textContent =
        emailVerificationPending
          ? 'Verify and change email'
          : 'Send verification code';
    }

    cancelEmail.addEventListener('click', () => {
      emailVerificationPending = false;
      emailForm.reset();
      syncEmailStep();
      setStatus(emailForm.querySelector('.form-status'), '');
    });

    bindAccountForm(emailForm, async status => {
      const f = emailForm.elements;
      const current_password = f.current_password.value;

      if (!emailVerificationPending) {
        const data = await accountPost(
          '/account/email-change/request', {
            current_password,
            new_email: f.new_email.value.trim().toLowerCase()
          }
        );

        emailVerificationPending = true;
        f.current_password.value = '';
        setStatus(status, data.message +
          ' Enter your current password again with the code.');

      } else {
        const data = await accountPost(
          '/account/email-change/verify', {
            current_password,
            otp: f.otp.value.trim()
          }
        );

        emailForm.reset();

        accountLoginAgain(data.message +
          (data.notification_sent === false
            ? ' The old email notification could not be delivered.'
            : ''));
      }
    });

    logoutAll.addEventListener('click', async () => {
      if (!confirm('Log out from all devices?')) return;

      logoutAll.disabled = true;

      try {
        const data = await api('/auth/logout-all', {
          method: 'POST'
        });

        accountLoginAgain(data.message || 'Logged out from all devices.');
      } catch (err) {
        setStatus($('#logoutAllStatus'), err.message, true);
        logoutAll.disabled = false;
      }
    });

    bindAccountForm(deactivateForm, async status => {
      if (!confirm('Deactivate your account?')) return;

      const data = await accountPost('/account/deactivate', {
        password: deactivateForm.elements.password.value
      });

      deactivateForm.reset();
      accountLoginAgain(data.message);
    });

    async function loadAccountSettings() {
      try {
        const data = await api('/profiles/me');

        $('#accountCurrentEmail').textContent =
          'Current email: ' + data.profile.email;

        syncEmailStep();
        settings.style.display = '';

      } catch (err) {
        settings.style.display = 'none';
      }
    }

    loadAccountSettings();
  }

  // Session and reactivation integration

  if (profileForm) {
    const logoutAll = $('#logoutAllDevices');

    if (logoutAll) {
      const panel = document.createElement('div');
      panel.className = 'prologue-form';

      panel.innerHTML = `
        <h3>Active login sessions</h3>
        <p>View and manage devices signed into your account.</p>
        <button type="button" class="button" id="refreshSessions">
          Refresh sessions
        </button>
        <div id="sessionList"></div>
        <p id="sessionStatus" class="form-status" role="status"></p>
      `;

      logoutAll.closest('.prologue-form').after(panel);

      const list = $('#sessionList', panel);
      const status = $('#sessionStatus', panel);
      const refresh = $('#refreshSessions', panel);

      let busy = false;

      function formatSessionDate(value) {
        if (!value) return 'Unavailable';

        const date = new Date(value);

        return Number.isNaN(date.getTime())
          ? 'Unavailable'
          : date.toLocaleString();
      }

      function sessionText(card, label, value) {
        const p = document.createElement('p');
        p.textContent = label + ': ' + value;
        card.append(p);
      }

      async function loadSessions() {
        if (busy) return;

        busy = true;
        refresh.disabled = true;
        list.replaceChildren();

        try {
          const data = await api('/account/sessions');

          if (!Array.isArray(data.sessions)) {
            throw new Error('Invalid session response.');
          }

          if (!data.sessions.length) {
            list.textContent = 'No active sessions found.';
          }

          for (const session of data.sessions) {
            const card = document.createElement('article');
            card.className = 'community-card';

            const heading = document.createElement('h3');
            heading.textContent = session.is_current
              ? 'Current device'
              : 'Other device';

            card.append(heading);

            sessionText(card, 'Browser',
              session.user_agent || 'Unknown browser');

            sessionText(card, 'Signed in',
              formatSessionDate(session.created_at));

            sessionText(card, 'Last active',
              formatSessionDate(session.last_active_at));

            sessionText(card, 'Expires',
              formatSessionDate(session.expires_at));

            const revoke = document.createElement('button');
            revoke.type = 'button';
            revoke.className = 'button button-dark';

            revoke.textContent = session.is_current
              ? 'Log out this device'
              : 'Revoke session';

            revoke.addEventListener('click', async () => {
              if (busy) return;

              if (!confirm('Sign out this session?')) return;

              if (!/^[a-f0-9]{64}$/.test(session.session_id)) {
                setStatus(status, 'Invalid session identifier.', true);
                return;
              }

              busy = true;
              revoke.disabled = true;
              refresh.disabled = true;

              try {
                const result = await api(
                  '/account/sessions/' +
                  encodeURIComponent(session.session_id),
                  { method: 'DELETE' }
                );

                if (result.login_required) {
                  alert(result.message);
                  location.replace('login.html');
                  return;
                }

                busy = false;
                await loadSessions();
                setStatus(status, result.message);

              } catch (err) {
                setStatus(status, err.message, true);

              } finally {
                busy = false;
                revoke.disabled = false;
                refresh.disabled = false;
              }
            });

            card.append(revoke);
            list.append(card);
          }

          setStatus(status, '');

        } catch (err) {
          setStatus(status, err.message, true);

        } finally {
          busy = false;
          refresh.disabled = false;
        }
      }

      refresh.addEventListener('click', loadSessions);
      loadSessions();
    }
  }

  // Reactivation interface

  if (login) {
    const openReactivation = document.createElement('button');
    openReactivation.type = 'button';
    openReactivation.className = 'button';
    openReactivation.textContent = 'Reactivate account';

    login.append(openReactivation);

    const form = document.createElement('form');
    form.className = 'prologue-form auth-form';
    form.style.display = 'none';

    form.innerHTML = `
      <h2>Reactivate your account</h2>

      <p>Restore access to your deactivated PROLOGUE account.</p>

      <label>Registered email
        <input type="email" name="email"
               autocomplete="email" required>
      </label>

      <label>Password
        <input type="password" name="password"
               autocomplete="current-password" required>
      </label>

      <div id="reactivationOTPStep" hidden>
        <label>Verification code
          <input name="otp" inputmode="numeric"
                 autocomplete="one-time-code"
                 maxlength="6" pattern="[0-9]{6}" disabled>
        </label>
      </div>

      <button type="submit" class="button button-dark">
        Send verification code
      </button>

      <button type="button" class="button"
              id="restartReactivation" hidden>
        Start again
      </button>

      <button type="button" class="button"
              id="backFromReactivation">
        Back to login
      </button>

      <p class="form-status" role="status"></p>
    `;

    login.after(form);

    const fields = form.elements;
    const otpStep = $('#reactivationOTPStep', form);
    const restart = $('#restartReactivation', form);
    const back = $('#backFromReactivation', form);
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector('.form-status');

    let pending = false;
    let busy = false;

    function syncReactivation() {
      otpStep.hidden = !pending;
      fields.otp.disabled = !pending;
      fields.otp.required = pending;
      fields.email.readOnly = pending;
      restart.hidden = !pending;

      submit.textContent = pending
        ? 'Verify and reactivate'
        : 'Send verification code';
    }

    function resetReactivation() {
      pending = false;
      form.reset();
      syncReactivation();
      setStatus(status, '');
    }

    openReactivation.addEventListener('click', () => {
      resetReactivation();
      login.reset();
      login.style.display = 'none';
      form.style.display = '';
      fields.email.focus();
    });

    restart.addEventListener('click', resetReactivation);

    back.addEventListener('click', () => {
      resetReactivation();
      form.style.display = 'none';
      login.style.display = '';
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();

      if (busy) return;

      const body = {
        email: fields.email.value.trim().toLowerCase(),
        password: fields.password.value
      };

      if (pending) {
        body.otp = fields.otp.value.trim();
      }

      const controls = Array.from(form.elements);
      const previous = controls.map(el => el.disabled);

      busy = true;
      controls.forEach(el => el.disabled = true);

      try {
        const data = await api(
          pending
            ? '/account/reactivation/verify'
            : '/account/reactivation/request',
          {
            method: 'POST',
            body: JSON.stringify(body)
          }
        );

        if (pending) {
          resetReactivation();
          form.style.display = 'none';
          login.style.display = '';

          setStatus($('#loginStatus'), data.message);

        } else {
          pending = true;
          fields.password.value = '';

          setStatus(status, data.message +
            ' Enter your password again with the verification code.');
        }

      } catch (err) {
        setStatus(status, err.message, true);

      } finally {
        controls.forEach((el, i) => el.disabled = previous[i]);
        busy = false;
        syncReactivation();
      }
    });
  }

  // Daily thought page
  const thoughtText=$('#thoughtText'); let currentThought=null;
  async function loadThoughts(){if(!thoughtText)return;try{const [today,archive]=await Promise.all([api('/thoughts/today'),api('/thoughts')]);currentThought=today.thought;thoughtText.textContent=currentThought.text;$('#thoughtAuthor').textContent='— '+(currentThought.author||'Unknown author');$('#thoughtArchive').innerHTML=archive.thoughts.map(t=>`<article class="community-card"><p class="eyebrow">${new Date(t.publishDate).toLocaleDateString()}</p><h3>“${escapeText(t.text)}”</h3><p>— ${escapeText(t.author||'Unknown author')}</p></article>`).join('')||'<p>No archived thoughts yet.</p>'; }catch(e){setStatus($('#thoughtStatus'),'Thoughts will load when the backend and database are running.',true);}}
  function escapeText(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  loadThoughts();
  $('#saveThought')?.addEventListener('click',async()=>{if(!currentThought)return;try{await api(`/thoughts/${currentThought.id}/favorite`,{method:'POST'});setStatus($('#thoughtStatus'),'Saved to your favourites.');}catch(e){setStatus($('#thoughtStatus'),'Sign in to save this thought.',true);}});
  $('#shareThought')?.addEventListener('click',async()=>{if(!currentThought)return;const share={title:'PROLOGUE · Daily Thought',text:`“${currentThought.text}” — ${currentThought.author||'PROLOGUE'}`,url:location.href};try{if(navigator.share)await navigator.share(share);else{await navigator.clipboard.writeText(share.text+' '+share.url);setStatus($('#thoughtStatus'),'Thought copied to clipboard.');}}catch(e){}});
  // Literary calendar
  const calendar=$('#calendarEvents'); if(calendar){$('#calendarYear').textContent=new Date().getFullYear();api('/calendar').then(d=>{calendar.innerHTML=d.events.map(ev=>`<article class="community-card"><p class="eyebrow">${new Date(ev.eventDate).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'})}</p><h3>${escapeText(ev.title)}</h3><p>${escapeText(ev.description||'')}</p><small>${escapeText(ev.eventType||'Literary date')}</small></article>`).join('')||'<p>No upcoming dates have been added yet.</p>';}).catch(()=>{});}
  // Contact enquiry
  const contact=$('#contactForm');contact?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(contact);try{const d=await api('/contact',{method:'POST',body:JSON.stringify({name:f.get('name'),email:f.get('email'),subject:f.get('subject'),message:f.get('message')})});setStatus($('#contactStatus'),d.message);contact.reset();}catch(err){setStatus($('#contactStatus'),err.message+' (Check that the backend is running.)',true);}});
})();
