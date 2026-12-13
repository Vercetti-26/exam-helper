const analyzeButton = document.querySelector('#analyze');
const subjectsButton = document.querySelector('#subjects');
const answerButton = document.querySelector('#toggle-answer');

analyzeButton.addEventListener('click', () => window.exam.analyze());
subjectsButton.addEventListener('click', () => window.exam.toggleSubjects());
answerButton.addEventListener('click', () => window.exam.toggleAnswer());

function setupSubjects() {
  const form = document.querySelector('#settings');
  const subjectSelect = document.querySelector('#subject');
  const nameInput = document.querySelector('#label');
  const keyInput = document.querySelector('#key');
  const keyScope = document.querySelector('#use-key-for-all');
  const clearButton = document.querySelector('#clear-key');
  const saveButton = form.querySelector('button[type="submit"]');
  const status = document.querySelector('#status');
  const type = document.querySelector('#type');
  let current;
  let saving = false;

  function updateSettingsControls() {
    const subject = current?.subjects[current.selected];
    const locked = saving || Boolean(current?.busy || current?.saving);
    subjectSelect.disabled = locked;
    nameInput.disabled = locked;
    keyInput.disabled = locked;
    saveButton.disabled = locked;
    clearButton.disabled = locked || !subject?.hasKey;
    analyzeButton.disabled = locked;
    keyScope.disabled = locked || !keyInput.value.trim();
    if (!keyInput.value.trim()) keyScope.checked = false;
  }

  async function save(clear = false) {
    if (saving || !current || current.busy || current.saving) return;
    saving = true;
    updateSettingsControls();
    try {
      const index = current.selected;
      await window.exam.save({ index, label: nameInput.value, apiKey: keyInput.value, clear, useForAll: keyScope.checked });
      if (current.selected === index) {
        keyInput.value = '';
      }
    } catch (error) {
      const messages = [
        'Secure key storage is unavailable.',
        'Enter a Gemini API key from Google AI Studio.',
        'Wait for the current analysis to finish before saving.',
      ];
      status.textContent = messages.find(message => error.message.includes(message)) ?? 'Could not save this subject.';
    } finally {
      saving = false;
      updateSettingsControls();
    }
  }

  subjectSelect.addEventListener('change', () => window.exam.select(Number(subjectSelect.value)));
  keyInput.addEventListener('input', updateSettingsControls);
  form.addEventListener('submit', event => { event.preventDefault(); void save(); });
  clearButton.addEventListener('click', () => void save(true));
  document.querySelector('#quit').addEventListener('click', () => window.exam.quit());

  return next => {
    const subject = next.subjects[next.selected];
    if (!current || next.subjects.some((item, i) => item.label !== current.subjects[i].label)) {
      subjectSelect.replaceChildren(...next.subjects.map((item, i) => new Option(item.label, i)));
    }
    if (!current || current.selected !== next.selected || subject.label !== current.subjects[next.selected].label) {
      nameInput.value = subject.label;
      keyInput.value = '';
    }

    current = next;
    subjectSelect.value = next.selected;
    type.textContent = subject.type === 'AUTO' ? 'Auto' : subject.type;
    keyInput.placeholder = subject.hasKey ? 'Key saved · enter a new key to replace' : 'Enter this subject’s key';
    updateSettingsControls();
    answerButton.setAttribute('aria-pressed', String(next.answerVisible));
    const unavailable = next.unavailableShortcuts;
    status.textContent = next.subjectStatus || subject.status || (unavailable.length
      ? `Unavailable shortcuts: ${unavailable.join(', ')}. Use the buttons.`
      : '');
  };
}

function setupAnswer() {
  const result = document.querySelector('#result');
  const answer = document.querySelector('#answer');

  return state => {
    const subject = state.subjects[state.selected];
    subjectsButton.setAttribute('aria-pressed', String(state.subjectsVisible));
    result.setAttribute('aria-label', `Answer for ${subject.label}`);
    const text = subject.status || subject.answer || 'Analyze the screen to get an answer.';
    if (answer.textContent !== text) {
      answer.textContent = text;
      answer.scrollTop = 0;
      answer.scrollLeft = 0;
    }
    const hasAnswer = Boolean(subject.answer) && !subject.status;
    answer.classList.toggle('placeholder', !hasAnswer);
    answer.classList.toggle('code', hasAnswer && (subject.answerType ?? subject.type) === 'DSA');
  };
}

if (!navigator.userAgent.includes('Macintosh')) {
  for (const key of document.querySelectorAll('[data-key]')) key.textContent = `Ctrl+Alt+${key.dataset.key}`;
}

const renderPanel = document.querySelector('#settings') ? setupSubjects() : setupAnswer();
function render(state) {
  analyzeButton.disabled = state.busy || state.saving;
  renderPanel(state);
}
window.exam.onUpdate(render);
window.exam.getState().then(render);
