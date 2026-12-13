const { app, BrowserWindow, Menu, desktopCapturer, globalShortcut, ipcMain, screen, safeStorage, systemPreferences } = require('electron');
const fs = require('node:fs/promises');
const { existsSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { requestAnswer } = require('./answer.cjs');

app.setName('Exam Assistant');
const profileDirectory = path.join(app.getPath('appData'), 'Natively Exam Assistant');
mkdirSync(profileDirectory, { recursive: true, mode: 0o700 });
app.setPath('userData', profileDirectory);

const answerWindowWidth = 640;
const answerWindowHeight = 440;
const dsaWindowHeight = 340;

const subjects = [
  { topic: 'Python', type: 'MCQ', profileIndex: 0 },
  { topic: 'Power BI', type: 'MCQ', profileIndex: 1 },
  { topic: 'OS', type: 'MCQ', profileIndex: 2 },
  { topic: 'DSA', type: 'DSA', profileIndex: 4 },
  { topic: 'Spring Boot Java', type: 'MCQ', profileIndex: 3 },
  { topic: 'All', type: 'AUTO', profileIndex: 5 },
].map(subject => ({
  ...subject,
  label: subject.topic,
  key: '',
  geminiKey: '',
  answer: '',
  answerType: null,
  status: '',
}));

let subjectsWindow;
let answerWindow;
let quitting = false;
let selected = 0;
let analyzing = null;
let capturing = false;
let showAnswerAfterCapture = false;
let hiddenForSharing = null;
let subjectStatus = '';
let profilePath;
let profileSave = Promise.resolve();
let pendingProfileSaves = 0;
const unavailableShortcuts = [];

function state() {
  return {
    selected,
    subjectsVisible: subjectsWindow.isVisible(),
    answerVisible: answerWindow.isVisible(),
    busy: analyzing !== null,
    saving: pendingProfileSaves > 0,
    subjectStatus,
    unavailableShortcuts,
    subjects: subjects.map(({ label, type, geminiKey, answer, answerType, status }) => ({
      label, type, hasKey: Boolean(geminiKey), answer, answerType, status,
    })),
  };
}

function update() {
  if (quitting) return;
  const snapshot = state();
  subjectsWindow.webContents.send('exam:update', snapshot);
  answerWindow.webContents.send('exam:update', snapshot);
}

async function loadProfiles() {
  try {
    const saved = JSON.parse(await fs.readFile(profilePath, 'utf8'));
    if (!Array.isArray(saved)) throw new Error('Invalid subject profile.');
    for (const subject of subjects) {
      const profile = saved[subject.profileIndex];
      if (!profile) continue;
      if (typeof profile.label === 'string' && profile.label.trim() && profile.label !== `Subject ${subject.profileIndex + 1}`) {
        subject.label = profile.label;
      }
      subject.key = typeof profile.key === 'string' ? profile.key : '';
      subject.geminiKey = typeof profile.geminiKey === 'string' ? profile.geminiKey : '';
    }
    const all = subjects.at(-1);
    const sharedKey = subjects[0].geminiKey;
    if (!saved[all.profileIndex] && sharedKey && subjects.slice(0, -1).every(subject => subject.geminiKey === sharedKey)) {
      all.geminiKey = sharedKey;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') subjectStatus = 'Saved subjects could not be loaded.';
  }
}

function saveProfile({ index, label, apiKey, clear, useForAll }) {
  if (analyzing !== null) throw new Error('Wait for the current analysis to finish before saving.');
  pendingProfileSaves++;
  update();
  // Serialize writes so simultaneous edits cannot overwrite each other.
  const operation = profileSave.then(async () => {
    const subject = subjects[index];
    if (!Number.isInteger(index) || !subject || typeof label !== 'string' || typeof apiKey !== 'string') {
      throw new Error('Invalid subject settings.');
    }
    let geminiKey = clear ? '' : subject.geminiKey;
    const replacement = clear ? '' : apiKey.trim();
    if (replacement) {
      if (replacement.startsWith('sk-')) throw new Error('Enter a Gemini API key from Google AI Studio.');
      if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
        throw new Error('Secure key storage is unavailable.');
      }
      geminiKey = safeStorage.encryptString(replacement).toString('base64');
    }
    const applyToAll = useForAll === true && Boolean(replacement);
    const saved = [];
    for (const item of subjects) {
      // Keep each subject's original on-disk slot, including DSA at index 4.
      saved[item.profileIndex] = {
        label: item === subject ? label.trim().slice(0, 32) || item.label : item.label,
        geminiKey: item === subject || applyToAll ? geminiKey : item.geminiKey,
        ...(item.key && { key: item.key }),
      };
    }
    const temporaryPath = `${profilePath}.tmp`;
    await fs.writeFile(temporaryPath, JSON.stringify(saved), { mode: 0o600 });
    await fs.rename(temporaryPath, profilePath);
    for (const item of subjects) {
      if (item !== subject && !applyToAll) continue;
      Object.assign(item, saved[item.profileIndex]);
      if (subjects[analyzing] !== item) item.status = '';
    }
    subjectStatus = applyToAll ? 'Gemini key saved for all subjects.' : 'Subject saved.';
  }).finally(() => {
    pendingProfileSaves--;
    update();
  });
  profileSave = operation.catch(() => {});
  return operation;
}

function fitAnswerToDisplay(area) {
  const bounds = answerWindow.getBounds();
  const width = Math.min(answerWindowWidth, area.width);
  const { answerType, type } = subjects[selected];
  const height = Math.min((answerType ?? type) === 'DSA' ? dsaWindowHeight : answerWindowHeight, area.height);
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width));
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height));
  if (bounds.x !== x || bounds.y !== y || bounds.width !== width || bounds.height !== height) {
    answerWindow.setBounds({ x, y, width, height });
  }
}

