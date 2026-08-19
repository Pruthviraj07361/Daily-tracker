// ---------- State ----------
let currentUser = null;
let habits = [];
let subjects = [];       // [{id, name, total_lectures, lectures:[...]}]
let todayStr = new Date().toISOString().slice(0, 10);

let timerMode = 'full';           // 'full' | 'pomodoro'
let timerRunning = false;
let timerIntervalId = null;
let elapsedSinceLoad = 0;         // seconds studied today, loaded from DB
let sessionElapsed = 0;           // seconds accumulated in the current running segment
let lastTickAt = null;

const FULL_GOAL_SECONDS = 8 * 3600;
const POMO_FOCUS_SECONDS = 45 * 60;

// ---------- Boot ----------
(async function init() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session) { window.location.href = 'index.html'; return; }
  currentUser = session.user;

  document.getElementById('todayLabel').textContent =
    new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const hour = new Date().getHours();
  document.getElementById('greeting').textContent =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  await loadProfile();
  await Promise.all([loadHabits(), loadSubjects(), loadTodayStudySeconds(), loadQuote()]);
  await Promise.all([renderWeekChart(), renderHeatmap(), renderSubjectSplit(), computeStreak()]);

  updateTimerDisplay();
})();

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await supabaseClient.auth.signOut();
  window.location.href = 'index.html';
});

// ---------- Profile ----------
async function loadProfile() {
  const { data } = await supabaseClient
    .from('profiles').select('username').eq('id', currentUser.id).single();
  const name = data?.username || currentUser.email;
  document.getElementById('usernameLabel').textContent = name;
  document.getElementById('avatarInitial').textContent = name.charAt(0).toUpperCase();
}

// ---------- Habits ----------
async function loadHabits() {
  const { data: habitRows } = await supabaseClient
    .from('habits').select('*').eq('user_id', currentUser.id).order('created_at');

  const { data: logRows } = await supabaseClient
    .from('habit_logs').select('habit_id, completed')
    .eq('user_id', currentUser.id).eq('log_date', todayStr);

  const logMap = {};
  (logRows || []).forEach(l => logMap[l.habit_id] = l.completed);

  habits = (habitRows || []).map(h => ({ ...h, done: !!logMap[h.id] }));
  renderHabits();
}

function renderHabits() {
  const list = document.getElementById('habitList');
  list.innerHTML = '';
  if (habits.length === 0) {
    list.innerHTML = '<div class="empty-hint">No habits yet — add your first one.</div>';
  }
  habits.forEach(h => {
    const row = document.createElement('div');
    row.className = 'habit-row' + (h.done ? ' done' : '');
    row.innerHTML =
      '<div class="checkbox">' + (h.done ? '<i class="ti ti-check"></i>' : '') + '</div>' +
      '<div class="habit-icon"><i class="ti ' + (h.icon || 'ti-checkbox') + '"></i></div>' +
      '<div class="habit-info"><div class="name">' + escapeHtml(h.name) + '</div>' +
      '<div class="meta">' + escapeHtml(h.time_label || '') + '</div></div>' +
      '<button class="habit-remove" data-id="' + h.id + '"><i class="ti ti-x"></i></button>';

    row.addEventListener('click', (e) => {
      if (e.target.closest('.habit-remove')) return;
      toggleHabit(h.id);
    });
    row.querySelector('.habit-remove').addEventListener('click', () => removeHabit(h.id));
    list.appendChild(row);
  });
  updateStatsRow();
}

document.getElementById('addHabitBtn').addEventListener('click', async () => {
  const name = prompt('Habit name (e.g. Drink 2L water):');
  if (!name) return;
  const timeLabel = prompt('When / how long? (e.g. 2 hours, Morning):') || '';
  const { data, error } = await supabaseClient
    .from('habits').insert({ user_id: currentUser.id, name, time_label: timeLabel }).select().single();
  if (!error) { habits.push({ ...data, done: false }); renderHabits(); }
});

async function toggleHabit(habitId) {
  const habit = habits.find(h => h.id === habitId);
  habit.done = !habit.done;
  renderHabits();
  await supabaseClient.from('habit_logs').upsert(
    { habit_id: habitId, user_id: currentUser.id, log_date: todayStr, completed: habit.done },
    { onConflict: 'habit_id,log_date' }
  );
  computeStreak();
}

async function removeHabit(habitId) {
  if (!confirm('Remove this habit?')) return;
  await supabaseClient.from('habits').delete().eq('id', habitId);
  habits = habits.filter(h => h.id !== habitId);
  renderHabits();
}

// ---------- Quote of the day ----------
async function loadQuote() {
  const { data } = await supabaseClient
    .from('quotes').select('text').eq('user_id', currentUser.id).eq('quote_date', todayStr).single();
  if (data?.text) document.getElementById('quoteText').textContent = data.text;
}

