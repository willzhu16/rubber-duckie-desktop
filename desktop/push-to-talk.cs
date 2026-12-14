using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class PushToTalk {
    const uint Space = 0x20;
    const uint ControlAltNoRepeat = 0x4003;
    const uint HotKey = 0x0312;

    [StructLayout(LayoutKind.Sequential)]
    struct Message {
        public IntPtr Window;
        public uint Kind;
        public UIntPtr Parameter;
        public IntPtr Data;
        public uint Time;
        public int X, Y;
        public uint Reserved;
    }

    [DllImport("user32.dll")]
    static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")]
    static extern int GetMessageW(out Message message, IntPtr window, uint min, uint max);
    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int key);

    static bool Held() {
        return GetAsyncKeyState(0x11) < 0 && GetAsyncKeyState(0x12) < 0 && GetAsyncKeyState((int)Space) < 0;
    }

    public static int Main() {
        if (!RegisterHotKey(IntPtr.Zero, 1, ControlAltNoRepeat, Space)) return 1;
        new Thread(() => { Console.ReadLine(); Environment.Exit(0); }) { IsBackground = true }.Start();
        Console.WriteLine("ready");
        Message message;
        while (GetMessageW(out message, IntPtr.Zero, HotKey, HotKey) > 0) {
            if (message.Kind != HotKey || !Held()) continue;
            Console.WriteLine("press");
            while (Held()) Thread.Sleep(15);
            Console.WriteLine("release");
        }
        return 0;
    }
}