function showPreview(preview, focus = false) {
  if (hiddenForSharing) return;
  const bounds = preview.getBounds();
  const previousDisplay = screen.getDisplayMatching(bounds);
  const activeDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (activeDisplay.id !== previousDisplay.id) {
    const from = previousDisplay.workArea;
    const to = activeDisplay.workArea;
    const x = to.x + Math.max(0, Math.min(bounds.x - from.x, to.width - bounds.width));
    const y = to.y + Math.max(0, Math.min(bounds.y - from.y, to.height - bounds.height));
    preview.setPosition(x, y);
  }
  if (preview === answerWindow) fitAnswerToDisplay(activeDisplay.workArea);
  if (focus) preview.show();
  else preview.showInactive();
}

function toggleAnswer() {
  if (hiddenForSharing) return;
  if (capturing) {
    showAnswerAfterCapture = !showAnswerAfterCapture;
    return;
  }
  if (answerWindow.isVisible()) answerWindow.hide();
  else showPreview(answerWindow);
  update();
}

function finishCapture() {
  capturing = false;
  if (!showAnswerAfterCapture) return;
  showAnswerAfterCapture = false;
  if (!quitting) showPreview(answerWindow);
}

function toggleSubjects() {
  if (capturing) return;
  if (subjectsWindow.isVisible()) subjectsWindow.hide();
  else showPreview(subjectsWindow, true);
  update();
}

function updateSharingMenu() {
  if (!app.dock) return;
  app.dock.setMenu(Menu.buildFromTemplate([{
    label: hiddenForSharing ? 'Restore app windows' : 'Hide app windows for sharing',
    click: toggleSharingPause,
  }]));
}