const quoteText = document.getElementById('quoteText');
const quoteSaveBtn = document.getElementById('quoteSaveBtn');
quoteSaveBtn.addEventListener('click', async () => {
  if (quoteSaveBtn.classList.contains('editing')) {
    quoteSaveBtn.classList.remove('editing');
    quoteSaveBtn.innerHTML = '<i class="ti ti-pencil"></i>Tap to edit';
    quoteText.blur();
    await supabaseClient.from('quotes').upsert(
      { user_id: currentUser.id, quote_date: todayStr, text: quoteText.textContent.trim() },
      { onConflict: 'user_id,quote_date' }
    );
  } else {
    quoteSaveBtn.classList.add('editing');
    quoteSaveBtn.innerHTML = '<i class="ti ti-check"></i>Save';
    quoteText.focus();
  }
});

// ---------- Study timer ----------
async function loadTodayStudySeconds() {
  const { data } = await supabaseClient
    .from('study_sessions').select('duration_seconds')
    .eq('user_id', currentUser.id).eq('session_date', todayStr);
  elapsedSinceLoad = (data || []).reduce((sum, r) => sum + r.duration_seconds, 0);
}

document.getElementById('modeToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('.mode-btn');
  if (!btn) return;
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  timerMode = btn.dataset.mode;
  document.getElementById('pomoPanel').classList.toggle('visible', timerMode === 'pomodoro');
  document.getElementById('timerSub').textContent =
    timerMode === 'pomodoro' ? 'Pomodoro focus block' : 'Focused study session for today';
  updateTimerDisplay();
});

document.getElementById('timerStartBtn').addEventListener('click', () => {
  if (timerRunning) return;
  timerRunning = true;
  lastTickAt = Date.now();
  timerIntervalId = setInterval(tick, 1000);
});
document.getElementById('timerPauseBtn').addEventListener('click', () => stopTimer(true));
document.getElementById('timerResetBtn').addEventListener('click', () => stopTimer(false));

function tick() {
  const now = Date.now();
  sessionElapsed += Math.round((now - lastTickAt) / 1000);
  lastTickAt = now;
  updateTimerDisplay();

  if (timerMode === 'pomodoro' && sessionElapsed >= POMO_FOCUS_SECONDS) {
    stopTimer(true);
    alert('Focus block done! Take your 10 minute break.');
  }
}

async function stopTimer(save) {
  if (timerIntervalId) clearInterval(timerIntervalId);
  timerRunning = false;
  if (save && sessionElapsed > 0) {
    const subjectId = document.getElementById('timerSubjectSelect').value || null;
    await supabaseClient.from('study_sessions').insert({
      user_id: currentUser.id,
      subject_id: subjectId,
      session_date: todayStr,
      duration_seconds: sessionElapsed,
      mode: timerMode
    });
    elapsedSinceLoad += sessionElapsed;
    renderWeekChart();
    renderSubjectSplit();
    renderHeatmap();
  }
  sessionElapsed = 0;
  updateTimerDisplay();
}

function updateTimerDisplay() {
  const totalToday = elapsedSinceLoad + sessionElapsed;

  if (timerMode === 'full') {
    document.getElementById('ringTime').textContent = fmtHMS(totalToday);
    document.getElementById('ringOf').textContent = 'of 8:00:00';
    const pct = Math.min(totalToday / FULL_GOAL_SECONDS, 1);
    setRing(pct);
    const gap = Math.max(FULL_GOAL_SECONDS - totalToday, 0);
    document.getElementById('gapLabel').textContent = fmtHM(gap) + ' left';
  } else {
    document.getElementById('ringTime').textContent = fmtMS(sessionElapsed);
    document.getElementById('ringOf').textContent = 'of 45:00';
    setRing(Math.min(sessionElapsed / POMO_FOCUS_SECONDS, 1));
    document.getElementById('gapLabel').textContent = fmtMS(Math.max(POMO_FOCUS_SECONDS - sessionElapsed, 0)) + ' left in block';
  }

  document.getElementById('doneLabel').textContent = fmtHM(totalToday);
  document.getElementById('studiedToday').textContent = fmtHM(totalToday);
}

function setRing(pct) {
  const circumference = 408.4;
  document.getElementById('ringProgress').setAttribute('stroke-dashoffset', circumference * (1 - pct));
}

