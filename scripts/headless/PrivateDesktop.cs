// PrivateDesktop.exe: runs VS Code on a private Windows desktop and captures its window.
//
// Used by the screenshot and integration hosts (test/headless/launch.ts). Run windows are
// created on the private desktop, which is not the interactive (input) desktop. The launcher
// samples the interactive desktop and terminates the run if a run window is listed there.
// That is an operating-system check. It does not prove what a person could see, for example
// by switching desktops, which has not been tested.
//
// Findings this relies on (probed on Windows 11, Electron 43 / Chromium 150, AMD RX 7600):
//  * A process started with STARTUPINFO.lpDesktop = "WinSta0\<name>" renders on that desktop
//    and is not listed on the interactive desktop. Electron keeps hardware ANGLE D3D11.
//  * PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT = 2) returns the composited window pixels,
//    but only when called from a thread attached to the window's desktop (SetThreadDesktop
//    on a fresh thread). Flag 0 and BitBlt from the window DC return black there.
//  * Nothing here calls SwitchDesktop, SetForegroundWindow, SetFocus or SendInput. The
//    interactive desktop is only read (OpenInputDesktop + EnumDesktopWindows).
//
// Isolation guarantees (fail closed):
//  * Code.exe is created suspended, assigned to a kill-on-close Job Object, then resumed.
//    Every process it starts stays in that job. Closing the job (normal exit, failure, or
//    this launcher dying) terminates exactly that tree. Nothing outside the job is touched.
//  * Each run creates its own desktop and closes it (CloseDesktop) in a finally block. The
//    desktop is re-opened afterwards and the result is recorded (desktopStillOpen).
//  * The input desktop is enumerated before the desktop exists, after the VS Code window
//    appears, every two seconds while VS Code runs, and after shutdown. If a window owned by
//    a process in the job is ever on the input desktop, the job is terminated and the exit
//    code is 3.
//
// Interface:
//   PrivateDesktop.exe <arguments for Code.exe>
//   SSC_HEADLESS_CODE_EXE  absolute path of Code.exe (required)
//   SSC_HEADLESS_RUN_DIR   run folder; evidence\ and captures\ are created under it (required)
//   SSC_HEADLESS_DESKTOP   optional desktop name (default ssc-<pid>-<utc time>)
//   Exit code: Code.exe's exit code, 2 usage error, 3 isolation violation, 4 launcher failure.
//
// Evidence (run folder\evidence): input-before.json, input-after-launch.json,
// isolation-samples.jsonl, isolation-violation.json (only on violation), input-after.json,
// launcher.log and summary.json. Input-desktop records hold counts and, for run-owned
// windows only, their handles and titles; other users' window titles are not recorded.
//
// Capture protocol (file based; no keystrokes, no focus):
//   The extension host writes captures\<id>.request atomically, as key=value lines:
//     title=<text that must appear in the window title>
//     out=<absolute PNG path>
//     cropTop=, cropBottom=, cropLeft=, cropRight=   (optional, pixels)
//   The launcher waits for a Chrome_WidgetWin_1 window owned by the job whose title contains
//   the text, captures it, and writes captures\<id>.result atomically (ok=, out=, width=,
//   height=, distinct=, meanLuma=, blackFraction=, error=, failedImage=).
//   A frame that is black, has fewer than 16 distinct colors, or where PrintWindow fails is
//   ok=false and is written to captures\<id>.failed.png. <out> is only written on success, so
//   a failed run never overwrites a good image.
//
// Build: scripts\headless\build-launcher.ps1 (the .NET Framework 4 csc.exe that ships with
// Windows; no SDK, NuGet or installs). The source is compiled as C# 5.

