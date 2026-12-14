using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

// The helper holds the only job handle, outside the host's job. Host exit releases the whole tree.
public static class DuckieProcessJob {
    public static int Main(string[] arguments) {
        int processId;
        if (arguments.Length != 1 || !int.TryParse(arguments[0], out processId) || processId <= 0) return 2;
        try { Run(processId); return 0; }
        catch (Exception) { Console.Error.WriteLine("Duckie process ownership could not be established."); return 1; }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinimumWorkingSet, MaximumWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters {
        public ulong ReadOperations, WriteOperations, OtherOperations;
        public ulong ReadBytes, WriteBytes, OtherBytes;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimits {
        public BasicLimits Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int kind, ref ExtendedLimits limits, uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int processId);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static void Run(int processId) {
        // SYNCHRONIZE | PROCESS_SET_QUOTA | PROCESS_TERMINATE; no inheritable handles.
        IntPtr owner = OpenProcess(0x00100101, false, processId);
        if (owner == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        IntPtr job = IntPtr.Zero;
        try {
            job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
            if (job == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
            ExtendedLimits limits = new ExtendedLimits();
            limits.Basic.Flags = 0x00002000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE; no breakaway.
            if (!SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedLimits))))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            if (!AssignProcessToJobObject(job, owner)) throw new Win32Exception(Marshal.GetLastWin32Error());
            Console.Out.WriteLine("READY");
            Console.Out.Flush();
            if (WaitForSingleObject(owner, 0xffffffff) != 0)
                throw new Win32Exception(Marshal.GetLastWin32Error());
        } finally {
            if (job != IntPtr.Zero) CloseHandle(job);
            CloseHandle(owner);
        }
    }
}