// ---------- Subjects & lectures ----------
async function loadSubjects() {
  const { data: subjRows } = await supabaseClient
    .from('subjects').select('*').eq('user_id', currentUser.id).order('created_at');
  const { data: lecRows } = await supabaseClient
    .from('lectures').select('*').eq('user_id', currentUser.id).order('lecture_number');

  subjects = (subjRows || []).map(s => ({
    ...s,
    lectures: (lecRows || []).filter(l => l.subject_id === s.id)
  }));

  populateSubjectSelect();
  renderSubjectBlocks();
}

function populateSubjectSelect() {
  const sel = document.getElementById('timerSubjectSelect');
  const current = sel.value;
  sel.innerHTML = '<option value="">General (no subject)</option>';
  subjects.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.id; opt.textContent = s.name;
    sel.appendChild(opt);
  });
  sel.value = current;
}

function renderSubjectBlocks() {
  const wrap = document.getElementById('subjectBlocks');
  wrap.innerHTML = '';
  if (subjects.length === 0) {
    wrap.innerHTML = '<div class="empty-hint">No subjects yet — add one above.</div>';
  }
  subjects.forEach(s => {
    const doneCount = s.lectures.filter(l => l.completed).length;
    const pct = s.total_lectures ? Math.round((doneCount / s.total_lectures) * 100) : 0;

    const block = document.createElement('div');
    block.className = 'subject-block';
    block.innerHTML =
      '<div class="subject-head"><div class="name">' + escapeHtml(s.name) + '</div>' +
      '<div class="progress-text">' + doneCount + ' of ' + s.total_lectures + ' done</div></div>' +
      '<div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%;"></div></div>' +
      '<div class="lecture-grid"></div>';

    const grid = block.querySelector('.lecture-grid');
    s.lectures.forEach(lec => {
      const chip = document.createElement('div');
      chip.className = 'lec-chip' + (lec.completed ? ' done' : '');
      chip.innerHTML = '<div class="dot">' + (lec.completed ? '<i class="ti ti-check"></i>' : '') +
        '</div><span>Lec ' + lec.lecture_number + '</span>';
      chip.addEventListener('click', () => toggleLecture(lec, block));
      grid.appendChild(chip);
    });

    wrap.appendChild(block);
  });
  updateStatsRow();
}

async function toggleLecture(lec, blockEl) {
  lec.completed = !lec.completed;
  renderSubjectBlocks();
  await supabaseClient.from('lectures').update({ completed: lec.completed }).eq('id', lec.id);
}

document.getElementById('generateBtn').addEventListener('click', async () => {
  const nameInput = document.getElementById('newSubjectName');
  const countInput = document.getElementById('newSubjectCount');
  const name = nameInput.value.trim();
  const count = parseInt(countInput.value, 10);
  if (!name || !count || count < 1) return;

  const { data: subject, error } = await supabaseClient
    .from('subjects').insert({ user_id: currentUser.id, name, total_lectures: count }).select().single();
  if (error) return;

  const lectureRows = Array.from({ length: count }, (_, i) => ({
    subject_id: subject.id, user_id: currentUser.id, lecture_number: i + 1, completed: false
  }));
  const { data: lectures } = await supabaseClient.from('lectures').insert(lectureRows).select();

  subjects.push({ ...subject, lectures: lectures || [] });
  populateSubjectSelect();
  renderSubjectBlocks();
  nameInput.value = ''; countInput.value = '';
});

// ---------- Stats row ----------
function updateStatsRow() {
  document.getElementById('habitsDone').textContent = habits.filter(h => h.done).length;
  document.getElementById('habitsTotal').textContent = habits.length;

  const lecDone = subjects.reduce((s, sub) => s + sub.lectures.filter(l => l.completed).length, 0);
  const lecTotal = subjects.reduce((s, sub) => s + sub.total_lectures, 0);
  document.getElementById('lecturesDone').textContent = lecDone;
  document.getElementById('lecturesTotal').textContent = lecTotal;
}

// ---------- Study history chart ----------
async function renderWeekChart() {
  const since = new Date();
  since.setDate(since.getDate() - 6);
  const sinceStr = since.toISOString().slice(0, 10);

  const { data } = await supabaseClient
    .from('study_sessions').select('session_date, duration_seconds')
    .eq('user_id', currentUser.id).gte('session_date', sinceStr);

  const byDate = {};
  (data || []).forEach(r => byDate[r.session_date] = (byDate[r.session_date] || 0) + r.duration_seconds);

  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push({
      label: i === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' }),
      seconds: byDate[key] || 0,
      isToday: i === 0
    });
  }

  const chart = document.getElementById('weekChart');
  chart.innerHTML = '';
  const maxSec = Math.max(...days.map(d => d.seconds), FULL_GOAL_SECONDS);
  days.forEach(d => {
    const pct = Math.round((d.seconds / maxSec) * 100);
    const col = document.createElement('div');
    col.className = 'bar-col';
    col.innerHTML =
      '<span class="bar-hrs">' + (d.seconds / 3600).toFixed(1) + 'h</span>' +
      '<div class="bar-track"><div class="bar-fill' + (d.isToday ? ' today' : '') +
      '" style="height:' + pct + '%;"></div></div>' +
      '<span class="bar-day">' + d.label + '</span>';
    chart.appendChild(col);
  });

  const yesterdaySec = days[5].seconds;
  const weekSec = days.reduce((s, d) => s + d.seconds, 0);
  document.getElementById('yesterdayHrs').textContent = fmtHM(yesterdaySec);
  document.getElementById('weekHrs').textContent = fmtHM(weekSec);
  document.getElementById('avgHrs').textContent = fmtHM(Math.round(weekSec / 7));
}

