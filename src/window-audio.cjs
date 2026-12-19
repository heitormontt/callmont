const { execFile } = require('node:child_process');
const { release } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');

const run = promisify(execFile);
const windowHandle = /^window:(\d{1,19}):-?\d+$/;

function supportsWindowAudio() {
  return process.platform === 'win32' && Number(release().split('.')[2]) >= 20348;
}

function sameWindow(first, second) {
  const handle = windowHandle.exec(first)?.[1];
  return Boolean(handle && handle === windowHandle.exec(second)?.[1]);
}

// Chromium opens the WASAPI process-loopback device once Electron has the window's PID.
const findWindowProcess = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class CallmontWindowProcess {
    private delegate bool WindowVisitor(IntPtr window, IntPtr data);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr window, WindowVisitor visitor, IntPtr data);

    public static uint Find(long handle) {
        var window = new IntPtr(handle);
        var name = new StringBuilder(128);
        GetClassName(window, name, name.Capacity);
        if (name.ToString() == "ApplicationFrameWindow") {
            var child = IntPtr.Zero;
            EnumChildWindows(window, (candidate, data) => {
                name.Clear();
                GetClassName(candidate, name, name.Capacity);
                if (name.ToString() != "Windows.UI.Core.CoreWindow") return true;
                child = candidate;
                return false;
            }, IntPtr.Zero);
            if (child == IntPtr.Zero) return 0;
            window = child;
        }
        uint processId;
        return GetWindowThreadProcessId(window, out processId) != 0 ? processId : 0;
    }
}
'@
[CallmontWindowProcess]::Find([long]::Parse($env:CALLMONT_CAPTURE_HWND))
`;

async function windowAudioDevice(source) {
  const handle = windowHandle.exec(source.id)?.[1];
  if (!supportsWindowAudio() || !handle) return undefined;
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const encoded = Buffer.from(findWindowProcess, 'utf16le').toString('base64');
  const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    windowsHide: true, timeout: 7000, maxBuffer: 16 * 1024,
    env: { ...process.env, CALLMONT_CAPTURE_HWND: handle },
  });
  const pid = Number(stdout.trim());
  if (!Number.isInteger(pid) || pid < 1 || pid > 0xffffffff || pid === process.pid) return undefined;
  return { id: `applicationLoopback:${pid}`, name: source.name };
}

module.exports = { sameWindow, supportsWindowAudio, windowAudioDevice };
