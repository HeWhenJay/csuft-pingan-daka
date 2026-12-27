using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

class Launcher
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBox(IntPtr hWnd, string text, string caption, uint type);

    private const uint MB_ICONERROR = 0x00000010;
    private const uint MB_OK = 0x00000000;

    [STAThread]
    static void Main()
    {
        string launcherDir = AppDomain.CurrentDomain.BaseDirectory;
        string appDir = Path.Combine(launcherDir, "app");
        string targetExe = Path.Combine(appDir, "CSUFT-Safe-Checkin.exe");

        if (!File.Exists(targetExe))
        {
            MessageBox(IntPtr.Zero, "Program files are missing. Please extract the complete package again.", "CSUFT Safe Checkin", MB_OK | MB_ICONERROR);
            return;
        }

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = targetExe,
                WorkingDirectory = appDir,
                UseShellExecute = true,
            };
            Process.Start(psi);
        }
        catch (Exception ex)
        {
            MessageBox(IntPtr.Zero, "Unable to start the program: " + ex.Message, "CSUFT Safe Checkin", MB_OK | MB_ICONERROR);
        }
    }
}