// ---------- Subject time split (today) ----------
async function renderSubjectSplit() {
  const { data } = await supabaseClient
    .from('study_sessions').select('subject_id, duration_seconds')
    .eq('user_id', currentUser.id).eq('session_date', todayStr);

  const bySubject = {};
  (data || []).forEach(r => {
    const key = r.subject_id || 'general';
    bySubject[key] = (bySubject[key] || 0) + r.duration_seconds;
  });

  const colors = ['#2F6FED', '#22A06B', '#F5A623', '#B15CDE', '#E14B4B'];
  const rows = Object.keys(bySubject).map((key, i) => ({
    name: key === 'general' ? 'General' : (subjects.find(s => s.id === key)?.name || 'Unknown'),
    seconds: bySubject[key],
    color: colors[i % colors.length]
  }));

  const list = document.getElementById('splitList');
  list.innerHTML = '';
  if (rows.length === 0) {
    list.innerHTML = '<div class="empty-hint">No study time logged yet today.</div>';
    return;
  }
  const maxSec = Math.max(...rows.map(r => r.seconds));
  rows.forEach(r => {
    const pct = Math.round((r.seconds / maxSec) * 100);
    const row = document.createElement('div');
    row.className = 'split-row';
    row.innerHTML =
      '<div class="split-top"><span class="subj">' + escapeHtml(r.name) + '</span>' +
      '<span class="hrs">' + fmtHM(r.seconds) + '</span></div>' +
      '<div class="split-track"><div class="split-fill" style="width:' + pct + '%; background:' + r.color + ';"></div></div>';
    list.appendChild(row);
  });
}

// ---------- Consistency heatmap ----------
async function renderHeatmap() {
  const since = new Date();
  since.setDate(since.getDate() - 69);
  const sinceStr = since.toISOString().slice(0, 10);

  const { data } = await supabaseClient
    .from('study_sessions').select('session_date, duration_seconds')
    .eq('user_id', currentUser.id).gte('session_date', sinceStr);

  const byDate = {};
  (data || []).forEach(r => byDate[r.session_date] = (byDate[r.session_date] || 0) + r.duration_seconds);

  const heatmap = document.getElementById('heatmap');
  heatmap.innerHTML = '';
  for (let col = 9; col >= 0; col--) {
    const colEl = document.createElement('div');
    colEl.className = 'heat-col';
    for (let row = 6; row >= 0; row--) {
      const d = new Date();
      d.setDate(d.getDate() - (col * 7 + row));
      const key = d.toISOString().slice(0, 10);
      const seconds = byDate[key] || 0;
      const level = seconds === 0 ? 0 : seconds < 3600 ? 1 : seconds < 3 * 3600 ? 2 : seconds < 6 * 3600 ? 3 : 4;
      const cell = document.createElement('div');
      cell.className = 'heat-cell';
      cell.title = key + ': ' + fmtHM(seconds);
      if (level > 0) cell.setAttribute('data-level', level);
      colEl.appendChild(cell);
    }
    heatmap.appendChild(colEl);
  }
}

// ---------- Streak ----------
async function computeStreak() {
  const since = new Date();
  since.setDate(since.getDate() - 120);
  const { data } = await supabaseClient
    .from('study_sessions').select('session_date, duration_seconds')
    .eq('user_id', currentUser.id).gte('session_date', since.toISOString().slice(0, 10));

  const byDate = {};
  (data || []).forEach(r => byDate[r.session_date] = (byDate[r.session_date] || 0) + r.duration_seconds);

  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    if ((byDate[key] || 0) > 0) streak++;
    else if (key !== todayStr) break;
    else continue; // today has no study yet — don't break the streak on it
  }
  document.getElementById('streakLabel').textContent = streak + ' day streak';
}

// ---------- Formatting helpers ----------
function fmtHMS(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function fmtMS(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function fmtHM(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.round((totalSeconds % 3600) / 60);
  return h + 'h ' + m + 'm';
}
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
