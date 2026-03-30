import * as vscode from 'vscode';

// XP thresholds per level (cumulative XP needed to reach that level)
const LEVEL_THRESHOLDS = [0, 100, 250, 500, 900, 1500, 2500, 4000, 6000, 9000, 13000];
// Ball colors per level
const LEVEL_COLORS = [
  '#9e9e9e', // 0 - grey
  '#4caf50', // 1 - green
  '#2196f3', // 2 - blue
  '#9c27b0', // 3 - purple
  '#ff9800', // 4 - orange
  '#f44336', // 5 - red
  '#e91e63', // 6 - pink
  '#00bcd4', // 7 - cyan
  '#ffeb3b', // 8 - yellow
  '#ff5722', // 9 - deep orange
  '#fff',    // 10 - white/max
];

// XP awarded per action type
const XP_PER_KEYSTROKE = 0.1;
const XP_PER_SAVE = 5;
const XP_PER_COMMAND = 3;
const XP_PER_FILE_OPEN = 2;
const XP_PER_FOCUS_SECOND = 0.05;

interface Stats {
  xp: number;
  level: number;
  keystrokes: number;
  saves: number;
  commands: number;
  filesOpened: number;
  focusSeconds: number;
}

class CodeCompanionViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'codeCompanion.view';
  private _view?: vscode.WebviewView;

  constructor(private readonly stats: Stats) {}

  resolveWebviewView(webviewView: vscode.WebviewView) {
    this._view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = getWebviewContent();
    this.pushUpdate();
  }

  pushUpdate() {
    if (this._view) {
      this._view.webview.postMessage({ type: 'update', stats: this.stats });
    }
  }
}

function computeLevel(xp: number): number {
  let level = 0;
  for (let i = LEVEL_THRESHOLDS.length - 1; i >= 0; i--) {
    if (xp >= LEVEL_THRESHOLDS[i]) {
      level = i;
      break;
    }
  }
  return level;
}

function xpForNextLevel(level: number): number {
  return LEVEL_THRESHOLDS[Math.min(level + 1, LEVEL_THRESHOLDS.length - 1)];
}

export function activate(context: vscode.ExtensionContext) {
  const stats: Stats = context.globalState.get('codeCompanionStats') ?? {
    xp: 0, level: 0, keystrokes: 0, saves: 0, commands: 0, filesOpened: 0, focusSeconds: 0,
  };

  const provider = new CodeCompanionViewProvider(stats);

  function addXP(amount: number) {
    stats.xp += amount;
    stats.level = computeLevel(stats.xp);
    context.globalState.update('codeCompanionStats', stats);
    provider.pushUpdate();
  }

  // Track keystrokes
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.contentChanges.length > 0 && e.document.uri.scheme !== 'output') {
        const chars = e.contentChanges.reduce((sum, c) => sum + c.text.length, 0);
        stats.keystrokes += chars;
        addXP(chars * XP_PER_KEYSTROKE);
      }
    })
  );

  // Track saves
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(() => {
      stats.saves++;
      addXP(XP_PER_SAVE);
    })
  );

  // Track file opens
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(doc => {
      if (doc.uri.scheme === 'file') {
        stats.filesOpened++;
        addXP(XP_PER_FILE_OPEN);
      }
    })
  );

  // Track commands executed
  context.subscriptions.push(
    vscode.commands.registerCommand('code-companion.trackCommand', () => {
      stats.commands++;
      addXP(XP_PER_COMMAND);
    })
  );

  // Track focused time (tick every second while window is focused)
  let focusInterval: ReturnType<typeof setInterval> | undefined;

  function startFocusTick() {
    if (!focusInterval) {
      focusInterval = setInterval(() => {
        stats.focusSeconds++;
        addXP(XP_PER_FOCUS_SECOND);
      }, 1000);
    }
  }

  function stopFocusTick() {
    if (focusInterval) {
      clearInterval(focusInterval);
      focusInterval = undefined;
    }
  }

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState(state => {
      if (state.focused) {
        startFocusTick();
      } else {
        stopFocusTick();
      }
    })
  );

  if (vscode.window.state.focused) {
    startFocusTick();
  }

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(CodeCompanionViewProvider.viewType, provider)
  );

  context.subscriptions.push({
    dispose: () => stopFocusTick(),
  });
}