using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Program
{
    const int ExitUsage = 2;
    const int ExitIsolation = 3;
    const int ExitFailure = 4;

    static int Main(string[] args)
    {
        // Per-monitor v2 awareness: GetWindowRect and PrintWindow then use physical pixels.
        Native.SetProcessDpiAwarenessContext(new IntPtr(-4));

        string codeExe = Environment.GetEnvironmentVariable("SSC_HEADLESS_CODE_EXE");
        string runDir = Environment.GetEnvironmentVariable("SSC_HEADLESS_RUN_DIR");
        if (string.IsNullOrEmpty(codeExe) || !File.Exists(codeExe) || string.IsNullOrEmpty(runDir))
        {
            Console.Error.WriteLine("[private-desktop] SSC_HEADLESS_CODE_EXE (an existing file) and SSC_HEADLESS_RUN_DIR must be set.");
            return ExitUsage;
        }

        string desktopName = Environment.GetEnvironmentVariable("SSC_HEADLESS_DESKTOP");
        if (string.IsNullOrEmpty(desktopName))
        {
            desktopName = "ssc-" + Process.GetCurrentProcess().Id.ToString(CultureInfo.InvariantCulture)
                + "-" + DateTime.UtcNow.ToString("yyyyMMddHHmmssfff", CultureInfo.InvariantCulture);
        }

        return new Session(runDir, desktopName).Run(codeExe, args);
    }
}

/// <summary>One run: one private desktop, one job object, one Code.exe process tree.</summary>
sealed class Session
{
    const int WindowWaitMs = 90000;
    const int SampleIntervalMs = 2000;
    const int MaxRunProcesses = 256;
    const int MinDistinctColors = 16;
    const double MaxBlackFraction = 0.5;
    static readonly Encoding Utf8 = new UTF8Encoding(false);

    readonly string evidenceDir;
    readonly string captureDir;
    readonly string desktopName;
    readonly List<string> notes = new List<string>();
    readonly HashSet<long> startingWindows = new HashSet<long>();
    HashSet<uint> jobPids = new HashSet<uint>();
    IntPtr desktop = IntPtr.Zero;
    IntPtr job = IntPtr.Zero;
    IntPtr process = IntPtr.Zero;
    uint processId;
    string codeExe = "";
    DateTime lastSample = DateTime.MinValue;
    bool violation;
    bool desktopStillOpen;
    int activeAfterShutdown = -1;
    int captureRequests;

    public Session(string runDir, string desktopName)
    {
        this.desktopName = desktopName;
        evidenceDir = Path.Combine(runDir, "evidence");
        captureDir = Path.Combine(runDir, "captures");
        Directory.CreateDirectory(evidenceDir);
        Directory.CreateDirectory(captureDir);
    }

    public int Run(string exe, string[] codeArgs)
    {
        codeExe = exe;
        int exitCode = 4;
        try
        {
            SnapshotInput("input-before");
            desktop = Native.CreateDesktopW(desktopName, IntPtr.Zero, IntPtr.Zero, 0, Native.GENERIC_ALL, IntPtr.Zero);
            if (desktop == IntPtr.Zero) throw Native.Error("CreateDesktopW");
            job = CreateKillOnCloseJob();
            StartSuspended(exe, codeArgs);
            Log("started Code.exe pid " + processId + " on WinSta0\\" + desktopName);

            bool windowSeen = WaitUntil(delegate { return FindMainWindow(null) != null; }, WindowWaitMs);
            Log(windowSeen ? "main window found on the private desktop" : "no main window found within the wait");
            SnapshotInput("input-after-launch");

            while (!violation)
            {
                uint wait = Native.WaitForSingleObject(process, 250);
                if (wait == Native.WAIT_OBJECT_0) break;
                if (wait != Native.WAIT_TIMEOUT) throw Native.Error("WaitForSingleObject");
                ServeCaptures();
                Sample();
            }

            uint code;
            if (!Native.GetExitCodeProcess(process, out code)) throw Native.Error("GetExitCodeProcess");
            exitCode = (int)code;
        }
        catch (Exception ex)
        {
            Note("launcher failure: " + ex.Message);
        }
        finally
        {
            Shutdown();
        }

        if (violation) exitCode = 3;
        WriteSummary(exitCode);
        Log("exit code " + exitCode + "; evidence in " + evidenceDir);
        return exitCode;
    }