function toggleSharingPause() {
  if (hiddenForSharing) {
    if (capturing) return;
    const previousWindows = hiddenForSharing;
    hiddenForSharing = null;
    for (const preview of previousWindows.length ? previousWindows : [subjectsWindow]) {
      showPreview(preview, preview === subjectsWindow);
    }
  } else {
    hiddenForSharing = [subjectsWindow, answerWindow].filter(preview => preview.isVisible());
    subjectsWindow.hide();
    answerWindow.hide();
  }
  updateSharingMenu();
  update();
}

async function captureScreen(display) {
  const permissionMessage = 'Allow Screen & System Audio Recording for the app launching Electron in macOS System Settings, then relaunch it.';
  const hasMacPermission = () => systemPreferences.getMediaAccessStatus('screen') === 'granted';
  const isMac = process.platform === 'darwin';
  const { width, height } = display.size;
  const scale = Math.min(display.scaleFactor, 2880 / width, 1800 / height);
  const timeout = new AbortController();
  let sources;
  try {
    // The capture attempt lets macOS present its first-use permission prompt.
    sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) },
      }),
      delay(8000, undefined, { signal: timeout.signal }).then(() => {
        throw new Error('Screen capture timed out.');
      }),
    ]);
  } catch (error) {
    const message = isMac && !hasMacPermission()
      ? permissionMessage : 'Screen capture failed. Check that the display is active and try again.';
    throw new Error(message, { cause: error });
  } finally {
    timeout.abort();
  }

  if (isMac && !hasMacPermission()) throw new Error(permissionMessage);
  const source = sources.find(item => item.display_id === String(display.id))
    ?? (sources.length === 1 ? sources[0] : undefined);
  if (!source || source.thumbnail.isEmpty()) {
    throw new Error('The display under the pointer could not be captured. Move the pointer onto the question’s display and try again.');
  }

  const png = source.thumbnail.toPNG();
  if (png.length > 2_500_000) {
    const jpeg = source.thumbnail.toJPEG(92);
    if (jpeg.length && jpeg.length < png.length) return { mimeType: 'image/jpeg', data: jpeg.toString('base64') };
    if (png.length > 14_000_000) throw new Error('The captured image is too large. Zoom in on the question or try a smaller display.');
  }
  return { mimeType: 'image/png', data: png.toString('base64') };
}

async function analyzeScreen() {
  if (analyzing !== null || pendingProfileSaves > 0 || hiddenForSharing) return;
  const index = selected;
  const subject = subjects[index];
  if (!subject.geminiKey) {
    subject.status = 'Add a Gemini API key for this subject.';
    subjectStatus = subject.status;
    update();
    return;
  }

  analyzing = index;
  capturing = true;
  subjectStatus = '';
  subject.status = 'Reading screen…';
  subject.answer = '';
  subject.answerType = null;
  update();
  try {
    let apiKey;
    try {
      apiKey = safeStorage.decryptString(Buffer.from(subject.geminiKey, 'base64'));
    } catch (error) {
      throw new Error('Could not unlock the saved Gemini key. Unlock your keychain or re-enter and save the key.', { cause: error });
    }
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (subjectsWindow.isVisible() || answerWindow.isVisible()) {
      subjectsWindow.hide();
      answerWindow.hide();
      // Let the compositor remove the panels before taking the thumbnail.
      await delay(150);
    }

    const image = await captureScreen(display);
    finishCapture();
    if (quitting || hiddenForSharing) {
      subject.status = '';
      return;
    }
    subject.status = 'Analyzing…';
    update();
    const result = await requestAnswer(apiKey, subject, image, {
      onFallback(message) {
        subject.status = message;
        update();
      },
    });
    if (quitting) return;
    subject.status = '';
    if (result.type === 'UNCLEAR' || result.answer.trim() === 'Question unclear') {
      subject.status = 'Question unclear. Zoom in and make the full question and choices visible, then try again.';
    } else {
      subject.answer = result.answer;
      subject.answerType = result.type;
      if (answerWindow.isVisible()) fitAnswerToDisplay(screen.getDisplayMatching(answerWindow.getBounds()).workArea);
    }
  } catch (error) {
    if (quitting) return;
    subject.status = error.message;
  } finally {
    finishCapture();
    analyzing = null;
    update();
  }
}