function getWebviewContent(): string {
  const colors = JSON.stringify(LEVEL_COLORS);
  const thresholds = JSON.stringify(LEVEL_THRESHOLDS);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: #1e1e1e;
      color: white;
      font-family: sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      gap: 16px;
      padding: 16px;
    }
    .character {
      width: 90px;
      height: 90px;
      background: #9e9e9e;
      border-radius: 50%;
      animation: bounce 2s infinite;
      transition: background 0.6s ease;
      box-shadow: 0 0 20px rgba(255,255,255,0.15);
    }
    @keyframes bounce {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-10px); }
    }
    .stats { text-align: center; width: 100%; }
    .stats h2 { font-size: 1.1rem; margin-bottom: 4px; }
    .level { font-size: 0.85rem; color: #aaa; margin-bottom: 8px; }
    .xp-bar-bg {
      width: 100%;
      height: 8px;
      background: #333;
      border-radius: 4px;
      overflow: hidden;
      margin-bottom: 12px;
    }
    .xp-bar {
      height: 100%;
      background: #4caf50;
      border-radius: 4px;
      transition: width 0.4s ease, background 0.6s ease;
      width: 0%;
    }
    .counters {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      width: 100%;
      font-size: 0.78rem;
    }
    .counter {
      background: #2a2a2a;
      border-radius: 6px;
      padding: 6px 8px;
      text-align: center;
    }
    .counter .val { font-size: 1rem; font-weight: bold; }
    .counter .lbl { color: #888; font-size: 0.7rem; margin-top: 2px; }
  </style>
</head>
<body>
  <div class="character" id="buddy"></div>
  <div class="stats">
    <h2>DevBuddy</h2>
    <div class="level" id="levelLabel">Level 0</div>
    <div class="xp-bar-bg"><div class="xp-bar" id="xpBar"></div></div>
    <div id="xpLabel" style="font-size:0.75rem;color:#888;margin-bottom:10px;">0 XP</div>
    <div class="counters">
      <div class="counter"><div class="val" id="cKeys">0</div><div class="lbl">Keystrokes</div></div>
      <div class="counter"><div class="val" id="cSaves">0</div><div class="lbl">Saves</div></div>
      <div class="counter"><div class="val" id="cFiles">0</div><div class="lbl">Files Opened</div></div>
      <div class="counter"><div class="val" id="cFocus">0m</div><div class="lbl">Focus Time</div></div>
    </div>
  </div>
  <script>
    const COLORS = ${colors};
    const THRESHOLDS = ${thresholds};

    window.addEventListener('message', e => {
      const { type, stats } = e.data;
      if (type !== 'update') return;

      const { xp, level, keystrokes, saves, filesOpened, focusSeconds } = stats;

      document.getElementById('buddy').style.background = COLORS[Math.min(level, COLORS.length - 1)];
      document.getElementById('xpBar').style.background = COLORS[Math.min(level, COLORS.length - 1)];
      document.getElementById('levelLabel').textContent = 'Level ' + level;
      document.getElementById('xpLabel').textContent = Math.floor(xp) + ' XP';

      const current = THRESHOLDS[Math.min(level, THRESHOLDS.length - 1)];
      const next = THRESHOLDS[Math.min(level + 1, THRESHOLDS.length - 1)];
      const pct = level >= THRESHOLDS.length - 1 ? 100 : Math.min(100, ((xp - current) / (next - current)) * 100);
      document.getElementById('xpBar').style.width = pct + '%';

      document.getElementById('cKeys').textContent = keystrokes.toLocaleString();
      document.getElementById('cSaves').textContent = saves.toLocaleString();
      document.getElementById('cFiles').textContent = filesOpened.toLocaleString();
      document.getElementById('cFocus').textContent = Math.floor(focusSeconds / 60) + 'm';
    });
  </script>
</body>
</html>`;
}

export function deactivate() {}
