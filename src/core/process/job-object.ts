import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface WindowsJobObject {
  assign(child: ChildProcess): void;
  close(): void;
}

const HELPER_CS = `
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.IO;
using System.Threading;

class JobObjectHelper {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
  static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

  [DllImport("kernel32.dll")]
  static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr hObject);

  [StructLayout(LayoutKind.Sequential)]
  struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
    public long PerProcessUserTimeLimit;
    public long PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize;
    public UIntPtr MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass;
    public uint SchedulingClass;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct IO_COUNTERS {
    public ulong ReadOperationCount;
    public ulong WriteOperationCount;
    public ulong OtherOperationCount;
    public ulong ReadTransferCount;
    public ulong WriteTransferCount;
    public ulong OtherTransferCount;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
    public IO_COUNTERS IoInfo;
    public UIntPtr ProcessMemoryLimit;
    public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed;
    public UIntPtr PeakJobMemoryUsed;
  }

  const int JobObjectExtendedLimitInformation = 9;
  const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;
  const uint PROCESS_SET_QUOTA = 0x0100;
  const uint PROCESS_TERMINATE = 0x0001;

  static string logPath = null;

  static void Log(string message) {
    try {
      if (!string.IsNullOrEmpty(logPath)) {
        var info = new FileInfo(logPath);
        if (info.Exists && info.Length > 1024 * 1024) File.Delete(logPath);
        File.AppendAllText(logPath, DateTime.UtcNow.ToString("o") + " " + message + "\\n");
      }
    } catch { }
  }

  static int Main(string[] args) {
    int parentPid = args.Length > 0 ? int.Parse(args[0]) : -1;
    logPath = args.Length > 1 ? args[1] : null;
    Log("helper start, parent=" + parentPid);
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) {
      Console.Error.WriteLine("CreateJobObject failed");
      Log("CreateJobObject failed");
      return 2;
    }
    var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
    IntPtr ptr = Marshal.AllocHGlobal(length);
    try {
      Marshal.StructureToPtr(info, ptr, false);
      if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ptr, (uint)length)) {
        Console.Error.WriteLine("SetInformationJobObject failed");
        Log("SetInformationJobObject failed");
        return 3;
      }
    } finally {
      Marshal.FreeHGlobal(ptr);
    }

    Console.Out.WriteLine("ready");
    Console.Out.Flush();
    Log("job object ready");

    if (parentPid > 0) {
      var watcher = new Thread(() => {
        Log("parent watcher started");
        try {
          var parent = Process.GetProcessById(parentPid);
          parent.WaitForExit();
          Log("parent exited");
        } catch (Exception ex) {
          Log("parent watcher error: " + ex.Message);
        }
        Environment.Exit(0);
      });
      watcher.IsBackground = true;
      watcher.Start();
    }

    string line;
    while ((line = Console.In.ReadLine()) != null) {
      line = line.Trim();
      if (line.Length == 0) continue;
      if (line == "exit") {
        Log("exit requested");
        break;
      }
      int pid;
      if (!int.TryParse(line, out pid)) continue;
      IntPtr proc = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid);
      if (proc == IntPtr.Zero) {
        Log("assign failed to open pid " + pid);
        Console.Out.WriteLine("err " + pid);
        Console.Out.Flush();
        continue;
      }
      bool ok = AssignProcessToJobObject(job, proc);
      CloseHandle(proc);
      Log("assign " + (ok ? "ok" : "err") + " pid " + pid);
      Console.Out.WriteLine((ok ? "ok " : "err ") + pid);
      Console.Out.Flush();
    }
    Log("stdin closed; exiting");
    return 0;
  }
}
`;

const CSC_CANDIDATES = [
  'C:\\\\Windows\\\\Microsoft.NET\\\\Framework64\\\\v4.0.30319\\\\csc.exe',
  'C:\\\\Windows\\\\Microsoft.NET\\\\Framework\\\\v4.0.30319\\\\csc.exe',
  'C:\\\\Windows\\\\Microsoft.NET\\\\Framework64\\\\v3.5\\\\csc.exe',
  'C:\\\\Windows\\\\Microsoft.NET\\\\Framework\\\\v3.5\\\\csc.exe',
];

function findCsc(): string | null {
  for (const candidate of CSC_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export async function createWindowsJobObject(options: {
  cacheDir: string;
  parentPid?: number;
  log?: (message: string) => void;
}): Promise<WindowsJobObject | null> {
  if (process.platform !== 'win32') return null;
  const csc = findCsc();
  if (!csc) {
    options.log?.('Job Object unavailable: csc.exe not found.');
    return null;
  }

  const dir = path.join(options.cacheDir, 'job-object');
  await fs.promises.mkdir(dir, { recursive: true });
  const src = path.join(dir, 'JobObjectHelper.cs');
  const exe = path.join(dir, 'JobObjectHelper.exe');
  const versionFile = path.join(dir, 'JobObjectHelper.sha');
  const helperLog = path.join(dir, 'helper.log');
  const hash = createHash('sha256').update(HELPER_CS).digest('hex');

  try {
    await fs.promises.writeFile(src, HELPER_CS, 'utf8');
    const current = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : '';
    if (!fs.existsSync(exe) || current !== hash) {
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(csc, ['/nologo', '/target:exe', `/out:${exe}`, src], {
          windowsHide: true,
          stdio: 'ignore',
        });
        proc.once('error', reject);
        proc.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`csc exited ${code}`))));
      });
      await fs.promises.writeFile(versionFile, hash, 'utf8');
    }
  } catch (error) {
    options.log?.(`Job Object helper compile failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }

  const helper = spawn(exe, [String(options.parentPid ?? process.pid), helperLog], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const ready = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), 5000);
    helper.stdout?.once('data', (chunk: Buffer | string) => {
      clearTimeout(timer);
      finish(String(chunk).includes('ready'));
    });
    helper.once('error', () => {
      clearTimeout(timer);
      finish(false);
    });
    helper.once('exit', () => {
      clearTimeout(timer);
      finish(false);
    });
  });

  if (!ready) {
    try {
      helper.kill();
    } catch {
      /* ignore */
    }
    options.log?.('Job Object helper did not become ready.');
    return null;
  }

  options.log?.(`Job Object helper ready (pid ${helper.pid ?? '?'})`);
  helper.stdout?.on('data', (chunk: Buffer | string) => {
    const text = String(chunk).trim();
    if (text && text !== 'ready') options.log?.(`Job Object: ${text}`);
  });
  helper.stderr?.on('data', (chunk: Buffer | string) => {
    const text = String(chunk).trim();
    if (text) options.log?.(`Job Object helper error: ${text}`);
  });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      helper.stdin?.write('exit\n');
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        helper.kill();
      } catch {
        /* ignore */
      }
    }, 500).unref?.();
  };

  helper.on('exit', () => {
    closed = true;
  });

  return {
    assign(child: ChildProcess) {
      const pid = child.pid;
      if (!pid || closed) return;
      try {
        helper.stdin?.write(`${pid}\n`);
      } catch {
        /* ignore */
      }
    },
    close,
  };
}