    void Shutdown()
    {
        Attempt("terminate job", delegate
        {
            if (job != IntPtr.Zero) Native.TerminateJobObject(job, 1);
        });
        Attempt("wait for job to empty", delegate
        {
            if (job == IntPtr.Zero) return;
            DateTime deadline = DateTime.UtcNow.AddSeconds(10);
            activeAfterShutdown = ActiveProcesses(job);
            while (activeAfterShutdown > 0 && DateTime.UtcNow < deadline)
            {
                Thread.Sleep(200);
                activeAfterShutdown = ActiveProcesses(job);
            }
        });
        Attempt("input snapshot after run", delegate { SnapshotInput("input-after"); });
        Attempt("close process and job handles", delegate
        {
            if (process != IntPtr.Zero) { Native.CloseHandle(process); process = IntPtr.Zero; }
            if (job != IntPtr.Zero) { Native.CloseHandle(job); job = IntPtr.Zero; }
        });
        Attempt("close private desktop", delegate
        {
            if (desktop == IntPtr.Zero) return;
            bool closed = Native.CloseDesktop(desktop);
            desktop = IntPtr.Zero;
            if (!closed) throw Native.Error("CloseDesktop");
        });
        Attempt("check that the desktop is gone", delegate
        {
            IntPtr reopened = Native.OpenDesktopW(desktopName, 0, false, Native.DESKTOP_READOBJECTS);
            desktopStillOpen = reopened != IntPtr.Zero;
            if (reopened != IntPtr.Zero) Native.CloseDesktop(reopened);
        });
    }

    void Attempt(string name, Action action)
    {
        try
        {
            action();
        }
        catch (Exception ex)
        {
            Note(name + " failed: " + ex.Message);
        }
    }

