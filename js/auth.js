const loginView = document.getElementById('loginView');
const signupView = document.getElementById('signupView');
const authMsg = document.getElementById('authMsg');

function showMessage(text, type){
  authMsg.textContent = text;
  authMsg.className = 'auth-msg ' + type;
}
function clearMessage(){
  authMsg.className = 'auth-msg';
  authMsg.textContent = '';
}

document.getElementById('showSignup').addEventListener('click', ()=>{
  loginView.style.display = 'none';
  signupView.style.display = 'block';
  clearMessage();
});
document.getElementById('showLogin').addEventListener('click', ()=>{
  signupView.style.display = 'none';
  loginView.style.display = 'block';
  clearMessage();
});

// If already logged in, skip straight to the dashboard
(async () => {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session) window.location.href = 'dashboard.html';
})();

// SIGN UP: creates the auth user with username stored in metadata,
// a database trigger (see supabase/schema.sql) copies it into profiles.
document.getElementById('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage();
  const username = document.getElementById('signupUsername').value.trim();
  const email = document.getElementById('signupEmail').value.trim();
  const password = document.getElementById('signupPassword').value;

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    options: { data: { username } }
  });

  if (error) {
    showMessage(error.message, 'error');
    return;
  }

  if (data.session) {
    window.location.href = 'dashboard.html';
  } else {
    showMessage('Account created. Check your email to confirm, then log in.', 'success');
  }
});

// LOG IN: user types a username, we look up its email, then sign in normally.
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage();
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;

  const { data: email, error: lookupError } = await supabaseClient
    .rpc('get_email_by_username', { uname: username });

  if (lookupError || !email) {
    showMessage('No account found for that username.', 'error');
    return;
  }

  const { error: signInError } = await supabaseClient.auth.signInWithPassword({ email, password });

  if (signInError) {
    showMessage(signInError.message, 'error');
    return;
  }

  window.location.href = 'dashboard.html';
});