function registerShortcuts() {
  const actions = [
    ['S', toggleAnswer],
    ['A', analyzeScreen],
    ['H', toggleSharingPause],
    ['O', toggleSubjects],
    ['Q', () => app.quit()],
  ];
  for (const [key, action] of actions) {
    if (!globalShortcut.register(`CommandOrControl+Alt+${key}`, action)) unavailableShortcuts.push(key);
  }
}

function createPreviewWindow({ width, height, x, y, isAnswer = false }) {
  const isMac = process.platform === 'darwin';
  const preview = new BrowserWindow({
    width,
    height,
    x,
    y,
    useContentSize: true,
    show: false,
    resizable: false,
    maximizable: false,
    title: 'Exam Assistant',
    frame: false,
    ...(isMac && { type: 'panel' }),
    backgroundColor: '#00000000',
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true },
  });
  if (isMac || process.platform === 'win32') preview.setContentProtection(true);
  if (isMac) {
    if (isAnswer) preview.setAlwaysOnTop(true, 'modal-panel');
    preview.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }
  preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  preview.webContents.on('will-navigate', event => event.preventDefault());
  preview.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    preview.hide();
    update();
  });
  return preview;
}

app.whenReady().then(async () => {
  const dockIcon = path.join(__dirname, 'chrome-icon.png');
  if (app.dock && existsSync(dockIcon)) app.dock.setIcon(dockIcon);
  profilePath = path.join(app.getPath('userData'), 'subjects.json');
  await loadProfiles();

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const subjectsWidth = Math.min(396, area.width);
  const answerWidth = Math.min(answerWindowWidth, area.width);
  const gap = 24;
  const pairWidth = subjectsWidth + gap + answerWidth;
  const sideBySide = pairWidth <= area.width;
  const subjectsX = area.x + Math.floor((area.width - (sideBySide ? pairWidth : subjectsWidth)) / 2);
  const answerX = sideBySide ? subjectsX + subjectsWidth + gap : area.x + Math.floor((area.width - answerWidth) / 2);
  const y = area.y + Math.max(0, Math.floor((area.height - 460) / 3));
  subjectsWindow = createPreviewWindow({ width: subjectsWidth, height: 460, x: subjectsX, y });
  answerWindow = createPreviewWindow({
    width: answerWidth, height: Math.min(answerWindowHeight, area.y + area.height - y), x: answerX, y, isAnswer: true,
  });
  subjectsWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  ipcMain.handle('exam:state', state);
  ipcMain.handle('exam:select', (_event, index) => {
    if (analyzing !== null || pendingProfileSaves > 0 || !Number.isInteger(index) || !subjects[index]) return;
    selected = index;
    subjectStatus = '';
    if (answerWindow.isVisible()) fitAnswerToDisplay(screen.getDisplayMatching(answerWindow.getBounds()).workArea);
    update();
  });
  ipcMain.handle('exam:save', (_event, profile) => saveProfile(profile));
  ipcMain.handle('exam:toggle-answer', toggleAnswer);
  ipcMain.handle('exam:analyze', analyzeScreen);
  ipcMain.handle('exam:subjects', toggleSubjects);
  ipcMain.handle('exam:quit', () => app.quit());
  registerShortcuts();
  await Promise.all([
    subjectsWindow.loadFile(path.join(__dirname, 'index.html')),
    answerWindow.loadFile(path.join(__dirname, 'result.html')),
  ]);
  updateSharingMenu();
  showPreview(subjectsWindow, true);
  update();
});

app.on('activate', () => {
  if (!capturing && subjectsWindow && answerWindow && !subjectsWindow.isVisible() && !answerWindow.isVisible()) {
    showPreview(subjectsWindow, true);
    update();
  }
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());