    IntPtr CreateKillOnCloseJob()
    {
        IntPtr handle = Native.CreateJobObjectW(IntPtr.Zero, null);
        if (handle == IntPtr.Zero) throw Native.Error("CreateJobObjectW");

        Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        info.BasicLimitInformation.LimitFlags = Native.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        int size = Marshal.SizeOf(typeof(Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
        IntPtr buffer = Marshal.AllocHGlobal(size);
        try
        {
            Marshal.StructureToPtr(info, buffer, false);
            if (!Native.SetInformationJobObject(handle, Native.JobObjectExtendedLimitInformation, buffer, (uint)size))
                throw Native.Error("SetInformationJobObject");
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
        return handle;
    }

    void StartSuspended(string exe, string[] codeArgs)
    {
        StringBuilder line = new StringBuilder(Quote(exe));
        foreach (string arg in codeArgs)
        {
            line.Append(' ').Append(Quote(arg));
        }

        Native.STARTUPINFO startup = new Native.STARTUPINFO();
        startup.cb = Marshal.SizeOf(typeof(Native.STARTUPINFO));
        startup.lpDesktop = "WinSta0\\" + desktopName;
        startup.dwFlags = Native.STARTF_USESTDHANDLES;
        startup.hStdInput = StdHandle(-10);
        startup.hStdOutput = StdHandle(-11);
        startup.hStdError = StdHandle(-12);

        Native.PROCESS_INFORMATION info;
        if (!Native.CreateProcessW(exe, line, IntPtr.Zero, IntPtr.Zero, true, Native.CREATE_SUSPENDED,
                IntPtr.Zero, Path.GetDirectoryName(exe), ref startup, out info))
        {
            throw Native.Error("CreateProcessW");
        }

        process = info.hProcess;
        processId = info.dwProcessId;
        jobPids.Add(processId);
        try
        {
            if (!Native.AssignProcessToJobObject(job, info.hProcess)) throw Native.Error("AssignProcessToJobObject");
            if (Native.ResumeThread(info.hThread) == 0xFFFFFFFF) throw Native.Error("ResumeThread");
        }
        catch
        {
            Native.TerminateProcess(info.hProcess, 1);
            throw;
        }
        finally
        {
            Native.CloseHandle(info.hThread);
        }
    }

    static IntPtr StdHandle(int which)
    {
        IntPtr handle = Native.GetStdHandle(which);
        return handle == new IntPtr(-1) ? IntPtr.Zero : handle;
    }

    // Waits for condition up to timeoutMs. The VS Code process handle is the clock, so a
    // process that exits ends the wait, and the isolation sample runs while waiting.
    bool WaitUntil(Func<bool> condition, int timeoutMs)
    {
        DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!violation)
        {
            if (condition()) return true;
            if (DateTime.UtcNow >= deadline) return false;
            if (Native.WaitForSingleObject(process, 250) == Native.WAIT_OBJECT_0) return condition();
            Sample();
        }
        return false;
    }

    void RefreshJobPids()
    {
        if (job == IntPtr.Zero) return;
        jobPids = JobProcessIds(job);
        jobPids.Add(processId);
    }

    // Samples the input desktop at most every SampleIntervalMs. A window owned by the job
    // there ends the run.
    void Sample()
    {
        if (DateTime.UtcNow - lastSample < TimeSpan.FromMilliseconds(SampleIntervalMs)) return;
        lastSample = DateTime.UtcNow;
        RefreshJobPids();

        string name;
        List<WinInfo> windows = ListInput(out name);
        int owned = 0;
        int added = 0;
        List<string> ownedWindows = new List<string>();
        foreach (WinInfo w in windows)
        {
            if (!startingWindows.Contains(w.Hwnd)) added++;
            if (!jobPids.Contains(w.Pid)) continue;
            owned++;
            ownedWindows.Add(Json.Obj("hwnd", w.Hwnd, "pid", w.Pid, "class", w.Class, "title", w.Title, "visible", w.Visible));
        }

        Append("isolation-samples.jsonl", Json.Obj(
            "time", Now(), "inputDesktop", name, "topLevelWindows", windows.Count,
            "ownedByRun", owned, "addedSinceStart", added));
        if (owned == 0) return;

        violation = true;
        WriteAtomic(Path.Combine(evidenceDir, "isolation-violation.json"), Json.Obj(
            "time", Now(), "windows", Json.Items(ownedWindows)));
        Log("ISOLATION VIOLATION: " + owned + " run-owned window(s) on the input desktop; terminating the run");
    }

    void SnapshotInput(string label)
    {
        string name;
        List<WinInfo> windows = ListInput(out name);
        int chrome = 0;
        int owned = 0;
        foreach (WinInfo w in windows)
        {
            if (w.Class.StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) chrome++;
            if (jobPids.Contains(w.Pid)) owned++;
            if (label == "input-before") startingWindows.Add(w.Hwnd);
        }

        WriteAtomic(Path.Combine(evidenceDir, label + ".json"), Json.Obj(
            "label", label, "time", Now(), "inputDesktop", name, "topLevelWindows", windows.Count,
            "chromeWidgetWindows", chrome, "ownedByRun", owned));
    }

    static List<WinInfo> ListInput(out string name)
    {
        IntPtr input = Native.OpenInputDesktop(0, false, Native.DESKTOP_READOBJECTS | Native.DESKTOP_ENUMERATE);
        if (input == IntPtr.Zero) throw Native.Error("OpenInputDesktop (isolation cannot be verified)");
        try
        {
            name = Native.DesktopName(input);
            return ListWindows(input);
        }
        finally
        {
            Native.CloseDesktop(input);
        }
    }

    static List<WinInfo> ListWindows(IntPtr desk)
    {
        List<WinInfo> list = new List<WinInfo>();
        bool ok = Native.EnumDesktopWindows(desk, delegate(IntPtr hwnd, IntPtr lParam)
        {
            WinInfo w = new WinInfo();
            w.Hwnd = hwnd.ToInt64();
            uint pid;
            Native.GetWindowThreadProcessId(hwnd, out pid);
            w.Pid = pid;
            StringBuilder cls = new StringBuilder(256);
            Native.GetClassNameW(hwnd, cls, cls.Capacity);
            w.Class = cls.ToString();
            StringBuilder title = new StringBuilder(512);
            Native.GetWindowTextW(hwnd, title, title.Capacity);
            w.Title = title.ToString();
            w.Visible = Native.IsWindowVisible(hwnd);
            list.Add(w);
            return true;
        }, IntPtr.Zero);
        // EnumDesktopWindows returns FALSE when the callback has returned TRUE for every
        // window, with GetLastError() still 0. Only a non-zero error is a failure.
        if (!ok && Marshal.GetLastWin32Error() != 0) throw Native.Error("EnumDesktopWindows");
        return list;
    }

    WinInfo FindMainWindow(string titleContains)
    {
        string needle = titleContains ?? "Visual Studio Code";
        WinInfo best = null;
        foreach (WinInfo w in ListWindows(desktop))
        {
            if (w.Class != "Chrome_WidgetWin_1" || !jobPids.Contains(w.Pid)) continue;
            if (w.Title.IndexOf(needle, StringComparison.OrdinalIgnoreCase) < 0) continue;
            if (best == null || (w.Visible && !best.Visible)) best = w;
        }
        return best;
    }

    void ServeCaptures()
    {
        string[] requests = Directory.GetFiles(captureDir, "*.request");
        Array.Sort(requests, StringComparer.Ordinal);
        foreach (string requestPath in requests)
        {
            string name = Path.GetFileName(requestPath);
            if (!name.EndsWith(".request", StringComparison.Ordinal)) continue;
            string id = name.Substring(0, name.Length - ".request".Length);
            string resultPath = Path.Combine(captureDir, id + ".result");
            if (File.Exists(resultPath)) continue;

            captureRequests++;
            CaptureOutcome outcome = ServeCapture(id, ReadKeyValues(requestPath));
            WriteAtomic(resultPath, outcome.ToText());
            Log("capture " + id + ": " + (outcome.Ok ? "ok " + outcome.Width + "x" + outcome.Height : "FAILED " + outcome.Error));
        }
    }

    CaptureOutcome ServeCapture(string id, Dictionary<string, string> request)
    {
        string outPath = Setting(request, "out");
        CaptureOutcome outcome = new CaptureOutcome(outPath);
        try
        {
            string title = Setting(request, "title");
            if (string.IsNullOrEmpty(outPath) || !Path.IsPathRooted(outPath))
            {
                throw new ArgumentException("out must be an absolute path");
            }

            WinInfo window = null;
            if (!WaitUntil(delegate { window = FindMainWindow(title); return window != null; }, WindowWaitMs))
            {
                throw new InvalidOperationException("no VS Code window whose title contains '" + title + "' is owned by this run");
            }

            CaptureWindow(window.Hwnd,
                IntSetting(request, "cropTop"), IntSetting(request, "cropBottom"),
                IntSetting(request, "cropLeft"), IntSetting(request, "cropRight"),
                outcome, Path.Combine(captureDir, id + ".failed.png"));
        }
        catch (Exception ex)
        {
            outcome.Ok = false;
            outcome.Error = ex.Message;
        }
        return outcome;
    }

    // Captures on a fresh thread attached to the private desktop; PrintWindow needs that.
    void CaptureWindow(long hwnd, int top, int bottom, int left, int right, CaptureOutcome outcome, string failedPath)
    {
        RunOnDesktopThread(delegate
        {
            IntPtr window = new IntPtr(hwnd);
            Native.RECT rect;
            if (!Native.GetWindowRect(window, out rect)) throw Native.Error("GetWindowRect");
            int width = rect.Right - rect.Left;
            int height = rect.Bottom - rect.Top;
            if (width <= 0 || height <= 0) throw new InvalidOperationException("the window has no size");

            using (Bitmap frame = new Bitmap(width, height, PixelFormat.Format32bppArgb))
            {
                bool printed;
                using (Graphics graphics = Graphics.FromImage(frame))
                {
                    IntPtr hdc = graphics.GetHdc();
                    try
                    {
                        printed = Native.PrintWindow(window, hdc, Native.PW_RENDERFULLCONTENT);
                    }
                    finally
                    {
                        graphics.ReleaseHdc(hdc);
                    }
                }

                Analyze(frame, outcome);
                outcome.Ok = printed && outcome.Distinct >= MinDistinctColors && outcome.BlackFraction <= MaxBlackFraction;
                if (!printed) outcome.Error = "PrintWindow returned false";
                else if (outcome.BlackFraction > MaxBlackFraction) outcome.Error = "the frame is black";
                else if (outcome.Distinct < MinDistinctColors) outcome.Error = "the frame has fewer than 16 colors";

                string target = outcome.Ok ? outcome.Out : failedPath;
                using (Bitmap image = Crop(frame, top, bottom, left, right))
                {
                    image.Save(target, ImageFormat.Png);
                    outcome.Width = image.Width;
                    outcome.Height = image.Height;
                }
                if (!outcome.Ok) outcome.FailedImage = failedPath;
            }
        });
    }

    void RunOnDesktopThread(Action work)
    {
        Exception failure = null;
        Thread worker = new Thread(delegate()
        {
            try
            {
                if (!Native.SetThreadDesktop(desktop)) throw Native.Error("SetThreadDesktop");
                work();
            }
            catch (Exception ex)
            {
                failure = ex;
            }
        });
        worker.Start();
        worker.Join();
        if (failure != null) throw failure;
    }

    static void Analyze(Bitmap bmp, CaptureOutcome outcome)
    {
        HashSet<int> seen = new HashSet<int>();
        int samples = 0;
        int black = 0;
        double luma = 0;
        int stepX = Math.Max(1, bmp.Width / 64);
        int stepY = Math.Max(1, bmp.Height / 48);
        for (int y = 0; y < bmp.Height; y += stepY)
        {
            for (int x = 0; x < bmp.Width; x += stepX)
            {
                Color c = bmp.GetPixel(x, y);
                seen.Add(c.ToArgb());
                samples++;
                if (c.R < 8 && c.G < 8 && c.B < 8) black++;
                luma += 0.299 * c.R + 0.587 * c.G + 0.114 * c.B;
            }
        }
        outcome.Distinct = seen.Count;
        outcome.MeanLuma = samples == 0 ? 0 : luma / samples;
        outcome.BlackFraction = samples == 0 ? 0 : (double)black / samples;
    }

    static Bitmap Crop(Bitmap frame, int top, int bottom, int left, int right)
    {
        if (top == 0 && bottom == 0 && left == 0 && right == 0) return new Bitmap(frame);
        int width = frame.Width - left - right;
        int height = frame.Height - top - bottom;
        if (width <= 0 || height <= 0) throw new InvalidOperationException("the crop removes the whole frame");
        return frame.Clone(new Rectangle(left, top, width, height), frame.PixelFormat);
    }

    static HashSet<uint> JobProcessIds(IntPtr jobHandle)
    {
        int size = 8 + IntPtr.Size * MaxRunProcesses;
        IntPtr buffer = Marshal.AllocHGlobal(size);
        try
        {
            uint returned;
            bool ok = Native.QueryInformationJobObject(jobHandle, Native.JobObjectBasicProcessIdList, buffer, (uint)size, out returned);
            if (!ok && Marshal.GetLastWin32Error() != Native.ERROR_MORE_DATA)
            {
                throw Native.Error("QueryInformationJobObject(process list)");
            }

            int count = Math.Min(Marshal.ReadInt32(buffer, 4), MaxRunProcesses);
            HashSet<uint> pids = new HashSet<uint>();
            for (int i = 0; i < count; i++)
            {
                pids.Add((uint)Marshal.ReadIntPtr(buffer, 8 + i * IntPtr.Size).ToInt64());
            }
            return pids;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    static int ActiveProcesses(IntPtr jobHandle)
    {
        // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION is 48 bytes; the call fails with ERROR_BAD_LENGTH otherwise.
        const int size = 48;
        IntPtr buffer = Marshal.AllocHGlobal(size);
        try
        {
            uint returned;
            if (!Native.QueryInformationJobObject(jobHandle, Native.JobObjectBasicAccountingInformation, buffer, size, out returned))
            {
                throw Native.Error("QueryInformationJobObject(accounting)");
            }
            // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses is at offset 40.
            return Marshal.ReadInt32(buffer, 40);
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    // MSVCRT quoting, so Code.exe receives exactly the arguments test-electron passed.
    static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new char[] { ' ', '\t', '\n', '\v', '"' }) < 0) return arg;
        StringBuilder sb = new StringBuilder("\"");
        int i = 0;
        while (true)
        {
            int backslashes = 0;
            while (i < arg.Length && arg[i] == '\\')
            {
                backslashes++;
                i++;
            }
            if (i == arg.Length)
            {
                sb.Append('\\', backslashes * 2);
                break;
            }
            if (arg[i] == '"')
            {
                sb.Append('\\', backslashes * 2 + 1);
                sb.Append('"');
            }
            else
            {
                sb.Append('\\', backslashes);
                sb.Append(arg[i]);
            }
            i++;
        }
        return sb.Append('"').ToString();
    }

    static Dictionary<string, string> ReadKeyValues(string path)
    {
        Dictionary<string, string> values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (string line in File.ReadAllLines(path, Utf8))
        {
            int equals = line.IndexOf('=');
            if (equals > 0) values[line.Substring(0, equals).Trim()] = line.Substring(equals + 1);
        }
        return values;
    }

    static string Setting(Dictionary<string, string> values, string key)
    {
        string value;
        return values.TryGetValue(key, out value) ? value : "";
    }

    static int IntSetting(Dictionary<string, string> values, string key)
    {
        int value;
        return int.TryParse(Setting(values, key), NumberStyles.Integer, CultureInfo.InvariantCulture, out value) ? value : 0;
    }

    void WriteSummary(int exitCode)
    {
        WriteAtomic(Path.Combine(evidenceDir, "summary.json"), Json.Obj(
            "desktop", desktopName,
            "codeExe", codeExe,
            "processId", processId,
            "exitCode", exitCode,
            "isolationViolation", violation,
            "captureRequests", captureRequests,
            "activeProcessesAfterShutdown", activeAfterShutdown,
            "desktopStillOpen", desktopStillOpen,
            "notes", Json.Items(notes.ConvertAll(Json.Str))));
    }

    void Note(string message)
    {
        notes.Add(message);
        Log(message);
    }

    void Log(string message)
    {
        Console.Error.WriteLine("[private-desktop] " + message);
        Append("launcher.log", Now() + " " + message);
    }

    void Append(string file, string line)
    {
        File.AppendAllText(Path.Combine(evidenceDir, file), line + "\n", Utf8);
    }

    void WriteAtomic(string path, string text)
    {
        string temp = path + ".tmp";
        File.WriteAllText(temp, text, Utf8);
        if (File.Exists(path)) File.Delete(path);
        File.Move(temp, path);
    }

    static string Now()
    {
        return DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
    }
}

sealed class WinInfo
{
    public long Hwnd;
    public uint Pid;
    public string Class;
    public string Title;
    public bool Visible;
}

sealed class CaptureOutcome
{
    public readonly string Out;
    public bool Ok;
    public int Width;
    public int Height;
    public int Distinct;
    public double MeanLuma;
    public double BlackFraction;
    public string Error = "";
    public string FailedImage = "";

    public CaptureOutcome(string output)
    {
        Out = output ?? "";
    }

    public string ToText()
    {
        return "ok=" + (Ok ? "true" : "false") + "\n"
            + "out=" + Out + "\n"
            + "width=" + Width.ToString(CultureInfo.InvariantCulture) + "\n"
            + "height=" + Height.ToString(CultureInfo.InvariantCulture) + "\n"
            + "distinct=" + Distinct.ToString(CultureInfo.InvariantCulture) + "\n"
            + "meanLuma=" + MeanLuma.ToString("F1", CultureInfo.InvariantCulture) + "\n"
            + "blackFraction=" + BlackFraction.ToString("F4", CultureInfo.InvariantCulture) + "\n"
            + "error=" + Flat(Error) + "\n"
            + "failedImage=" + FailedImage + "\n";
    }

    static string Flat(string text)
    {
        return text.Replace('\r', ' ').Replace('\n', ' ');
    }
}

static class Json
{
    public sealed class Raw
    {
        public readonly string Text;

        public Raw(string text)
        {
            Text = text;
        }
    }

    public static string Obj(params object[] pairs)
    {
        StringBuilder sb = new StringBuilder("{");
        for (int i = 0; i + 1 < pairs.Length; i += 2)
        {
            if (i > 0) sb.Append(',');
            sb.Append(Str((string)pairs[i])).Append(':').Append(Value(pairs[i + 1]));
        }
        return sb.Append('}').ToString();
    }

    /// <summary>An array whose items are already encoded JSON values.</summary>
    public static Raw Items(IEnumerable<string> encodedItems)
    {
        return new Raw("[" + string.Join(",", encodedItems) + "]");
    }

    public static string Str(string text)
    {
        StringBuilder sb = new StringBuilder("\"");
        foreach (char c in text ?? "")
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.Append('"').ToString();
    }

    static string Value(object value)
    {
        if (value == null) return "null";
        Raw raw = value as Raw;
        if (raw != null) return raw.Text;
        string text = value as string;
        if (text != null) return Str(text);
        if (value is bool) return (bool)value ? "true" : "false";
        return Convert.ToString(value, CultureInfo.InvariantCulture);
    }
}

static class Native
{
    public const uint GENERIC_ALL = 0x10000000;
    public const uint DESKTOP_READOBJECTS = 0x0001;
    public const uint DESKTOP_ENUMERATE = 0x0040;
    public const int UOI_NAME = 2;
    public const uint PW_RENDERFULLCONTENT = 2;
    public const uint CREATE_SUSPENDED = 0x00000004;
    public const uint STARTF_USESTDHANDLES = 0x00000100;
    public const uint WAIT_OBJECT_0 = 0x00000000;
    public const uint WAIT_TIMEOUT = 0x00000102;
    public const int ERROR_MORE_DATA = 234;
    public const int JobObjectBasicAccountingInformation = 1;
    public const int JobObjectBasicProcessIdList = 3;
    public const int JobObjectExtendedLimitInformation = 9;
    public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

    public delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct STARTUPINFO
    {
        public int cb;
        public string lpReserved;
        public string lpDesktop;
        public string lpTitle;
        public int dwX;
        public int dwY;
        public int dwXSize;
        public int dwYSize;
        public int dwXCountChars;
        public int dwYCountChars;
        public int dwFillAttribute;
        public uint dwFlags;
        public short wShowWindow;
        public short cbReserved2;
        public IntPtr lpReserved2;
        public IntPtr hStdInput;
        public IntPtr hStdOutput;
        public IntPtr hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION
    {
        public IntPtr hProcess;
        public IntPtr hThread;
        public uint dwProcessId;
        public uint dwThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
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
    public struct IO_COUNTERS
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr devmode, int flags, uint access, IntPtr sa);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern IntPtr OpenDesktopW(string name, int flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr OpenInputDesktop(int flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool CloseDesktop(IntPtr desk);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetThreadDesktop(IntPtr desk);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool EnumDesktopWindows(IntPtr desk, EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool GetUserObjectInformationW(IntPtr obj, int index, StringBuilder info, uint length, out uint needed);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassNameW(IntPtr hwnd, StringBuilder className, int maxCount);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int maxCount);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes,
        IntPtr threadAttributes, bool inheritHandles, uint creationFlags, IntPtr environment, string currentDirectory,
        ref STARTUPINFO startupInfo, out PROCESS_INFORMATION processInfo);
    [DllImport("kernel32.dll")]
    public static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool TerminateProcess(IntPtr process, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool QueryInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length, out uint returned);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool TerminateJobObject(IntPtr job, uint exitCode);

    /// <summary>A Win32Exception carrying the last error, with the call that failed.</summary>
    public static Exception Error(string what)
    {
        int code = Marshal.GetLastWin32Error();
        return new Win32Exception(code, what + " failed (Win32 error " + code.ToString(CultureInfo.InvariantCulture) + ")");
    }

    public static string DesktopName(IntPtr desk)
    {
        StringBuilder name = new StringBuilder(256);
        uint needed;
        if (!GetUserObjectInformationW(desk, UOI_NAME, name, (uint)(name.Capacity * 2), out needed))
        {
            throw Error("GetUserObjectInformationW");
        }
        return name.ToString().TrimEnd('\0');
    }
}
