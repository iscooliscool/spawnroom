# Starts the packaged app the normal way, but on a separate hidden Windows desktop, so nothing appears on screen.
param([string]$Exe, [string]$Data, [int]$Port = 9377)
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class HD {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct SI { public int cb; public string r, d, t; public int x,y,xs,ys,xc,yc,f,fl; public short sw, r2; public IntPtr r3,i,o,e; }
  [StructLayout(LayoutKind.Sequential)] public struct PI { public IntPtr p,t; public int pid,tid; }
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateDesktop(string n, IntPtr a, IntPtr b, int f, uint acc, IntPtr s);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string a, string c, IntPtr x, IntPtr y, bool inh, uint fl, IntPtr env, string dir, ref SI si, out PI pi);
  public static int Run(string cmd) { CreateDesktop("SpawnroomTest", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero); var si = new SI(); si.cb = Marshal.SizeOf(si); si.d = "SpawnroomTest"; PI pi; if (!CreateProcess(null, cmd, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) throw new Exception("" + Marshal.GetLastWin32Error()); System.Threading.Thread.Sleep(24000); try { System.Diagnostics.Process.GetProcessById(pi.pid).Kill(); } catch {} return pi.pid; }
}
"@
$env:SPAWNROOM_DATA = $Data; $env:SPAWNROOM_TEST = ''
[HD]::Run("`"$Exe`" --remote-debugging-port=$Port --mute-audio") | Out-Null
